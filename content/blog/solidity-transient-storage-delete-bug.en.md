Solidity transient storage arrived in 0.8.28 as a clean language feature: declare a state variable `transient` and the compiler uses the EIP-1153 opcodes `TSTORE` and `TLOAD`, which reset at the end of every transaction. In February 2026 the Solidity team published bug SOL-2026-1: with `--via-ir`, a `delete` on a transient variable could be compiled into a clear of persistent storage, or the other way round. The fix is solc 0.8.34. Here is how the bug worked, how to check your contracts and what it says about new compiler features.

## How Solidity transient storage is compiled

Transient storage is a separate key-value space, much cheaper than `SSTORE` and ideal for reentrancy locks and per-transaction flags:

```solidity
address transient _caller;

modifier nonReentrant() {
    require(_caller == address(0), "reentrant");
    _caller = msg.sender;
    _;
    delete _caller;   // clears transient slot 0
}
```

Persistent and transient state use separate layouts, so the transient `_caller` and a persistent variable can both live at slot 0 without touching each other. The compiler has to pick the right opcode every time.

## The bug: one helper for two kinds of storage

The IR code generator creates small reusable Yul helpers, one per operation and type, and caches them by name. According to the [Solidity team's advisory](https://www.soliditylang.org/blog/2026/02/18/transient-storage-clearing-helper-collision-bug/), the name of the "set to zero" helper did not include the storage location. A persistent clear and a transient clear of the same value type therefore shared one helper, and whichever was generated first decided whether it used `sstore` or `tstore`.

The result can be the worst kind of bug: the source says "clear the transient lock", the bytecode clears persistent slot 0, which in many contracts holds the owner or an initialization flag. Or the persistent clear writes to transient storage and simply does nothing lasting.

The team rates it **high** severity. A contract was exposed only when all of these were true:

| Condition | Notes |
|---|---|
| solc 0.8.28 to 0.8.33, `viaIR: true` | the legacy pipeline is not affected; 0.8.34 is the fix |
| `delete` on a transient state variable | |
| a clear of persistent storage of a matching value type in the same bytecode | also `pop()` or assigning a shorter array, because arrays are cleared slot by slot as `uint256` |

Which of the two locations actually got cleared depended on the order in which the code generator processed the code. The coordinated scan behind the advisory found only three deployed contracts matching the pattern, none of them public production apps.

![Abstract isometric illustration of a permanent and a temporary storage cabinet wired to one shared lever, the Solidity transient storage clearing bug in via-ir](/images/blog/solidity-transient-storage-delete-bug/mid.webp)

## Our reading: the audit sits on top of the compiler

SOL-2026-1 is instructive because of where it hides. Unit tests often run on the legacy pipeline while the release build uses `via-ir`. Formal tools reason about the Solidity source and trust the compiler. Verified source on an explorer looks correct, because the source is correct. Only the generated Yul or the bytecode shows the problem.

- **A new language feature is new compiler code.** The `transient` keyword was young; the code that joined it to old storage-clearing helpers was younger. Early adopters carry that risk.
- **Clearing a transient variable is often unnecessary.** Transient storage is reset after the transaction anyway. It still matters when one transaction uses the lock twice, so know why the line is there.
- **Test the pipeline you ship.** If production uses `viaIR`, CI must too, with the same compiler version and optimizer settings.

## How to check a contract

1. Look up the exact compiler version and settings in your build artifacts or the explorer's verified metadata.
2. If the version is 0.8.28–0.8.33 and `viaIR` is on, search the source for `transient` state variables that are deleted or reset.
3. Generate the IR and look for one shared helper:

```bash
solc --via-ir --ir MyContract.sol | grep -n "storage_set_to_zero"
```

A transient and a persistent clear calling the same helper is the signature of the bug. After 0.8.34 they use separate helpers.

4. Recompile with 0.8.34 or later and compare bytecode. If it changed, plan a redeploy: upgrading the compiler does not fix code already on chain.

For a proxy that is an implementation upgrade; for an immutable contract, a migration.

## What to do tomorrow

- Pin `solc` to an exact, current version (0.8.39 at the time of writing; the fix itself is in 0.8.34) in every project that uses `transient`.
- Make CI compile with the production pipeline settings.
- Add the Solidity [known bugs list](https://docs.soliditylang.org/en/latest/bugs.html) to your release checklist.
- When a contract adopts a fresh language feature, ask the reviewer to read the generated IR for that part.

Compiler-level issues like this are exactly what a [smart contract audit](/en/pricing/smart-contract-audit) should ask about: version, pipeline and the features in use. A related case with the same pipeline is the [stack too deep via-ir bug](/en/blog/solidity-stack-too-deep-spill-bug).

## FAQ

### Is my contract affected if I never used via-ir?

No. The bug was in the IR code generator only. The legacy pipeline clears persistent and transient storage through different code.

### I upgraded to 0.8.34. Is my deployed contract fixed?

No. Deployed bytecode does not change. You must recompile and deploy a new implementation or migrate.

### Are transient mappings or arrays involved?

In the affected versions Solidity supported transient storage only for value types, so the exposure is limited to variables such as `address transient` or `uint256 transient`.
