Si usas replicación lógica en PostgreSQL 16, 17 o 18, la vulnerabilidad REFRESH PUBLICATION PostgreSQL te afecta: `ALTER SUBSCRIPTION ... REFRESH PUBLICATION` tenía una inyección SQL hasta las versiones menores del 14 de mayo de 2026. La respuesta corta: actualiza a 18.4, 17.10 o 16.14, deja el rol del lado del publicador solo con `REPLICATION` y revisa el suscriptor en busca de nombres de tabla con comillas. A continuación explicamos por qué un simple «refresco» podía ejecutar SQL en el publicador y cómo comprobar cada medida en pocos minutos.

## Qué falló: la vulnerabilidad REFRESH PUBLICATION PostgreSQL

La replicación lógica copia tablas seleccionadas de un publicador a un suscriptor. El modelo mental habitual es de una sola dirección: los datos y la autoridad van del publicador al suscriptor.

`REFRESH PUBLICATION` rompe ese modelo sin avisar. Cuando el suscriptor refresca su lista de tablas replicadas, construye una consulta y la envía al publicador, que la ejecuta con el usuario de la suscripción. Dentro de `check_publications_origin()`, en `subscriptioncmds.c`, esa consulta se montaba con una llamada al estilo `printf` que insertaba los nombres de esquema y tabla sin entrecomillar:

```c
appendStringInfo(&cmd,
    "... AND N.nspname = '%s' AND C.relname = '%s' ...",
    schemaname, relname);
```

Los nombres salen del catálogo del propio suscriptor. Un usuario que puede crear tablas allí puede llamar a una `tab'le`. El apóstrofo cierra la cadena antes de tiempo en el publicador y lo que sigue se interpreta como SQL. El fallo es el [CVE-2026-6638](https://www.postgresql.org/support/security/CVE-2026-6638/) y existía desde PostgreSQL 16.

Su puntuación es 3,7 y es justa: el atacante necesita un acceso al suscriptor con permiso para crear tablas, y otra persona tiene que ejecutar `REFRESH PUBLICATION` después. El daño depende de lo que pueda hacer el rol del publicador. Si solo replica, poco. Si recibió permisos extra «por comodidad», mucho más.

## El análisis: una frontera de confianza que nadie dibujó

Lo interesante no es la comilla que faltaba, sino de dónde venía la entrada no confiable. Nadie trata el catálogo del sistema como entrada hostil, porque nadie lo escribió en un formulario. Sin embargo, aquí el suscriptor escribía parte de una consulta que ejecutaba el publicador. Durante esa operación, el suscriptor era un cliente no confiable del publicador.

De ahí salen dos lecciones que van mucho más allá de este CVE:

- **Los identificadores son entrada.** Los nombres de tablas y esquemas pueden llevar una inyección igual que un campo de formulario. Todo código que monta SQL con cadenas debe entrecomillarlos, vengan de donde vengan.
- **Las fronteras de confianza se trazan por operación, no por sistema.** «El publicador es confiable y el suscriptor no» describe el flujo de datos, pero no dice quién escribe los comandos.

Tampoco encontrarás este fallo revisando el código de tu aplicación: no interviene ningún código tuyo.

![Ilustración isométrica abstracta de un nombre de tabla envuelto en comillas protectoras, la idea detrás de la corrección del CVE-2026-6638](/images/blog/postgresql-refresh-publication-sql-injection/mid.webp)

## La corrección y las tres comprobaciones

Las versiones corregidas envuelven ambos nombres en `quote_literal_cstr()`, el mismo escape que el servidor usa en el resto del código. Actualizar es el primer paso. Las comprobaciones siguientes reducen el daño del próximo fallo en esta zona.

| Paso | Comando | Resultado correcto |
|---|---|---|
| 1. Parche | `SELECT version();` | 18.4+, 17.10+ o 16.14+ |
| 2. Rol del publicador | `\du replicator` | solo `Replication`: sin superuser, create role, `pg_read_server_files` / `pg_write_server_files` |
| 3. Esquema del suscriptor | `\dn+ public` | `CREATE` no concedido a `PUBLIC` |
| 4. Nombres sembrados | consulta de abajo | ninguna fila |

Para el paso 3: los clústeres actualizados desde versiones anteriores a PostgreSQL 15 pueden conservar el permiso abierto antiguo:

```sql
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
```

Para el paso 4, busca nombres con comillas o barras invertidas en cada suscriptor:

```sql
SELECT n.nspname, c.relname
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relname ~ $$['"`\\]$$
   OR n.nspname ~ $$['"`\\]$$;
```

Una tabla con un apóstrofo en el nombre es tan rara en producción que cualquier resultado merece una revisión manual.

Las mismas versiones corrigen el CVE-2026-6476 en `pg_createsubscriber` (PostgreSQL 17 y 18), donde el nombre de la suscripción se insertaba sin escapar y se ejecutaba como superusuario. Si creas suscriptores con esa herramienta, es el más urgente de los dos.

## Qué hacer mañana

1. Ejecuta `SELECT version();` en cada publicador y suscriptor y programa la actualización menor donde falte.
2. Lista los permisos del rol de replicación en el publicador y quita todo salvo `REPLICATION` y la lectura de tablas que necesita.
3. Revoca `CREATE` sobre `public` a `PUBLIC` en los suscriptores.
4. Ejecuta una vez la consulta de nombres sembrados en cada suscriptor.
5. Activa `log_statement = 'ddl'` en el publicador para que la próxima sentencia extraña deje rastro.

Si quieres una segunda mirada a roles, permisos y diseño de replicación, forma parte de nuestro trabajo de [arquitectura de bases de datos PostgreSQL](/es/pricing/databases). Más lectura: [replicación PostgreSQL para alta disponibilidad](/es/blog/postgresql-streaming-replication-high-availability) y [por qué row level security puede filtrar datos entre tenants](/es/blog/postgres-rls-leaks-between-tenants-pool).

Fuentes: el [aviso del CVE-2026-6638](https://www.postgresql.org/support/security/CVE-2026-6638/), las [notas de PostgreSQL 18.4](https://www.postgresql.org/docs/18/release-18-4.html) y el [resumen de los once CVE](https://thebuild.com/blog/2026/05/14/eleven-cves-walk-into-a-release/) de Christophe Pettus. El fallo lo reportó Pavel Kohout (Aisle Research) y lo corrigió Noah Misch.

## Preguntas frecuentes

### ¿Tengo que hacer algo si no uso replicación lógica?

No por este CVE. Sin objetos `CREATE SUBSCRIPTION` el código vulnerable no se ejecuta, y la replicación streaming (física) no está afectada. Actualiza de todos modos: la misma versión corrige otros diez CVE.

### ¿Por qué la puntuación es solo 3,7?

El atacante necesita un acceso al suscriptor que pueda crear tablas, otra persona debe ejecutar `REFRESH PUBLICATION` y el SQL inyectado corre con el rol del publicador, que debería ser solo de replicación.

### ¿Puedo saber si alguien lo explotó?

Solo si el publicador registraba DDL o todas las sentencias. Busca en los logs sentencias inusuales del rol de la suscripción. Sin esos registros no hay nada que reconstruir.
