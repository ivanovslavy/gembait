When a Node.js service starts throwing `sorry, too many clients already`, the node pg pool is almost always involved, but rarely in the way people expect. The pool did not fail. It did exactly what it was configured to do, and the configuration was never a single decision. This article explains the three ways a `pg` pool runs dry and gives you a short set of settings and habits that prevent it.

## Three errors, one cause

Pool exhaustion shows up under three different messages, which is why teams lose hours treating them as separate bugs:

| Message | Who says it | What it means |
|---|---|---|
| `timeout exceeded when trying to connect` | your app's pool | every client is checked out and none came back within `connectionTimeoutMillis` |
| `FATAL: sorry, too many clients already` | PostgreSQL | the server reached `max_connections` (default 100) |
| `remaining connection slots are reserved…` | PostgreSQL | same ceiling, hit three slots earlier because of `superuser_reserved_connections` |

The first one often never appears. The default `connectionTimeoutMillis` in node-postgres is `0`, which means "wait forever". Instead of an error you get hanging requests and a load balancer queue that backs up until the whole service looks down.

## Why the node pg pool runs out: the multiplication nobody does

The `max` setting in `new Pool({ max: 20 })` is a per-process budget, not a global one. Ten containers with the default `max: 10` can ask PostgreSQL for 100 connections, which is the server's entire default ceiling, before you count the migration job, the cron worker and the person connected with `psql`.

So the real formula is:

```
pool.max × app instances (at peak) + headroom for jobs and admins
  ≤ max_connections − superuser_reserved_connections
```

With `max_connections = 100`, 3 reserved slots and 17 kept spare, 80 remain for the web tier. Four instances can use `max: 20` each. If autoscaling doubles the instances, the same setting now needs 160. Pool size and instance count are one decision. Write it down next to your autoscaling limits.

Raising `max_connections` is the tempting shortcut, and usually the wrong one. Every PostgreSQL connection is a separate server process with its own memory, so hundreds of mostly idle connections trade a hard failure for slow, memory-hungry performance.

![Abstract isometric illustration of a postgres pool whose connection slots go dark one by one along a pipeline](/images/blog/node-postgres-connection-pool-exhaustion/mid.webp)

## The leak that drains a correct pool

Even a well-sized postgres pool empties if clients do not come back. The [node-postgres pooling guide](https://node-postgres.com/features/pooling) is explicit: if you check out a client and never release it, the pool will eventually be empty forever. The classic version is a manual transaction where `client.release()` sits at the end of the `try` block. The first exception skips it and the client is gone.

```js
const client = await pool.connect();
try {
  await client.query('BEGIN');
  // ... work that can throw
  await client.query('COMMIT');
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  throw err;
} finally {
  client.release(); // every path, every time
}
```

Two rules follow. Tie every `pool.connect()` to a `client.release()` in `finally`. And when you need a single query, use `pool.query()`, which checks out and returns the client for you. Manual checkout is only for work that must stay on one connection, such as transactions, a deeper topic covered in our article on [node-postgres transactions](/en/blog/node-postgres-pool-begin-transaction-race).

## Settings that fail loudly instead of hanging

```js
const pool = new Pool({
  max: 20,                        // from the formula above
  idleTimeoutMillis: 10_000,      // drop idle clients
  connectionTimeoutMillis: 5_000, // fail fast instead of waiting forever
});

pool.on('error', (err) => {
  console.error('idle client error', err); // do not crash the process
});
```

`connectionTimeoutMillis` turns a silent hang into a fast, retryable 503. The `error` listener matters just as much: the docs warn that an idle client error with no listener becomes an uncaught exception that can crash the process. A database restart or a failover then takes your app down too, even with no request in flight.

## When sizing stops working: serverless and PgBouncer

Serverless platforms create instances on demand, so you cannot know the peak instance count and the formula breaks. The answer is an external pooler such as PgBouncer in transaction mode, which lets many app connections share a few real database connections. The known trap is prepared statements (`prepared statement "S_1" does not exist`). PgBouncer 1.21 and later can track them with `max_prepared_statements`. On older versions, disable prepared statements in the client.

## What to do tomorrow

1. Write the formula with your real numbers: `max_connections`, reserved slots, peak instance count, `pool.max`.
2. Set `connectionTimeoutMillis` to a few seconds and add `pool.on('error')`.
3. Search the codebase for `pool.connect(` and confirm each has `release()` in `finally`.
4. Check `pg_stat_activity` grouped by `state`. A growing `idle in transaction` count points to a leak.
5. If you run serverless, put a pooler in front before the next traffic spike.

If you want a second pair of eyes on this, it is the kind of foundation we cover in our [Node.js backend and API work](/en/pricing/backend-apis).

## FAQ

### What is a good value for pool max?

Start from the database, not the app: usable connections minus headroom, divided by the peak number of instances. For many small services, 10–20 per instance is enough.

### Why does the pool work in tests but fail in production?

Tests run one request at a time in one process. Leaks and multiplication only build up under concurrency and over days.

### Should I create a new Pool per request?

No. Create one pool when the process starts and reuse it. A pool per request removes the reuse and opens unbounded connections.
