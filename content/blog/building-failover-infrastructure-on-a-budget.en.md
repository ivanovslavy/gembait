Linux server failover does not need enterprise hardware or a managed high-availability product. For a typical web application, two servers, a movable IP address, a PostgreSQL standby and a careful health check cover the failures that actually happen: a crashed host, a broken disk, a kernel panic. This guide explains the design, the order of operations, and the two traps that turn a cheap failover into a data problem.

## What failover is supposed to do

Failover does not prevent failures. It shortens the time between "it broke" and "it works again". A budget setup has three layers:

| Layer | Component | What it protects against |
|---|---|---|
| Network | a floating IP (an address you can move between servers by API) | the main server disappearing |
| Application | two identical app servers, one active, one standby | host or OS failure |
| Data | PostgreSQL streaming replication to a hot standby | losing the primary database |

Many hosting providers offer a floating or failover IP with an API. Hetzner Cloud, for example, documents an `assign` action that moves the address to another server in seconds, with no DNS change. Clients keep using the same IP and simply reconnect.

## Linux server failover step by step

The order matters more than the tools. A safe switch looks like this:

1. **Detect.** A health check on the standby calls the main server's health endpoint every few seconds. One failed check is noise. Require several in a row, and check from more than one place if you can.
2. **Fence.** Make sure the old primary cannot accept writes. Stop its application and database, or remove it from the network. This is the step most scripts skip.
3. **Promote the database.** Turn the standby into the primary with `pg_ctl promote` or `SELECT pg_promote();`.
4. **Move the IP.** Call the provider's API to assign the floating IP to the standby. The address must also be configured on the standby's network interface, or traffic arrives and goes nowhere.
5. **Verify and alert.** Run a real request through the public address and notify a human. Automatic failover should never be silent.

The full replication setup behind step 3 is covered in our guide to [PostgreSQL streaming replication setup](/en/blog/postgresql-streaming-replication-high-availability).

![Abstract isometric illustration of a floating IP beam moving from a dark primary server to a lit standby server](/images/blog/building-failover-infrastructure-on-a-budget/mid.webp)

## Trap one: split brain

The most dangerous failure is not a dead server. It is a server that is alive but unreachable from the standby. The check fails, the standby promotes itself, and now two databases accept writes. When the network heals, you have two diverging histories and no automatic way to merge them.

Fencing is the answer: stop or cut off the old primary before promotion, and confirm the failure from a second vantage point. If you cannot fence reliably, a manual "promote" button with an alert is safer than a fully automatic switch. Losing minutes beats losing consistency.

## Trap two: synchronous replication that blocks writes

Synchronous replication sounds like the safe choice: every commit waits until the standby confirms it. But if the standby goes down, commits on the primary wait too, and your application stops writing even though the primary is healthy. Either run asynchronous replication and accept a small window of possible data loss, or run synchronous replication with a plan for what happens when the standby is unavailable. Decide this on purpose and write it down.

## The application has to survive the switch

Infrastructure failover takes seconds, and your app must ride through them:

- **Retry connections** a few times with a short pause instead of crashing on the first error.
- **Handle idle connection errors** in your database pool, so a promotion does not kill the process. The pool settings are explained in our article on [node pg pool exhaustion](/en/blog/node-postgres-connection-pool-exhaustion).
- **Keep app servers stateless.** Sessions live in the database or a shared store, so switching servers does not log users out.

## Know what it does not cover

Two servers in one data centre do not survive the loss of that data centre, and replication does not replace backups: it copies a bad `DELETE` to the standby within milliseconds. Keep tested off-site backups and monitor replication lag, because a standby hours behind is not a standby.

## What to do tomorrow

1. Write your failover runbook in five steps: detect, fence, promote, move IP, verify.
2. Check whether your replication is synchronous or asynchronous and decide what happens if the standby is down.
3. Add an alert on replication lag and on every automatic failover.
4. Run a planned failover on a quiet day and time it.
5. Test a restore from backup, separately from failover.

We set up hardened servers, standby databases and alerting as part of our [Linux servers and DevOps service](/en/pricing/linux-devops), with lag and health alerts from our [monitoring systems](/en/pricing/monitoring).

## FAQ

### Is automatic failover always better than manual?

No. Without reliable fencing, automatic failover can cause split brain. A manual switch with a fast alert is often the safer first step.

### Does replication replace backups?

No. Replication copies mistakes instantly. Keep off-site backups and test restores regularly.

### Do I need DNS changes for failover?

Not with a floating IP. The address moves between servers by API, so clients keep the same IP and only reconnect.
