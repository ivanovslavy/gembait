A Stripe integration that works in test mode is not yet ready for real money. Most go-live problems come from things a happy-path demo never touches: a webhook that arrives twice, a refund issued from the Dashboard, a card that fails on renewal. This checklist covers what a correct Stripe integration for a small SaaS needs before you switch to live keys, and how to check each item.

The basis is Stripe's own [go-live checklist](https://docs.stripe.com/get-started/checklist/go-live) and webhook documentation; the grouping and priorities are ours.

## The Stripe integration checklist at a glance

| Item | Why | How to check |
|---|---|---|
| Test and live keys separated | A live key in staging charges real cards | `sk_live_` appears nowhere in the repo or CI logs |
| API version pinned | Payloads follow the account version unless pinned | Version set in the library and on the endpoint |
| Signature verified on raw body | Anyone can POST a fake "paid" event | A wrong signature gets a 400 |
| Idempotent webhook handling | Stripe may send an event twice | Resend an event; the order changes once |
| No reliance on event order | Delivery order is not guaranteed | Handler reads current object state |
| Fast 2xx response | Slow handlers time out and get retried | Heavy work is queued |
| Refunds handled both ways | Dashboard refunds bypass your code | Refund in Dashboard; database follows |
| Disputes routed to a person | Funds are pulled back, evidence has a deadline | `charge.dispute.created` alerts someone |
| Tax and receipts configured | Customers and accountants need correct documents | One live payment yields the right receipt |
| Failed payments monitored | Silent renewal failures become churn | Alert on `invoice.payment_failed` |

## Keys and environments

Keep test keys (`sk_test_…`) and live keys (`sk_live_…`) in separate environment files, never in the repository. Staging uses test keys only. Rotate any key that was pasted into chat, tickets or screenshots during development. For jobs that only read data, a restricted key limits the damage of a leak.

Test objects do not exist in live mode. Products, prices and coupons must be recreated there, so load price IDs from configuration instead of hard-coding them.

## Webhooks: verified, idempotent, order-independent

Most Stripe integration bugs live here. Four rules:

1. **Verify the signature on the raw body.** If a JSON parser touches it first, verification fails. The official libraries allow a 5-minute timestamp tolerance, so keep server clocks on NTP. Never set the tolerance to 0: that disables the freshness check.
2. **Store the event ID and skip duplicates** with an atomic insert on a unique column. The race in the SELECT-then-INSERT version is covered in [Stripe webhook idempotency](/en/blog/stripe-webhook-idempotency-race-condition). Stripe notes that two separate events can describe the same change, so also deduplicate business effects on `data.object.id` plus `event.type`.
3. **Do not trust order.** Fetch the current object or compare states rather than assuming `created` arrives before `updated`.
4. **Answer 2xx fast, work later.** In live mode Stripe retries failed deliveries with exponential backoff for up to three days. A handler that sends emails inline will time out, be retried and send them again.

Outgoing calls need the same care: create payments with an idempotency key derived from the inputs, not from session state ([why it breaks after login](/en/blog/stripe-idempotency-key-breaks-after-login)).

![Isometric illustration of a verified, idempotent webhook queue in a Stripe integration](/images/blog/stripe-integration-checklist/mid.webp)

## Refunds and disputes

Support staff will refund from the Dashboard, not only from your admin panel. The source of truth is therefore the webhook, not your button: update access, credits and invoices from refund events.

A dispute is different: the funds are withdrawn and you have a deadline to submit evidence. Route `charge.dispute.created` to a person with the order details. Keep delivery logs and terms acceptance records as evidence.

## Tax, receipts and failed payments

Decide before launch who calculates tax: Stripe Tax or your own rules. Then check one live transaction end to end: amount, tax line, receipt email and the invoice your accountant receives.

For subscriptions, a failed renewal is the most common silent loss. Listen for `invoice.payment_failed` and `payment_intent.payment_failed`, decide what the customer sees (grace period, banner, email) and send someone a daily count.

## What to do tomorrow

1. Search your repository, CI variables and logs for `sk_live_`; rotate anything you find.
2. Send your endpoint a webhook with a wrong signature and confirm a 400.
3. Resend one event from the Dashboard and confirm nothing happens twice.
4. Refund a test payment from the Dashboard and check your database.
5. Alert on `charge.dispute.created` and `invoice.payment_failed`.

Our [payment integrations](/en/pricing/payment-integrations) service sets up Stripe on your own account, with webhooks and test and live configuration, from €700 excl. VAT.

## FAQ

### Can I use one webhook endpoint for test and live mode?

The URL can be the same, but Stripe treats them as separate endpoints with separate signing secrets. Your server must use the right secret per environment.

### How long does Stripe retry a failed webhook?

In live mode, up to three days with exponential backoff. Resending an event manually does not stop the automatic retries.

### Do I need Stripe Tax for a small SaaS?

Not necessarily. Every invoice needs correct tax; Stripe Tax is one way, your own reviewed rules are another.
