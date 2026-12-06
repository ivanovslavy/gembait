ERC-7201 namespaced storage is how modern upgradeable contracts keep their state from colliding: each module stores its data at a slot derived from a unique string. The weak point has always been that the slot was a 32-byte hex constant typed into the source by hand, and the compiler never checked it. Solidity 0.8.35 adds an `erc7201` builtin that computes the slot at compile time. This article shows the old risk, the new pattern and a migration you can verify.

## What ERC-7201 namespaced storage solves

With ordinary inheritance, Solidity places state variables one after another. Add a variable to a base contract in an upgrade and everything after it shifts. That is the classic proxy storage collision, and it has broken real upgrades.

[ERC-7201](https://eips.ethereum.org/EIPS/eip-7201) gives every module its own region instead. The base slot is computed from a namespace id:

```solidity
keccak256(abi.encode(uint256(keccak256(bytes(id))) - 1)) & ~bytes32(uint256(0xff))
```

The `- 1` makes the preimage unknown, and masking the last byte leaves room for 256 consecutive slots. OpenZeppelin Contracts 5 uses this pattern in every upgradeable contract.

## The risk: a hash nobody checks

Until now, the pattern in source code looked like this:

```solidity
/// @custom:storage-location erc7201:example.main
struct MainStorage { uint256 total; address admin; }

// keccak256(abi.encode(uint256(keccak256("example.main")) - 1)) & ~bytes32(uint256(0xff))
bytes32 private constant MAIN_LOCATION =
    0x183a6125c38840424c4a85fa12bab2ab606c4b6d0e7cc73c0c06ba5300eab500;
```

Three things must agree: the string in the annotation, the string you hashed and the constant. The compiler checks none of them. A copied constant from another project, a string renamed without recomputing, a typo in one hex digit: each compiles, deploys and points two modules at the same slots. Nothing reverts. You see it later as values that "change by themselves".

## The fix in Solidity 0.8.35: let the compiler compute it

The [0.8.35 release](https://www.soliditylang.org/blog/2026/04/29/solidity-0.8.35-release-announcement/) adds `erc7201(string) returns (uint)`, a builtin that the compiler evaluates at compile time. It is stable and needs no `--experimental` flag. For the namespaced-struct pattern, compute the slot into a local variable:

```solidity
pragma solidity ^0.8.35;

/// @custom:storage-location erc7201:example.main
struct MainStorage { uint256 total; address admin; }

function _main() private pure returns (MainStorage storage $) {
    uint256 slot = erc7201("example.main");
    assembly { $.slot := slot }
}
```

One detail we checked with solc 0.8.39: a `bytes32 constant X = bytes32(erc7201(...))` cannot be read from inline assembly (error 7615, only literal constants are allowed there), so the local variable is the form that compiles. The builtin also works as the base of a whole contract layout: `contract Vault layout at erc7201("example.main") { ... }`.

The slot is the same value a correct hand-written constant would hold. The difference is that it can no longer be wrong. Keep the `@custom:storage-location` annotation, because tools such as the OpenZeppelin upgrades plugin read it to validate layouts.

![Abstract isometric illustration of two storage lattices resolving to their own separate slots, the idea behind ERC-7201 namespaced storage](/images/blog/stop-hand-computing-erc-7201-storage-slots/mid.webp)

## Our reading: derived constants belong to the compiler

The general rule is older than ERC-7201. Any value derived from a source string should be derived by the compiler, not typed by a person:

| Value | Hand-typed (risky) | Derived (safe) |
|---|---|---|
| Function selector | `0xa9059cbb` | `IERC20.transfer.selector` |
| Role id | literal hash | `keccak256("MINTER_ROLE")` |
| EIP-712 typehash | literal hash | `keccak256("Permit(...)")` |
| ERC-7201 slot | literal hash | `erc7201("example.main")` (0.8.35+) |

One trap remains: the annotation and the builtin argument are still two strings. If the comment says `example.main` and the call says `example.mian`, tools and runtime disagree. In code review, compare them character by character, or keep the namespace in a single constant in your style guide.

Namespace strings are also part of the contract's permanent interface. Changing one in an upgrade moves all its data to an empty region. New state goes into a new namespace; existing namespaces are never renamed.

## How to migrate an existing codebase

1. Bump the compiler to 0.8.35 or later on a separate branch, build, and keep the artifacts.
2. Replace each hand-written location constant with `erc7201("<same id as in the annotation>")` in the getter.
3. Build again with the same compiler and compare. If every constant was right, the runtime bytecode differs only in the metadata hash.
4. If any constant changes, stop: either the old constant or the string was wrong. Read the slots of the live proxy (`cast storage <proxy> <slot>`) before deciding which one holds the data.
5. Keep the upgrade safety checks in CI (`validateUpgrade` or the Foundry upgrades plugin) so layout changes fail the build.

## What to do tomorrow

- Search your code for `erc7201:` and list each annotation with its constant.
- Recompute every constant once with `cast index-erc7201 <id>` or the builtin, and fix any mismatch.
- For new contracts, use a current compiler (0.8.39 at the time of writing) and never write the hex by hand.
- Add a review rule: annotation string equals builtin argument.

Storage layout and upgrade safety are a standard part of our [smart contract audit](/en/pricing/smart-contract-audit). Upgradeable code also tends to meet compiler limits; see [why via-ir was not a safe fix for stack too deep](/en/blog/solidity-stack-too-deep-spill-bug).

## FAQ

### Does upgrading to 0.8.35 change my existing contracts?

No. The builtin is opt-in. Hand-written constants keep compiling as before; the change only removes the chance of a wrong value.

### Can I change a namespace string in an upgrade?

No. A new string means a new base slot, so the new implementation reads empty storage. Add a new namespace for new state instead.

### Do I still need the @custom:storage-location annotation?

Yes. The builtin computes the slot; the annotation tells upgrade tools where the namespace lives.
