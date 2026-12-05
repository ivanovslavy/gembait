Row level security PostgreSQL multi-tenant suele montarse así: una política compara el `tenant_id` de cada fila con un ajuste de sesión como `app.current_tenant`, y la aplicación fija ese valor en cada petición. Pasa todas las pruebas con un solo usuario. Luego, con carga concurrente, algunas peticiones ven filas de otro cliente. La política está bien. La fuga viene de cómo viaja el ajuste a través del pool de conexiones, y la solución es que el tenant dure solo una transacción, limpiar las conexiones al devolverlas y cerrar por defecto.

## Por qué row level security PostgreSQL multi-tenant filtra datos con un pool

Una configuración típica, descrita en una [pregunta de Stack Overflow](https://stackoverflow.com/questions/80003232/postgres-row-level-security-leaks-across-tenants-when-using-a-pooled-connection) con respuestas muy precisas:

```sql
CREATE POLICY tenant_isolation ON risks
  USING (tenant_id = current_setting('app.current_tenant')::uuid);
```

```js
const client = await pool.connect();
try {
  await client.query("SELECT set_config('app.current_tenant', $1, false)", [tenantId]);
  return (await client.query('SELECT * FROM risks')).rows;
} finally {
  client.release();
}
```

El dato clave: una conexión a PostgreSQL es una **sesión**, y una sesión tiene memoria. `set_config(..., false)` (igual que un `SET` normal) dura hasta que termina la sesión. El pool nunca termina la sesión cuando liberas un cliente. Entrega esa misma sesión, todavía con el último tenant, al siguiente.

El aislamiento solo se mantiene si cada sentencia sobre una tabla protegida usa una conexión cuyo tenant se fijó en la misma petición. Rómpelo una vez y la petición se ejecuta en nombre de otro. Los sitios habituales donde se esconde ese «una vez»:

- un `pool.query()` en lugar de `client.query()`: cada llamada puede caer en otra sesión con otro tenant;
- `SET LOCAL` fuera de una transacción: PostgreSQL avisa y no hace nada;
- un camino de código que nunca fija el tenant y hereda en silencio el anterior;
- un segundo pool por debajo (PgBouncer en modo transaction) que cambia de backend a mitad de petición;
- un valor por defecto para `app.current_tenant` puesto con `ALTER ROLE` o `ALTER DATABASE`, que vuelve tras cada reinicio de ajustes.

La lección es general: un pool te da uso exclusivo de una conexión, no una conexión limpia.

![Ilustración isométrica abstracta de una cápsula que lleva el token del tenant por un tramo de tubería que se limpia tras su paso, como SET LOCAL limitado a una transacción](/images/blog/postgres-rls-leaks-between-tenants-pool/mid.webp)

## La solución en tres capas

**1. El tenant vive solo en la transacción.** Con `true` como tercer argumento, `set_config` se comporta como `SET LOCAL`: el valor desaparece en `COMMIT` o `ROLLBACK`. Ponlo detrás de una sola función para que nadie llegue al pool directamente:

```js
export async function withTenant(tenantId, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_tenant', $1, true)", [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
```

La transacción explícita además mantiene todas las sentencias en un mismo backend cuando PgBouncer funciona en modo transaction.

**2. Limpiar al devolver.** Para atrapar restos de código antiguo, limpia cada conexión cuando vuelve al pool:

```js
pool.on('release', (err, client) => {
  if (!err) client.query('ROLLBACK; RESET ALL; UNLISTEN *; SELECT pg_advisory_unlock_all();')
    .catch(() => client.release(true));
});
```

`DISCARD ALL` también funciona, pero descarta los planes en caché y no puede ejecutarse dentro de un bloque de transacción.

**3. Cerrar por defecto.** Usa `current_setting('app.current_tenant', true)` para que un valor ausente devuelva `NULL` y la política no muestre nada. Nunca des un valor por defecto al ajuste. Conéctate con un rol que no sea dueño de la tabla, o añade `ALTER TABLE risks FORCE ROW LEVEL SECURITY`: si no, los dueños y superusuarios se saltan RLS.

| Comprobación | Cómo | Correcto si |
|---|---|---|
| Tenant limitado a la transacción | buscar `set_config(` y `SET app.` | tercer argumento `true`, dentro de `BEGIN` |
| Sin consultas directas al pool | buscar `pool.query(` | ninguna en código con tenant |
| Cerrado por defecto | `SELECT * FROM risks` sin tenant | 0 filas |
| El rol no se salta RLS | `\du` y dueño de la tabla | no es dueño ni superusuario, o hay `FORCE` |
| Prueba concurrente | peticiones de 2+ tenants en paralelo | ninguna fila cruzada |

## Qué hacer mañana

1. Busca en el código `set_config`, `SET app.` y `pool.query(` donde se tocan tablas con tenant.
2. Crea una única función `withTenant` y pasa por ella todas esas consultas.
3. Añade la limpieza en `release` y elimina cualquier valor por defecto del ajuste.
4. Revisa el rol de la aplicación: ni dueño ni superusuario, o `FORCE ROW LEVEL SECURITY`.
5. Escribe una prueba que lance peticiones de dos tenants en paralelo y compruebe que ninguna fila cruza.

Relacionado: [transacciones con node-postgres y el pool](/es/blog/node-postgres-pool-begin-transaction-race) y [pool de conexiones node-postgres agotado](/es/blog/node-postgres-connection-pool-exhaustion). Si estás diseñando un esquema multi-tenant y quieres una revisión, mira nuestro servicio de [arquitectura de bases de datos PostgreSQL](/es/pricing/databases). Documentación oficial: [políticas de row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) y [SET](https://www.postgresql.org/docs/current/sql-set.html). El diagnóstico se lo debemos a quienes respondieron en Stack Overflow (Zegarek, Laurenz Albe, Franck Pachot).

## Preguntas frecuentes

### ¿PgBouncer en modo transaction rompe RLS?

Solo si las sentencias con tenant se ejecutan fuera de una transacción explícita. En modo transaction cada sentencia puede ir a un backend distinto. Mantén el ajuste y las consultas dentro de un mismo `BEGIN … COMMIT`.

### ¿Por qué no `SET app.current_tenant = $1`?

`SET` no acepta parámetros, así que el driver devuelve un error de sintaxis. Usa `SELECT set_config('app.current_tenant', $1, true)` y nunca concatenes el tenant en el SQL.

### ¿Es más seguro una base de datos por cliente?

Aísla más, pero multiplica conexiones, migraciones y copias de seguridad. Con muchos clientes pequeños, RLS con las tres capas de arriba es el diseño más práctico.
