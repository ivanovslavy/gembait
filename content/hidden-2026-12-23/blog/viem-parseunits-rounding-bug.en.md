viem parseUnits turns a decimal string such as `"1.45"` into token units as a `bigint`, and almost every amount field in a viem or wagmi app goes through it. In July 2026 a bug report showed that, for long fractional strings, it could round the wrong way: the rounding step went through a JavaScript `Number`. The fix shipped in viem 2.55.4. This article explains the mechanism, how to check your version and how to decide what an amount parser should do with extra decimals at all.

## How viem parseUnits rounds extra decimals

`parseUnits(value, decimals)` multiplies the string by 10^decimals without floating point. `parseUnits("1.5", 6)` gives `1500000n` for a 6-decimal token such as USDC; `parseEther` is the same function with 18 decimals.

When the string has more decimal places than the token, viem rounds instead of throwing. [Issue #4855](https://github.com/wevm/viem/issues/4855) showed how the old code did it: it took the last kept digit plus the whole discarded tail and called `Math.round(Number(...))` on it. A JavaScript `Number` is a 64-bit double that holds roughly 15–17 significant digits:

```js
Number('4.499999999999999999')  // 4.5
Math.round(4.5)                 // 5
```

The value is below one half, but the nearest double is exactly 4.5, so it rounds up:

```ts
parseUnits('1.4499999999999999999', 1)
// before the fix: 15n   correct: 14n
```

## The fix and how to verify your version

[PR #4859](https://github.com/wevm/viem/pull/4859), merged on 18 July 2026, delegates unit parsing to the `Value` module of Ox. It now looks only at the first discarded digit as a character and carries in string/bigint space: half-up rounding with no float anywhere. The first release that contains it is **2.55.4**.

| Check | Command | Good result |
|---|---|---|
| Installed version | `npm ls viem` | every copy ≥ 2.55.4 |
| Behaviour | `parseUnits('1.4499999999999999999', 1)` | `14n` |
| Transitive copies | `npm ls viem --all` | no old copy pinned by another package |

Check the whole tree: monorepos and SDKs often bring their own older copy.

![Abstract illustration of digits passing through a blurry round lens and through crisp square blocks, the float step behind the viem parseUnits rounding bug](/images/blog/viem-parseunits-rounding-bug/mid.webp)

## Who was really exposed

Human input almost never triggers it: nobody types nineteen decimals. The realistic path is machine-generated strings:

- results of `price × quantity` from a decimal library, serialized at full precision;
- amounts from exchange or pricing APIs with more digits than the token;
- values converted between tokens with different decimals.

Those strings go through the rounding branch on every call. Most of the time the result was still right, because the tail did not land next to a rounding boundary. That is exactly what made the bug hard to see: one wrong unit in thousands of records.

## Our reading: decide whether to round at all

The bug is fixed, but it raises a better question: should a money parser round silently?

[ethers v6](https://docs.ethers.org/v6/api/utils/#parseUnits) answers no. Its `parseUnits("1.2345678", 6)` throws a `NUMERIC_FAULT` ("too many decimals for format") instead of choosing for you. viem chose to be forgiving. Both are valid library designs, but your application should make the choice explicitly:

- **Payments and transfers:** truncate or reject at the input boundary, so the amount sent is never larger than the amount the user saw.
- **Display and estimates:** rounding is fine, but do it once, in one place.
- **Internal calculations:** keep `bigint` units end to end and convert to strings only for display, with `formatUnits`, which has no rounding step.

A strict helper for the payment case is short:

```ts
function toUnitsStrict(value: string, decimals: number): bigint {
  const [, frac = ''] = value.split('.')
  if (frac.replace(/0+$/, '').length > decimals) {
    throw new Error(`more than ${decimals} decimals: ${value}`)
  }
  return parseUnits(value, decimals)
}
```

The general rule is broader than viem: every place where a string becomes a `Number` can silently change a value. Exact maths fails loudly; float maths fails politely, and politely is worse.

## What to do tomorrow

1. Run `npm ls viem --all` and upgrade every copy to 2.55.4 or later.
2. Grep money paths for `Number(`, `parseFloat(` and unary `+` on strings.
3. Decide per flow: round, truncate or reject. Write it down.
4. Add hostile test values: nineteen-digit tails, `…4999999…`, exact `…5` boundaries, `decimals: 0`.
5. Keep amounts as `bigint` units between the API and the contract call.

Amount handling between frontend, backend and contract is a standard part of our [Web3 development work](/en/pricing/web3-development). Another viem setting with a hidden cost is [multicall batching, which hides revert reasons](/en/blog/viem-multicall-eats-revert-reasons).

## FAQ

### Were parseEther and parseGwei affected too?

Yes. Both call `parseUnits` with 18 and 9 decimals, so they shared the rounding path and share the fix.

### Does formatUnits have the same problem?

No. It goes from `bigint` to string by inserting the decimal point. There is nothing to round.

### Does ethers round extra decimals?

No. ethers v6 throws "too many decimals for format"; trailing zeros beyond the decimals are allowed.
