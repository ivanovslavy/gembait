Stripe webhook idempotency usually gets implemented as "look up the event ID, and if it is new, process it". That check passes every local test and still charges a customer twice in production. The reason is not Stripe. The check is two operations, and anything running more than one worker can slip a second copy of the same event through the gap between them.

Below: where the gap is, the SQL statement that closes it, and a checklist for your own handler.

## Why duplicates are normal, not rare

Stripe says it plainly in its [webhook documentation](https://docs.stripe.com/webhooks): endpoints occasionally receive the same event more than once, and delivery order is not guaranteed. Retries continue for up to three days in live mode.

The common case is not exotic. Your endpoint is slow for a moment, Stripe times out and queues a retry, and the original request finishes at the same time. Now two identical POSTs hit two workers behind your load balancer. A public P0 report on the [SwiftCause donations platform (issue #525)](https://github.com/YNVSolutions/SwiftCause_Web/issues/525) describes exactly this: duplicate donation rows from one event.

## The check-then-insert trap

The pattern in most tutorials:

```js
// ❌ Two steps: SELECT, then INSERT
const { rows } = await pg.query(
  'SELECT 1 FROM webhook_events WHERE stripe_event_id = $1', [event.id]);
if (rows.length) return res.sendStatus(200);
await handleStripeEvent(event);          // email, order, external calls
await pg.query('INSERT INTO webhook_events (stripe_event_id) VALUES ($1)', [event.id]);
```

Worker A selects and finds nothing. Worker B selects a millisecond later and also finds nothing. Both run the side effects. A unique constraint may reject the second insert, but only after the email went out twice. Every request returned `200`, so monitoring sees nothing.

A queue only moves the race to the consumers, and a Redis lock adds TTLs and a new way to hang. The database already has the primitive you need.

## Stripe webhook idempotency with one atomic INSERT

Fold "have I seen it?" and "remember it" into one statement:

```sql
CREATE TABLE webhook_events (
  stripe_event_id TEXT PRIMARY KEY,
  event_type      TEXT        NOT NULL,
  payload         JSONB       NOT NULL,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at    TIMESTAMPTZ
);
```

```js
// ✅ One statement claims the event
const claim = await pg.query(
  `INSERT INTO webhook_events (stripe_event_id, event_type, payload)
   VALUES ($1, $2, $3)
   ON CONFLICT (stripe_event_id) DO NOTHING
   RETURNING stripe_event_id`,
  [event.id, event.type, event]);

if (claim.rowCount === 0) return res.sendStatus(200); // someone else has it
```

`INSERT ... ON CONFLICT` is atomic even under high concurrency, as the [PostgreSQL INSERT documentation](https://www.postgresql.org/docs/current/sql-insert.html) states. Only one transaction wins the row. `RETURNING` hands back a row only when the insert really happened, so `rowCount` tells you whether you won. No second query, no lock service.

![Abstract isometric illustration of two identical envelopes reaching a single turnstile where only one passes, showing duplicate Stripe webhook events being filtered](/images/blog/stripe-webhook-idempotency-race-condition/mid.webp)

## Three details that decide whether it holds

1. **Verify the signature first.** Run `stripe.webhooks.constructEvent` on the raw body before touching the database. Otherwise a forged request can pre-claim a real event ID and the genuine event is silently ignored.
2. **Plan for a crash after the claim.** If the handler dies before `processed_at` is set, Stripe's retry will find the row and do nothing. Either delete the row in the error branch, or run a sweep for `processed_at IS NULL` older than ten minutes and alert or reprocess.
3. **Use a transaction when you can.** If every side effect is a write in the same PostgreSQL database, wrap the claim and the writes in one transaction. A rollback removes the claim too, and the retry starts clean. Emails and external API calls cannot be rolled back, which is why the two-step "claim, then mark processed" version exists.

## Review checklist

| Check | How to verify |
|---|---|
| Signature verified on the raw body | `express.raw` on the route, `constructEvent` before any query |
| Unique index on the event ID | `\d webhook_events` shows a primary key or unique index |
| Claim is one statement | No `SELECT` before the `INSERT` for the same ID |
| Handler returns 2xx fast | Heavy work queued after the claim, endpoint well under Stripe's timeout |
| Stuck claims are visible | Query or alert on `processed_at IS NULL` older than 10 minutes |
| Order-independent logic | Handler reads current object state instead of trusting event order |

The general rule reaches beyond Stripe: any "check, then act" on shared rows has a race window. `INSERT ... ON CONFLICT ... RETURNING`, `UPDATE ... WHERE status = 'pending' RETURNING` and `SELECT ... FOR UPDATE SKIP LOCKED` all turn two steps into one. The same trap appears inside your own transactions too; see [node-postgres transactions on a pool](/en/blog/node-postgres-pool-begin-transaction-race).

## What to do tomorrow

- Search your codebase for `stripe_event_id` and look at what runs before the insert.
- Replace any select-then-insert with the `ON CONFLICT DO NOTHING RETURNING` claim.
- Add the stuck-claim query to your monitoring.
- Fire the same event twice in parallel from a test (`stripe trigger` plus a replay) and confirm one side effect.
- Check that outgoing calls use their own keys: [Stripe idempotency keys](/en/blog/stripe-idempotency-key-breaks-after-login) protect the other direction.

If you want this reviewed or built on your own Stripe and PayPal accounts, that is what our [payment integration service](/en/pricing/payment-integrations) covers.

## FAQ

### Does any unique constraint work, or only a primary key?

Any unique index works. `ON CONFLICT (column)` can target a unique index, so you can keep an integer primary key and add `UNIQUE (stripe_event_id)`. The atomicity is the same.

### Does this work in MySQL or SQLite?

Yes, with their own syntax: `INSERT ... ON DUPLICATE KEY UPDATE` in MySQL and `INSERT ... ON CONFLICT DO NOTHING` in SQLite. Check how each reports whether a row was inserted before relying on it.

### Is this the same as Stripe's Idempotency-Key header?

No. That header protects requests you send to Stripe. This pattern protects events Stripe sends to you. Most applications need both.
