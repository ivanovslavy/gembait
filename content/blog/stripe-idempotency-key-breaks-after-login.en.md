A Stripe idempotency key is supposed to stop double charges. Built slightly wrong, it does something else: it blocks paying customers. The classic symptom is a checkout that works for guests and fails with a `400 idempotency_error` the moment someone logs in halfway through. Nothing is broken on Stripe's side. The key simply no longer describes the request it is attached to.

This article explains the rule Stripe enforces, why login triggers it, and how to build a key that is stable when it should be and changes when it must.

## What the key actually promises

When your server creates a PaymentIntent, the network can drop the reply after Stripe has already acted. Retrying blindly could charge twice. So you send an `Idempotency-Key` header. If Stripe sees the same key again, it does not run the request a second time; it replays the saved response. Stripe keeps keys for at least 24 hours.

The part that gets missed: Stripe also stores the parameters of the first request and compares every later request with the same key. If the parameters differ, it refuses. From the [idempotent requests reference](https://docs.stripe.com/api/idempotent_requests), the key is tied to the original parameters. The error reads:

```
Keys for idempotent requests can only be used with the same parameters
they were first used with.
```

So a key is not a label for "this order". It is a fingerprint of one exact request.

## Why login breaks a Stripe idempotency key

[Vendure issue #3903](https://github.com/vendurehq/vendure/issues/3903) shows the cleanest reproduction:

1. A guest starts checkout; the server creates a PaymentIntent.
2. The guest logs in. Same cart, same order.
3. The server creates the PaymentIntent again, now with a `customer` field.
4. Stripe answers `400 idempotency_error`.

The key was built from `orderCode + amount`. Logging in changed neither, so the key stayed the same while the request body gained `customer`. Same key, different parameters: Stripe did exactly what it documents. The same error appears in many other projects and stacks, always with the same cause.

![Abstract isometric illustration of two near-identical request envelopes carrying the same tag, one with an extra token, rejected at a validation gate as a Stripe idempotency_error](/images/blog/stripe-idempotency-key-breaks-after-login/mid.webp)

## The wrong fix and the right one

The tempting fix is a fresh random key on every click. The error disappears, and so does the protection. A double click or an automatic retry now carries two different keys, and Stripe creates two PaymentIntents. A visible `400` becomes a silent duplicate charge.

The right fix is to make the key honest: include every input that defines "the same payment", and nothing else.

```js
import { createHash } from 'node:crypto';

function paymentKey({ orderCode, amount, currency, customerId }) {
  const fingerprint = JSON.stringify({
    orderCode, amount, currency, customer: customerId ?? 'anon',
  });
  const hash = createHash('sha256').update(fingerprint).digest('hex').slice(0, 24);
  return `pi_v2_${orderCode}_${hash}`; // bump v2 when the fingerprint changes
}
```

Now the guest attempt and the logged-in attempt get different keys, because they are different requests. Two clicks from the same customer on the same order still share one key and cannot double charge. A coupon or a new shipping option changes the amount, so it also gets a new key, which is what you want.

## Key design table

| Input | In the key? | Why |
|---|---|---|
| Order or cart ID | Yes | Defines which purchase this is |
| Amount and currency | Yes | Coupons and shipping change them |
| Customer ID (or `anon`) | Yes | Login adds it to the request |
| Metadata you send | Yes, or keep it constant | Stripe compares it too |
| Timestamp or random value | No | Destroys the retry protection |
| Version tag | Yes, as a prefix | Lets you change the fingerprint safely |

Note the direction: this key protects requests you send to Stripe. Events Stripe sends to you need their own guard, covered in [Stripe webhook idempotency](/en/blog/stripe-webhook-idempotency-race-condition). And retries inside the SDK have their own surprises; see [stripe-node timeout after a retry](/en/blog/stripe-node-hangs-after-retry-timeout).

## What to do tomorrow

- Find every place you set `idempotencyKey` and list the fields it is built from.
- Compare that list with every parameter you send in the same call. Anything that can change between attempts goes into the key or stays constant.
- Replace hand-glued strings with a hashed fingerprint and a version prefix.
- Test the path: guest checkout, log in, pay again. Expect success, one PaymentIntent per distinct request.
- Test a double click as a logged-in user. Expect one charge.

If you would rather have the whole checkout reviewed on your own Stripe and PayPal accounts, see our [payment integration service](/en/pricing/payment-integrations).

## FAQ

### What does the "same parameters" error mean?

Stripe has seen this key before with different parameters. It stored the first request's inputs and rejects any later request with the same key that does not match. The card is never touched; the request is blocked.

### Should I generate a random key for every request?

No. That removes the protection against double charges on retries and double clicks. Keep the key stable for one logical payment and change it only when the payment's inputs change.

### How long does Stripe remember a key?

At least 24 hours. After that the key can be pruned and reuse starts a fresh request, so this matters within one checkout session.
