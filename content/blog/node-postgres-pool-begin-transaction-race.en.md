A node-postgres transaction written as `pool.query('BEGIN')`, a few `pool.query('UPDATE …')` calls and `pool.query('COMMIT')` passes every test and still corrupts data in production. Nothing throws. The SQL is correct. The problem is that the statements do not run on the same connection, so there is no transaction at all. This article explains why, how to spot it, and the one pattern that is safe.

## The rule the docs state in one sentence

The [node-postgres transactions page](https://node-postgres.com/features/transactions) says it plainly: you must use the same client instance for all statements within a transaction, and you should not use transactions with `pool.query`.

The reason is how PostgreSQL works. A transaction, with its locks and its uncommitted rows, belongs to one server connection. `pool.query()` takes any free connection from the pool, runs one statement and gives the connection back. Under light load the pool keeps handing you the same connection, so the "transaction" works by accident. Under real concurrency it does not:

| Statement | Connection | What PostgreSQL actually does |
|---|---|---|
| `BEGIN` | A | opens a transaction on A that nothing else uses |
| `UPDATE … balance - 100` | B | runs and commits on its own, outside any transaction |
| `UPDATE … balance + 100` | C | also runs and commits on its own; if it fails, nothing rolls back the first update |
| `COMMIT` | D | warns that no transaction is in progress |

The money left one account and never reached the other, and no error reached your code.

## Why a node-postgres transaction survives code review

This bug is hard to see for three reasons. Tests run requests one at a time, so the pool always returns the same connection. Raising the pool size makes the split rarer, which looks like a fix. And the broken version reads exactly like the correct one, except for one word: `pool` instead of `client`.

The usual debugging path makes it worse. Teams add `SELECT … FOR UPDATE`, but the lock is taken on one connection and the update runs on another, so the lock protects nothing.

![Abstract isometric illustration of one transaction split across three connection slots, showing a pool.connect lock on the wrong slot](/images/blog/node-postgres-pool-begin-transaction-race/mid.webp)

## The only safe pattern: hold one client

Check out one client with `pool.connect()`, run every statement on it, and release it in `finally`:

```js
async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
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

await withTransaction(pool, async (client) => {
  await client.query('UPDATE accounts SET balance = balance - $1 WHERE id = $2', [amount, fromId]);
  await client.query('UPDATE accounts SET balance = balance + $1 WHERE id = $2', [amount, toId]);
});
```

The wrapper is the important part. Inside the callback only `client` exists, so nobody can write `pool.query` by mistake. Every transaction in the codebase gets the same shape.

Three details are worth keeping:

- **`finally` always releases.** A client that is not released is lost to the pool. Enough of them and every request hangs, the failure described in our article on [node pg pool exhaustion](/en/blog/node-postgres-connection-pool-exhaustion).
- **`ROLLBACK` can throw too.** If the connection died, you get `Client was closed and is not queryable`. Swallowing the rollback error keeps the original error, which is the one you need.
- **Do not wait on slow work inside the transaction.** An external API call between two queries keeps locks open, and PostgreSQL's `idle_in_transaction_session_timeout` may kill the session. Fetch external data before `BEGIN`.

ORMs follow the same rule. Prisma's `$transaction(async (tx) => …)` is safe only if you use `tx` inside it. Calling the global client inside the callback recreates the same split.

## A quick audit checklist

- [ ] Search for `pool.query('BEGIN` and `pool.query("BEGIN`. Every hit is a bug.
- [ ] Every `pool.connect()` has `release()` in `finally`.
- [ ] Transactions go through one wrapper, not hand-written blocks.
- [ ] No `await fetch(…)` or other network calls between `BEGIN` and `COMMIT`.
- [ ] Inside ORM transaction callbacks, only the transaction object is used.

## What to do tomorrow

1. Run the search from the checklist and list every place that opens a transaction.
2. Add a `withTransaction` helper and move the first two call sites to it.
3. Write one concurrency test: 100 parallel transfers against a pool with `max: 2`, then assert the total balance did not change.
4. Set `idle_in_transaction_session_timeout` on the database so a forgotten transaction cannot hold locks forever.

Transaction handling, pooling and error paths are part of every backend we build in our [Node.js backend and API service](/en/pricing/backend-apis).

## FAQ

### Why does my test suite never catch this?

Tests usually send one request at a time, so all statements land on the same connection. Only parallel requests against a small pool make the split visible.

### What does "Client was closed and is not queryable" mean here?

The connection was closed, often by a database timeout or restart, while your code still held the client. Release it in `finally` and let the error from the original statement surface.

### Is a multi-statement string like `BEGIN; UPDATE; COMMIT` safe?

It runs on one connection, so it is atomic, but you cannot pass parameters safely across statements or roll back based on a result. Use a held client instead.
