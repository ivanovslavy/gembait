Si usas Prisma con PostgreSQL, una columna `timestamptz` y el driver adapter `@prisma/adapter-pg`, revisa cómo maneja Prisma timestamptz la zona horaria: un fallo reportado en [prisma/prisma#29662](https://github.com/prisma/prisma/issues/29662) eliminaba el offset de zona horaria al escribir y lo reescribía al leer. Los dos errores se anulan dentro de Prisma, así que tu aplicación parece correcta mientras los instantes guardados están desplazados según el offset de la sesión de la base de datos. La configuración segura: zona horaria de la base en UTC, una versión del adapter que incluya la corrección y una comprobación de ida y vuelta con una herramienta distinta de Prisma.

## El fallo de Prisma timestamptz y la zona horaria en un párrafo

El `timestamptz` de PostgreSQL no guarda una zona horaria. Guarda un instante universal, y el offset del literal de entrada es lo único que le dice a PostgreSQL de qué instante hablas. La [documentación](https://www.postgresql.org/docs/current/datatype-datetime.html) lo dice claro: una cadena con zona explícita se convierte a UTC con ese offset; una cadena sin ella se interpreta en el `TimeZone` de la sesión.

El adapter enviaba esto:

```sql
INSERT INTO "Posts" (publish_date) VALUES ('2026-06-26 18:20:07');
```

en lugar de esto:

```sql
INSERT INTO "Posts" (publish_date) VALUES ('2026-06-26 18:20:07+00');
```

Mismos dígitos, otro instante. La base de datos de quien lo reportó estaba en `America/Monterrey` (UTC-6), así que PostgreSQL guardó un momento seis horas en el futuro, y una restricción razonable `CHECK (publish_date <= CURRENT_TIMESTAMP)` rechazó la fila. A la vuelta, una función de normalización sustituía el offset devuelto por PostgreSQL por `+00:00` y desplazaba el valor de nuevo esas mismas seis horas.

## Por qué tus tests no lo detectaron

Esta es la parte que vale la pena recordar más allá de Prisma. **Un fallo simétrico es invisible para los tests de ida y vuelta.** Cuando la misma biblioteca codifica y decodifica, sus errores se anulan. Escribes con Prisma, lees con Prisma, compruebas: verde. La corrupción solo se ve en una frontera que Prisma no controla:

- una restricción `CHECK` o un trigger que compara con `now()`;
- un informe en SQL puro o un panel de BI;
- un segundo servicio, otro lenguaje o `psql`;
- cualquier sesión que cambie `TimeZone`.

Así apareció en el reporte original: no como un valor erróneo en la aplicación, sino como una restricción violada.

![Ilustración isométrica abstracta de una etiqueta de offset de zona horaria que cae de un paquete entre dos máquinas, con anillos de reloj que se desalinean](/images/blog/prisma-timestamptz-timezone-offset-bug/mid.webp)

## A quién afecta

| Tu configuración | Datos guardados | Acción |
|---|---|---|
| Driver adapter (`adapter-pg`, `adapter-neon`, `adapter-ppg`), `TimeZone` de la base = UTC, la app envía objetos `Date` | correctos | fija UTC explícitamente, actualiza, verifica una vez |
| Driver adapter, `TimeZone` de la base distinto de UTC | desplazados según el offset de la sesión | actualiza, audita y repara filas |
| Cadenas ISO con offset distinto de cero enviadas a Prisma | posiblemente desplazados | verifica con SQL puro |
| Sin driver adapter (motor por defecto de Prisma) | no es este código | verifica una vez igualmente |

La corrección propuesta en el [PR #29666](https://github.com/prisma/prisma/pull/29666) escribe los valores `timestamptz` con su offset y conserva al leer el offset que envía PostgreSQL, en los tres adapters que compartían el mismo código. Antes de confiar en ella, revisa en el issue y en las notas de versión qué versión la incluye.

## La solución que controlas hoy

**Fija la base de datos en UTC.** Con la sesión en UTC, un `+00` que falta no cambia nada para instantes UTC, y un `Date` de JavaScript siempre es un instante UTC por dentro:

```sql
ALTER DATABASE yourdb SET timezone TO 'UTC';
```

La hora local es cosa de la interfaz, nunca del almacenamiento.

**Mantén `timestamptz`.** Este fallo no es motivo para cambiar de tipo. Prisma asigna `DateTime` a `timestamp(3)` por defecto, así que actívalo con `@db.Timestamptz()`.

**Verifica fuera de Prisma.** Inserta un instante conocido con un offset explícito distinto de cero y léelo con `psql`:

```sql
SELECT publish_date AT TIME ZONE 'UTC' FROM "Posts" WHERE id = 1;
```

Si el valor en UTC no coincide con lo que enviaste, te afecta.

**Repara de forma determinista.** Si se escribieron filas con una sesión que no era UTC, cada una está desplazada exactamente el offset de esa sesión al escribir (cuidado con los cambios de horario de verano). Corrígelas con un `UPDATE` acotado dentro de una transacción, tras comparar una muestra con una fuente independiente, como los logs.

## Qué hacer mañana

1. Ejecuta `SHOW timezone;` en cada base de la aplicación y en una sesión abierta por la propia aplicación.
2. Busca en `package.json` `@prisma/adapter-pg`, `adapter-neon` o `adapter-ppg` y actualiza a una versión con la corrección.
3. Aplica `ALTER DATABASE ... SET timezone TO 'UTC'` donde aún no esté.
4. Añade un test que escriba con Prisma y lea con SQL puro.
5. Si alguna base funcionó fuera de UTC, lista las tablas y el periodo afectados antes de reparar.

Relacionado: [row level security PostgreSQL en aplicaciones multi-tenant](/es/blog/postgres-rls-leaks-between-tenants-pool) y [transacciones con node-postgres](/es/blog/node-postgres-pool-begin-transaction-race). Las decisiones de esquema, como los tipos de fecha y hora, forman parte de nuestro trabajo de [arquitectura de bases de datos](/es/pricing/databases). Gracias a `@Vanadium-Milk` por la reproducción, incluido el fallo de lectura, y a `@amalv35` por la corrección.

## Preguntas frecuentes

### ¿Me afecta si mi base ya está en UTC?

Los instantes guardados casi seguro son correctos, siempre que la aplicación envíe instantes UTC. Verifícalo una vez con SQL puro de todos modos.

### ¿`timestamp` o `timestamptz`?

`timestamptz` en casi todos los casos. Un `timestamp` simple es una lectura de reloj sin ancla y traslada la pregunta «¿en qué zona horaria?» a cada lector futuro.

### ¿Se pueden reparar los datos desplazados?

Sí. El desplazamiento es igual al offset de la sesión al escribir, así que un `UPDATE` acotado con el intervalo inverso lo corrige. Verifica antes una muestra.
