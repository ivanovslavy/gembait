A stripe-node timeout is meant to stop a request that runs too long. Between versions 22.6.0 and 23.0.0, with the fetch HTTP client, it did something else: after a retried request succeeded, the timer of the failed attempt stayed armed, and short-lived Node processes waited the full 80 seconds before exiting. The work was done; the process just would not die.

The fix is an upgrade. The lesson is broader, and worth five minutes if you run Stripe calls in scripts, cron jobs, tests or serverless functions.

## The symptom and who is affected

The report is [stripe-node issue #2897](https://github.com/stripe/stripe-node/issues/2897) from 15 October 2026: a script fetches a customer, prints it and then hangs for 80 seconds, but only on runs where the first attempt got a 5xx and the SDK retried. A second, independent report, [#2908](https://github.com/stripe/stripe-node/issues/2908), saw the same 80-second tail after a test run.

The background you need:

- stripe-node retries failed requests automatically; `maxNetworkRetries` defaults to 1.
- Every request has a `timeout`, 80 000 ms by default, enforced by a timer.
- Both reports use `Stripe.createFetchHttpClient()`. The default `NodeHttpClient` ties its timeout to the socket and is not affected.

You are exposed on Deno, Bun or Cloudflare Workers, where the fetch client is the normal choice, or in Node if you opted into it.

## Why the stripe-node timeout stayed armed

The regression came from a good fix. Before 22.6.0 the timer was cleared when response headers arrived, so a connection that stalled while sending the body could hang forever ([#2814](https://github.com/stripe/stripe-node/issues/2814)). [PR #2815](https://github.com/stripe/stripe-node/pull/2815) kept the timer armed until the body was read and released it in the code that reads the body.

The retry path never reads the body of the failed response. It throws the response away and sends a new request. Nobody released the old timer, so Node's event loop saw a live timeout and kept the process alive until it fired.

![Abstract isometric illustration of a discarded envelope still tied to a ticking timer by a glowing thread, showing a stripe-node retry leaving its timer behind](/images/blog/stripe-node-hangs-after-retry-timeout/mid.webp)

## The fix

[PR #2895](https://github.com/stripe/stripe-node/pull/2895) shipped in **stripe-node 23.0.1 on 22 October 2026**. Responses gained a `dispose()` method, and the retry path calls it before discarding a response:

```ts
if (RequestSender._shouldRetry(res, requestRetries, maxRetries)) {
  res.dispose?.();
  return retryRequest(makeRequest, apiVersion, headers, requestRetries + 1);
}
```

`dispose()` clears the timer, aborts the request controller and cancels the unread body so the socket returns to the pool. Upgrading is the whole fix:

```bash
npm install stripe@latest   # 23.0.1 or later
```

If you cannot upgrade today, lower `timeout` to a value that fits your workload; that caps how long a stray timer lives. Do not set `maxNetworkRetries: 0` to dodge it. That trades a slow exit for real failed payment calls.

## Version table

| stripe-node version | Fetch client | Default Node client |
|---|---|---|
| up to 22.5.0 | Exits fine, but the older body-stall hang (#2814) exists | Not affected |
| 22.6.0 to 23.0.0 | Retried request leaves its timer armed | Not affected |
| 23.0.1 and later | Fixed | Not affected |

## The lesson for any codebase

The bug is a classic ownership change. The fix in 22.6.0 moved "who clears the timer" from the fetch call to "whoever reads the body". That was correct. But every code path that drops a response without reading it now had a new duty, and the retry path was one of them.

When you change cleanup from automatic to "someone must call X", search for every place that discards the resource: retry loops, early returns, error branches. Those are where timers, sockets and file handles leak. A cheap guard in tests: fail the run if active handles remain after the suite, which is exactly how Deno's test sanitizer caught this one.

Retries interact with idempotency too. A retried create call must carry the same key, as explained in [Stripe idempotency key after login](/en/blog/stripe-idempotency-key-breaks-after-login), and incoming events need their own guard: [Stripe webhook idempotency](/en/blog/stripe-webhook-idempotency-race-condition).

## What to do tomorrow

- Run `npm ls stripe` in every service and script that talks to Stripe.
- If you use the fetch client and the version is between 22.6.0 and 23.0.0, upgrade to 23.0.1 or later.
- Set an explicit `timeout` that matches your workload instead of relying on 80 seconds.
- In CI, fail when a test leaves open handles or timers.
- Keep `maxNetworkRetries` at 1 or higher for payment calls.

Building or reviewing a Stripe integration on your own accounts is part of our [payment integration service](/en/pricing/payment-integrations).

## FAQ

### Does this affect the default Node HTTP client?

No. The default client applies the timeout to the socket and it goes away with the request. The bug needs `createFetchHttpClient()`.

### Which versions are affected?

22.6.0 through 23.0.0 with the fetch client. The fix is in 23.0.1, released 22 October 2026, and in later versions.

### My Deno tests report a leaked timer after a Stripe call. Same bug?

Very likely, if the call was retried. Upgrade to 23.0.1 or later. If a mock fetch is involved, make sure it returns a real `Response` with a body, because the fix cancels that body.
