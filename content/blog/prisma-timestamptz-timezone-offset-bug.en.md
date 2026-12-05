If you use Prisma with PostgreSQL, a `timestamptz` column and the `@prisma/adapter-pg` driver adapter, check your Prisma timestamptz timezone handling: a bug reported in [prisma/prisma#29662](https://github.com/prisma/prisma/issues/29662) dropped the timezone offset on writes and rewrote it on reads. The two errors cancel out inside Prisma, so your app looks correct while the stored instants are shifted by the database session's offset. The safe setup: database timezone set to UTC, an adapter version that contains the fix, and one round-trip check with a tool other than Prisma.

## The Prisma timestamptz timezone bug in one paragraph

PostgreSQL's `timestamptz` does not store a timezone. It stores one universal instant, and the offset in your input literal is the only thing that tells PostgreSQL which instant you mean. The [documentation](https://www.postgresql.org/docs/current/datatype-datetime.html) is explicit: a string with an explicit zone is converted to UTC using that offset; a string without one is interpreted in the session's `TimeZone`.

The adapter sent this:

```sql
INSERT INTO "Posts" (publish_date) VALUES ('2026-06-26 18:20:07');
```

instead of this:

```sql
INSERT INTO "Posts" (publish_date) VALUES ('2026-06-26 18:20:07+00');
```

Same digits, different instant. The reporter's database ran on `America/Monterrey` (UTC-6), so PostgreSQL stored a moment six hours in the future, and a sensible `CHECK (publish_date <= CURRENT_TIMESTAMP)` constraint rejected the row. On the way back, a normalizer replaced the offset PostgreSQL returned with `+00:00`, shifting the value back by the same six hours.

## Why your tests did not catch it

This is the part worth remembering beyond Prisma. **A symmetric bug is invisible to round-trip tests.** When the same library encodes and decodes, its mistakes cancel. Insert through Prisma, read through Prisma, assert: green. The corruption becomes visible only at a boundary Prisma does not own:

- a `CHECK` constraint or trigger that compares with `now()`;
- a raw SQL report or BI dashboard;
- a second service, another language, or `psql`;
- any session that changes `TimeZone`.

That is how it surfaced in the original report: not as a wrong value in the app, but as a constraint violation.

![Abstract isometric illustration of a small timezone offset tag falling off a package between two machines, with clock rings drifting out of alignment](/images/blog/prisma-timestamptz-timezone-offset-bug/mid.webp)

## Who is affected

| Your setup | Stored data | Action |
|---|---|---|
| Driver adapter (`adapter-pg`, `adapter-neon`, `adapter-ppg`), database `TimeZone` = UTC, app sends `Date` objects | correct | set UTC explicitly, upgrade, verify once |
| Driver adapter, database `TimeZone` not UTC | shifted by the session offset | upgrade, audit and repair rows |
| ISO strings with non-zero offsets passed to Prisma | possibly shifted | verify with raw SQL |
| No driver adapter (default Prisma engine) | not this code path | still verify once |

The fix proposed in [PR #29666](https://github.com/prisma/prisma/pull/29666) formats `timestamptz` values with the offset on write and keeps the offset PostgreSQL sends on read, across the three adapters that shared the same code. Check the issue and the release notes for the version that ships it before you rely on it.

## The fix you control today

**Pin the database to UTC.** With the session timezone at UTC, a missing `+00` changes nothing for UTC instants, and a JavaScript `Date` is always a UTC instant underneath:

```sql
ALTER DATABASE yourdb SET timezone TO 'UTC';
```

Treat local time as a display concern in the UI, never as a storage concern.

**Keep `timestamptz`.** This bug is not a reason to switch types. Prisma maps `DateTime` to `timestamp(3)` by default, so opt in with `@db.Timestamptz()`.

**Verify outside Prisma.** Insert a known instant with an explicit non-zero offset, then read it with `psql`:

```sql
SELECT publish_date AT TIME ZONE 'UTC' FROM "Posts" WHERE id = 1;
```

If the UTC value differs from what you sent, you are affected.

**Repair deterministically.** If rows were written under a non-UTC session, each is off by exactly that session's offset at write time (watch daylight-saving changes). Fix them with a scoped `UPDATE` in a transaction, after checking a sample against an independent source such as logs.

## What to do tomorrow

1. Run `SHOW timezone;` on each database your app uses, and in a session opened by the app.
2. Check `package.json` for `@prisma/adapter-pg`, `adapter-neon` or `adapter-ppg`, and upgrade to a release with the fix.
3. Set `ALTER DATABASE ... SET timezone TO 'UTC'` where it is not already.
4. Add one test that writes through Prisma and reads through raw SQL.
5. If any database ran non-UTC, list the affected tables and time window before repairing.

Related: [PostgreSQL row level security in multi-tenant apps](/en/blog/postgres-rls-leaks-between-tenants-pool) and [node-postgres transactions](/en/blog/node-postgres-pool-begin-transaction-race). Schema decisions like timestamp types are part of our [database architecture work](/en/pricing/databases). Credit to `@Vanadium-Milk` for the reproduction, including the read-side catch, and to `@amalv35` for the fix.

## FAQ

### Am I affected if my database already runs in UTC?

Your stored instants are almost certainly correct, as long as the app sends UTC instants. Verify once with raw SQL anyway.

### Should I use `timestamp` or `timestamptz`?

`timestamptz` in almost every case. A plain `timestamp` is a wall-clock reading without an anchor and pushes the "which timezone?" question onto every future reader.

### Can shifted data be repaired?

Yes. The shift equals the session offset at write time, so a scoped `UPDATE` with the inverse interval repairs it. Verify a sample first.
