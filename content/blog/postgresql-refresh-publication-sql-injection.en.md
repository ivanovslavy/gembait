If you run logical replication on PostgreSQL 16, 17 or 18, PostgreSQL REFRESH PUBLICATION (`ALTER SUBSCRIPTION ... REFRESH PUBLICATION`) had an SQL injection bug until the May 14, 2026 minor releases. The short answer: upgrade to 18.4, 17.10 or 16.14, cut the publisher-side role down to `REPLICATION`, and check the subscriber for table names with quotes in them. The rest of this article explains why a "read-only" refresh could run SQL on the publisher, and how to verify each fix in a few minutes.

## What went wrong in PostgreSQL REFRESH PUBLICATION

Logical replication copies selected tables from a publisher to a subscriber. The mental model most of us carry is one-way: data and authority flow from publisher to subscriber.

`REFRESH PUBLICATION` quietly breaks that model. When the subscriber refreshes its list of replicated tables, it builds a query and sends it to the publisher, which runs it with the subscription's login. Inside `check_publications_origin()` in `subscriptioncmds.c`, that query was assembled with a `printf`-style call that pasted schema and table names in without quoting:

```c
appendStringInfo(&cmd,
    "... AND N.nspname = '%s' AND C.relname = '%s' ...",
    schemaname, relname);
```

The names come from the subscriber's own catalog. A subscriber-side user who can create a table can name it `tab'le`. The apostrophe closes the string early on the publisher, and whatever follows is read as SQL. The flaw is tracked as [CVE-2026-6638](https://www.postgresql.org/support/security/CVE-2026-6638/) and had been present since PostgreSQL 16.

The severity score is 3.7, and that number is fair: the attacker needs a login on the subscriber that can create tables, and someone else has to run `REFRESH PUBLICATION` afterwards. The damage depends on what the publisher-side role may do. If it is replication-only, very little. If it was granted extra powers "for convenience", much more.

## The analysis: a trust boundary nobody drew

The interesting part is not the missing quote. It is where the untrusted input came from. Nobody treats system catalog data as hostile, because no user typed it into a form. Yet here the subscriber wrote part of a query that the publisher executed. For that one operation, the subscriber was an untrusted client of the publisher.

Two lessons follow, and both apply far beyond this CVE:

- **Identifiers are input.** Table and schema names can carry injection just like form fields. Any code that builds SQL from strings must quote them, wherever they come from.
- **Draw trust boundaries per operation, not per system.** "The publisher is trusted, the subscriber is not" describes the data flow. It says nothing about who writes the commands.

You also cannot find this bug by scanning your application code. No application code is involved.

![Abstract isometric illustration of a table name wrapped in protective quotation marks, the idea behind the CVE-2026-6638 fix](/images/blog/postgresql-refresh-publication-sql-injection/mid.webp)

## The fix and the three checks

The patched releases wrap both names in `quote_literal_cstr()`, the same escaping used elsewhere in the server. The upgrade is step one. The checks below reduce the blast radius of the next bug in this area.

| Step | Command | Good result |
|---|---|---|
| 1. Patch | `SELECT version();` | 18.4+, 17.10+ or 16.14+ |
| 2. Publisher role | `\du replicator` | `Replication` only: no superuser, no create role, no `pg_read_server_files` / `pg_write_server_files` |
| 3. Subscriber schema | `\dn+ public` | `CREATE` not granted to `PUBLIC` |
| 4. Planted names | query below | no rows |

For step 3, clusters upgraded from before PostgreSQL 15 may still carry the old open grant:

```sql
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
```

For step 4, look for names containing quotes or backslashes on any subscriber:

```sql
SELECT n.nspname, c.relname
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relname ~ $$['"`\\]$$
   OR n.nspname ~ $$['"`\\]$$;
```

A table name with an apostrophe is rare enough in production that any hit deserves a manual look.

The same releases also fix CVE-2026-6476 in `pg_createsubscriber` (PostgreSQL 17 and 18), where the subscription name was inserted unsafely and ran as superuser. If you build subscribers with that tool, treat it as the more urgent of the two.

## What to do tomorrow

1. Run `SELECT version();` on every publisher and subscriber and schedule the minor upgrade where it is missing.
2. List the publisher-side replication role's grants and remove everything except `REPLICATION` and the table read access it needs.
3. Revoke `CREATE` on `public` from `PUBLIC` on subscribers.
4. Run the planted-names query once on each subscriber.
5. Turn on `log_statement = 'ddl'` on the publisher, so that the next odd statement leaves a trace.

If you want a second pair of eyes on roles, grants and replication design, that is part of our [PostgreSQL database architecture work](/en/pricing/databases). Related reading: [PostgreSQL streaming replication setup](/en/blog/postgresql-streaming-replication-high-availability) and [why row level security can leak between tenants](/en/blog/postgres-rls-leaks-between-tenants-pool).

Sources: the [CVE-2026-6638 advisory](https://www.postgresql.org/support/security/CVE-2026-6638/), the [PostgreSQL 18.4 release notes](https://www.postgresql.org/docs/18/release-18-4.html) and Christophe Pettus's [overview of the eleven CVEs](https://thebuild.com/blog/2026/05/14/eleven-cves-walk-into-a-release/). The bug was reported by Pavel Kohout (Aisle Research) and fixed by Noah Misch.

## FAQ

### Do I need to act if I don't use logical replication?

Not for this CVE. Without `CREATE SUBSCRIPTION` objects the vulnerable code never runs, and streaming (physical) replication is not affected. Upgrade anyway: the same release fixes ten other CVEs.

### Why is the score only 3.7?

The attacker needs a subscriber login that can create tables, a second person must run `REFRESH PUBLICATION`, and the injected SQL runs as the publisher-side role, which should be replication-only.

### Can I tell whether it was exploited?

Only if you logged DDL or statements on the publisher. Search the server logs for unusual statements run by the subscription's role. Without that logging there is nothing to reconstruct.
