A viem revert reason is usually precise: the contract function, the custom error and its arguments. Turn on multicall batching in the client and the same failing call can come back as "Execution reverted for an unknown reason." The data is still there; viem just does not decode it on that path. This was reported as [viem issue #4006](https://github.com/wevm/viem/issues/4006) in October 2025 and closed as "not planned", so it is behaviour to design around, not a bug that will disappear. Here is why it happens and three ways to keep readable errors.

## Where multicall batching sits in viem

Two different settings are both called `batch`, and they are easy to confuse:

| Setting | Where | What it does |
|---|---|---|
| `batch.multicall` | `createPublicClient({ batch: { multicall: true } })` | folds `eth_call`s made within a short window into one Multicall3 `aggregate3` call |
| `batch` | `http(url, { batch: true })` | sends several JSON-RPC requests in one HTTP request |

Both are off by default. Only the first one changes how reverts look:

```ts
const client = createPublicClient({
  chain: base,
  transport: http(rpcUrl),
  batch: { multicall: true },
})
```

## Why the revert reason disappears

With multicall batching, your `readContract` is not sent as its own `eth_call`. It becomes one entry in `aggregate3`, which returns `(bool success, bytes returnData)[]`. When your inner call reverts, the outer call still succeeds, and the revert bytes come back inside `returnData`.

The bytes survive; the reporter of #4006 showed the same raw data in both modes. What differs is the formatting: the path that turns revert data into "reverted with the following reason" is built around a direct `eth_call`. On the multicall path you get the generic message, and Sentry fills with errors nobody can act on.

The typical debugging route is expensive: blame the RPC provider, switch providers, check the ABI, add the error fragments. None of it helps, because the cause is a client setting that was turned on for performance and forgotten.

![Abstract illustration of a data pipeline where one branch keeps the detailed error payload and the other reduces it to a generic symbol, the multicall path that hides the viem revert reason](/images/blog/viem-multicall-eats-revert-reasons/mid.webp)

## Three ways to keep readable errors

**1. Simulate before you write.** `simulateContract` is the documented preflight for transactions, and its examples show the standard way to read a decoded error:

```ts
try {
  await client.simulateContract({ address, abi, functionName: 'claim', account })
} catch (err) {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError)
    if (revert instanceof ContractFunctionRevertedError) {
      showError(revert.data?.errorName ?? revert.shortMessage)
    }
  }
}
```

**2. Two clients, one per job.** Keep batching where it pays off, on pages that fire dozens of reads at once, and use a client without it for flows where the user needs a clear error. Same RPC, two clients, and the intent is visible at the import.

**3. Decode the raw bytes yourself.** If you must stay on one batched client, find the revert data on the error chain and pass it to `decodeErrorResult({ abi, data })`. It needs the error fragments in your ABI; OpenZeppelin 5 custom errors such as `ERC721NonexistentToken` decode cleanly once they are there. The exact place of the data on the chain is an implementation detail, so cover this code with a test that fails when viem changes it.

The explicit `multicall({ contracts })` action is a different case: with `allowFailure: true` it returns each failure as `{ status: 'failure', error }`, decoded against your ABI. The trap is only the implicit batching.

## Our reading: optimizations must not cost observability

`batch.multicall` saves round trips, and on a gallery or dashboard with fifty reads that matters. On a flow that makes two reads, the batching window adds little and the error you lose is the one support needs.

Before turning on any optimization that sits between your code and the network, ask two questions: what does a failure look like with it on, and will we still be able to tell what failed? If the answer is "an unknown reason", the optimization belongs on read-heavy pages only.

## What to do tomorrow

1. Search your code for `multicall: true` and list where that client is used.
2. Make sure every write goes through `simulateContract` first.
3. Split the client if batched reads serve user-facing flows.
4. Add every custom error the contracts can throw to the frontend ABI.
5. Add an E2E test that triggers a known revert and asserts the decoded error name.

Clear error handling between contracts and frontends is part of our [Web3 development work](/en/pricing/web3-development). For another case where a library default changes values silently, see the [Prisma timestamptz timezone bug](/en/blog/prisma-timestamptz-timezone-offset-bug).

## FAQ

### Does this affect the explicit multicall() action?

No. That action returns per-call results and decodes failures against the ABI you pass. The problem is the implicit client-level batching.

### Can I skip batching for a single call?

viem's `call` action accepts a `batch` flag in its source code, but it is not in the documentation. A second client is the documented and clearer way.

### Will turning batching off slow my app down?

Only where many reads happen at once. For flows with one to three reads, measure first; the difference is usually small.
