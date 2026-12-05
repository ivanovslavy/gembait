A PostgreSQL streaming replication setup gives you a standby server that is seconds behind the primary, so a dead machine means a switchover instead of a restore from last night's backup. The setup itself takes under an hour. The decisions around it (synchronous or not, who promotes the standby, how the application finds the new primary) are what decide whether it actually saves you on the bad day. This guide covers both.

## How streaming replication works

PostgreSQL writes every change to the Write-Ahead Log (WAL) before it touches the data files. Streaming replication ships those WAL records continuously from the **primary** (the server that accepts writes) to one or more **standbys**, which replay them against their own copy of the data. When the primary fails, you **promote** a standby: it stops replaying and starts accepting writes.

The first decision is how much data you can afford to lose.

| Mode | What the primary waits for | Data loss on primary crash | Cost |
|---|---|---|---|
| Asynchronous (default) | nothing | the last few transactions not yet shipped | none |
| Synchronous (`remote_write`) | standby received the WAL | none in practice | small latency per commit |
| Synchronous (`on`) | standby flushed the WAL to disk | none | more latency per commit |
| Synchronous (`remote_apply`) | standby applied the change | none, and reads on the standby are current | the most latency |

A useful rule: asynchronous for most applications, synchronous for data where a lost transaction means a lost payment or order. Note the trap of synchronous mode with a single standby: if that standby goes down, commits on the primary block. Use two standbys, or be ready to switch to asynchronous during maintenance.

## PostgreSQL streaming replication setup, step by step

**On the primary**, in `postgresql.conf`:

```conf
wal_level = replica
max_wal_senders = 5
wal_keep_size = 1GB
listen_addresses = '*'
# optional, for synchronous mode:
# synchronous_standby_names = 'standby01'
```

Allow the standby to connect for replication in `pg_hba.conf`, from its address only:

```conf
host  replication  replicator  10.0.0.2/32  scram-sha-256
```

Create a dedicated role that can do nothing but replicate, then reload:

```sql
CREATE ROLE replicator WITH REPLICATION LOGIN PASSWORD '...';
```

**On the standby**, clone the primary with `pg_basebackup`. The `-R` flag writes `standby.signal` and the connection settings for you; `-C -S` creates a replication slot so the primary keeps WAL until the standby has it:

```bash
sudo -u postgres pg_basebackup -h 10.0.0.1 -U replicator \
  -D /var/lib/postgresql/16/main -P -Xs -R -C -S standby01
```

Start PostgreSQL on the standby. `hot_standby = on` (the default) lets it serve read-only queries.

![Abstract isometric illustration of two database servers linked by a stream of log segments with a gauge measuring replication lag](/images/blog/postgresql-streaming-replication-high-availability/mid.webp)

## Verify it, then watch the lag

On the primary:

```sql
SELECT client_addr, state, sync_state, replay_lag,
       pg_wal_lsn_diff(sent_lsn, replay_lsn) AS lag_bytes
FROM pg_stat_replication;
```

`state = streaming` means it works. On the standby, `SELECT pg_is_in_recovery();` must return `true`.

Replication lag is the number that matters afterwards. A standby that is an hour behind is not a failover target. Alert on three things: `replay_lag` above your tolerance, a missing row in `pg_stat_replication`, and disk usage of the WAL directory on the primary. The last one matters because a replication slot keeps WAL for a disconnected standby forever. Set `max_slot_wal_keep_size` so that a dead standby cannot fill the primary's disk.

## Failover: the part to rehearse

Promote a standby with either of these:

```bash
sudo -u postgres pg_ctl promote -D /var/lib/postgresql/16/main
```

```sql
SELECT pg_promote();
```

Older guides mention a trigger file; `promote_trigger_file` was removed in PostgreSQL 16, so use the commands above.

Promotion is the easy half. The application must then reach the new primary: through a connection pooler such as PgBouncer, a floating IP, or a DNS name with a short TTL. And the old primary must never come back as a second primary. Before reattaching it, rebuild it as a standby (`pg_rewind` or a fresh `pg_basebackup`).

Manual failover is fine when someone is on call and minutes of downtime are acceptable. When they are not, use a tool such as Patroni, which keeps leader state in etcd or Consul and handles promotion and fencing. Automate only after the manual procedure works.

## What to do tomorrow

1. Write down how many seconds of lost writes you can accept. That decides synchronous or asynchronous.
2. Build one standby with `pg_basebackup -R -C -S` and check `pg_stat_replication`.
3. Set `max_slot_wal_keep_size` and add alerts for lag and WAL disk usage.
4. Rehearse a promotion on a copy and time it, including the application switch.
5. Keep backups anyway: replication copies a `DROP TABLE` to the standby within seconds.

For the bigger picture, see [failover on a small budget](/en/blog/building-failover-infrastructure-on-a-budget) and the [logical replication security fix in REFRESH PUBLICATION](/en/blog/postgresql-refresh-publication-sql-injection). If you want the setup designed and tested for you, that is part of our [PostgreSQL database architecture service](/en/pricing/databases). Reference: the official [PostgreSQL documentation on log-shipping standby servers](https://www.postgresql.org/docs/current/warm-standby.html).

## FAQ

### Is streaming replication a backup?

No. It copies every change, including mistakes and deletions, to the standby almost immediately. You still need backups with point-in-time recovery.

### Can I read from the standby?

Yes, with `hot_standby = on`. Long queries on the standby can conflict with replay; `hot_standby_feedback = on` reduces cancellations at the cost of some bloat on the primary.

### Synchronous or asynchronous?

Asynchronous unless losing the last committed transactions is unacceptable. If you choose synchronous, run at least two standbys so one failure does not stop writes.
