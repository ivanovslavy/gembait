"Stack too deep" in Solidity is the error almost every contract developer meets, and the standard answer is printed inside the error itself: compile with `--via-ir`. In July 2026 the Solidity team disclosed that the mechanism behind that answer had been unsound since 0.7.2 for one narrow pattern, mutually recursive functions. This article explains what the escape hatch really does, who was exposed and what to change in your build.

## Why stack too deep happens in Solidity

The EVM keeps working values on a stack, and its `DUP` and `SWAP` instructions reach only the top 16 slots. When a function keeps more values alive at once than fit in that window, the compiler cannot generate code for it. Not a style warning: a hard limit of the machine.

The IR pipeline (`viaIR: true`) usually works around it with the **stack-to-memory mover**: variables that do not fit are moved to fixed memory addresses and read with `mload`/`mstore`.

That trick has one precondition: the function must not be recursive. A fixed slot is shared by every active copy of the function, so if it re-enters itself, directly or through other functions, the inner call overwrites the outer call's value. Before moving anything, the compiler therefore builds a call graph and excludes every function on a cycle.

## The bug: a cycle check that missed intersecting loops

According to the [official disclosure](https://www.soliditylang.org/blog/2026/07/09/unsound-spill-in-mutual-recursion-bug/) (bug `UnsoundSpillInMutualRecursion`, SOL-2026-2, severity medium), the cycle detection could miss a function when two cycles intersect:

```solidity
function a() internal { b(); c(); }
function b() internal { a(); }
function c() internal { b(); }
```

All three are recursive. A depth-first search that marks `b` as finished can later reach `c → b`, stop there and never close the loop back to `a`. Whether it happens depends on the order in which functions are visited, which is why such a bug is hard to reproduce.

If the misclassified function was also big enough to need spilling, its locals went to fixed memory, the recursion overwrote them and the contract computed a wrong value. No revert, no event, nothing for monitoring to catch. Version 0.8.36 replaced the search with Tarjan's strongly connected components algorithm.

![Abstract isometric illustration of a call graph in which one loop is never closed, the via-ir stack-to-memory mover bug behind the stack too deep fix](/images/blog/solidity-stack-too-deep-spill-bug/mid.webp)

## Were you exposed? A short checklist

| Question | If "no" |
|---|---|
| Compiled with `viaIR: true` on 0.7.2–0.8.35? | Not affected: the legacy pipeline never runs the mover. |
| Contains mutually recursive internal functions? | Not affected. |
| Do two of those cycles share a function? | Not affected. |
| Does a fixed compiler now reject a function that 0.8.35 accepted? | The old binary almost certainly did not spill there. |

The team scanned about 207,000 verified `via-ir` contracts on Sourcify, found 272 with a misclassified function and none where the unsound relocation actually happened. That covers public verified code, not your private repositories, so run the checklist anyway. From 0.8.21 the mover runs independently of the optimizer, so switching the optimizer off was never a protection.

A second, related mover bug (SOL-2026-4, spill slot collision across mutual recursion) was fixed only in 0.8.37, and later releases fixed further issues. At the time of writing the current version is 0.8.39, and that is the one we would pin.

## Our reading: the new error is good news

The useful part of this story is what happens after you upgrade. If the fixed compiler suddenly reports "Stack too deep" on code that compiled yesterday, it is not regressing. It is refusing a relocation it should never have made. Pinning back to 0.8.35 keeps the risk and only hides the message.

The honest fixes are the old ones:

- scope temporaries in `{ }` blocks so fewer values are alive at once;
- group related values in a memory `struct`;
- split a long function into internal helpers with clear inputs and outputs;
- replace recursion with a loop; on-chain recursion is rarely worth its gas and risk.

The broader lesson: for any flag that turns a hard failure into silent success, ask which invariant it depends on, and test the pipeline you deploy. A CI that compiles without `viaIR` while production compiles with it tests a different program.

## What to do tomorrow

1. Search for `viaIR` in `hardhat.config.*` and `via_ir` in `foundry.toml`, including release profiles.
2. If it is on, pin `solc` to the current release and recompile everything.
3. Treat any new "Stack too deep" as a finding: restructure, do not downgrade.
4. Make CI compile with the same `viaIR`, optimizer and EVM settings as production.
5. Check the [known bugs list](https://docs.soliditylang.org/en/latest/bugs.html) for every version you ship.

A second pair of eyes on a `via-ir` codebase is part of our [Web3 development work](/en/pricing/web3-development). Another bug that only appears with the IR pipeline is the [transient storage `delete` bug](/en/blog/solidity-transient-storage-delete-bug).

## FAQ

### Am I affected if I never enabled via-ir?

No. The bug lives in the IR pipeline's stack-to-memory mover. The legacy pipeline, the default in solc, Hardhat and Foundry, does not run it.

### Does turning off the optimizer help?

Not from 0.8.21 on. Before that, exposure required both `--via-ir` and the optimizer.

### Should I compile production contracts with --via-ssa-cfg?

Not yet. Since 0.8.36 this experimental SSA CFG code generator can spill to memory, which the team presents as the long-term end of stack too deep, but it is not the default backend.
