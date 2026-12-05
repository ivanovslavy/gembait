In a typical PostgreSQL row level security multi-tenant setup, a policy compares each row's `tenant_id` with a session setting such as `app.current_tenant`, and the application sets that value per request. It passes every single-user test. Then, under concurrent load, a few requests see another tenant's rows. The policy is fine. The leak comes from how the setting travels through the connection pool, and the fix is to make the tenant transaction-scoped, reset connections on release, and fail closed.

## Why a PostgreSQL row level security multi-tenant setup leaks through the pool

A typical setup, as described in a [Stack Overflow question](https://stackoverflow.com/questions/80003232/postgres-row-level-security-leaks-across-tenants-when-using-a-pooled-connection) that drew precise answers:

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

The key fact: a PostgreSQL connection is a **session**, and a session has memory. `set_config(..., false)` (like plain `SET`) lasts until the session ends. A pool never ends the session when you release a client. It hands the same session, still carrying the last tenant, to the next caller.

So isolation holds only if every statement that touches a protected table runs on a connection whose tenant was set in the same request. Break that once and the request runs as a stranger. The usual places where "once" hides:

- a `pool.query()` call instead of `client.query()`: each call may land on a different session with a different tenant;
- `SET LOCAL` outside a transaction: PostgreSQL warns and does nothing;
- a code path that never sets the tenant and silently inherits the previous one;
- a second pooler underneath (PgBouncer in transaction mode) that switches backends mid-request;
- a default for `app.current_tenant` set with `ALTER ROLE` or `ALTER DATABASE`, which comes back after every reset.

The lesson is general: a pool gives you exclusive use of a connection, not a clean one.

![Abstract isometric illustration of a capsule carrying a tenant token through one pipeline segment that clears itself afterwards, like SET LOCAL scoped to a transaction](/images/blog/postgres-rls-leaks-between-tenants-pool/mid.webp)

## The fix in three layers

**1. Scope the tenant to a transaction.** With `true` as the third argument, `set_config` behaves like `SET LOCAL`: the value disappears at `COMMIT` or `ROLLBACK`. Put it behind one helper so nobody can reach the pool directly:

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

The explicit transaction also pins all statements to one backend when PgBouncer runs in transaction mode.

**2. Reset on release.** To catch leftovers from older code paths, clean each connection when it returns:

```js
pool.on('release', (err, client) => {
  if (!err) client.query('ROLLBACK; RESET ALL; UNLISTEN *; SELECT pg_advisory_unlock_all();')
    .catch(() => client.release(true));
});
```

`DISCARD ALL` also works, but it drops cached plans and cannot run inside a transaction block.

**3. Fail closed.** Use `current_setting('app.current_tenant', true)`, so that a missing value returns `NULL` and the policy shows nothing. Never give the setting a default. Connect as a role that is not the table owner, or add `ALTER TABLE risks FORCE ROW LEVEL SECURITY`: owners and superusers bypass RLS otherwise.

| Check | How to verify | Pass |
|---|---|---|
| Tenant is transaction-scoped | grep for `set_config(` and `SET app.` | third argument `true`, inside `BEGIN` |
| No direct pool queries on tenant tables | grep for `pool.query(` | none in tenant code |
| Fail closed | `SELECT * FROM risks` without a tenant | 0 rows |
| App role cannot bypass | `\du` and table owner | not owner, not superuser, or `FORCE` set |
| Concurrency test | parallel requests for 2+ tenants | no cross-tenant rows |

## What to do tomorrow

1. Grep the codebase for `set_config`, `SET app.` and `pool.query(` in code that touches tenant tables.
2. Introduce a single `withTenant` helper and route tenant queries through it.
3. Add the `release` reset and remove any default for the tenant setting.
4. Check the application's role: not owner, not superuser, or `FORCE ROW LEVEL SECURITY`.
5. Write a concurrent test that runs requests for two tenants in parallel and asserts that no row crosses over.

Related: [node-postgres transactions and the pool](/en/blog/node-postgres-pool-begin-transaction-race) and [node pg pool exhaustion](/en/blog/node-postgres-connection-pool-exhaustion). If you are designing a multi-tenant schema and want it reviewed, see our [PostgreSQL database architecture service](/en/pricing/databases). Official references: [row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) and [SET](https://www.postgresql.org/docs/current/sql-set.html). Credit to the answerers in the Stack Overflow thread (Zegarek, Laurenz Albe, Franck Pachot) for the diagnosis.

## FAQ

### Does PgBouncer in transaction mode break RLS?

Only if tenant statements run outside one explicit transaction. In transaction mode each statement may go to a different backend. Keep the tenant setting and the queries inside one `BEGIN … COMMIT`.

### Why not `SET app.current_tenant = $1`?

`SET` does not accept bind parameters, so drivers return a syntax error. Use `SELECT set_config('app.current_tenant', $1, true)` and never concatenate the tenant into SQL.

### Is a separate database per tenant safer?

It isolates harder, but it multiplies connections, migrations and backups. For many small tenants, RLS with the three layers above is the more practical design.
