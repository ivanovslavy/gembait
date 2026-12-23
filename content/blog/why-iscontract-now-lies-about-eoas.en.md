How do you check if an address is a contract in Solidity? For years the answer was `account.code.length > 0`, and its opposite was used as "this is a person". Since the Pectra upgrade activated [EIP-7702](https://eips.ethereum.org/EIPS/eip-7702) on Ethereum mainnet in May 2025, that answer is wrong in both directions: an ordinary wallet can carry code, and a transaction can run custom logic while `msg.sender == tx.origin`. This article explains what changed, which checks break, and the three-way test that replaces them.

## What EIP-7702 changed

EIP-7702 lets an externally owned account (EOA) sign an authorization that points it at a delegate contract. After that, the account's code is a 23-byte **delegation indicator**:

```
0xef0100 || <20-byte delegate address>
```

Calls to the EOA run the delegate's code in the EOA's own context. Seen from another contract:

| Opcode on a delegated EOA | Returns |
|---|---|
| `EXTCODESIZE` | 23, the size of the indicator |
| `EXTCODEHASH` | hash of the indicator, not of the delegate code |
| `EXTCODECOPY` | the indicator bytes |

The private key still controls the account. A delegated wallet is still a person, but it now looks like a small contract.

## Four checks that now give the wrong answer

**1. "No contracts" via code length.** `require(msg.sender.code.length == 0)` now rejects every user who upgraded to a 7702 smart account. If the rule was meant to stop bots, it now also blocks real users of modern wallets.

**2. "No contracts" via `tx.origin`.** `require(msg.sender == tx.origin)` was a popular anti-bot gate. A delegated EOA can send a transaction to itself and its delegate code can then call your contract several times in one transaction, each time with `msg.sender == tx.origin`. The check passes while custom logic runs. It was never a security primitive; now it is not even a heuristic.

**3. Branching on "is a contract".** Code that treats addresses with code as contracts, for different fees, refunds or callbacks, now puts delegated EOAs in the contract branch.

**4. Receiver hooks.** ERC-721 and ERC-1155 safe transfers call `onERC721Received` / `onERC1155Received` when the recipient has code. A delegated EOA has code, so the hook is called; if the delegate does not implement it, the transfer reverts. That one is mostly a problem for wallet developers, but users report it to the dapp.

![Abstract isometric illustration of a 23-byte delegation stub branching to a delegate contract, the reason a code length check no longer tells if an address is a contract in Solidity](/images/blog/why-iscontract-now-lies-about-eoas/mid.webp)

## The replacement: three states, not two

The question "does it have code?" now has three meaningful answers:

```solidity
bytes3 constant DELEGATION_PREFIX = 0xef0100;

enum Kind { PlainEOA, DelegatedEOA, Contract }

function kindOf(address a) internal view returns (Kind) {
    bytes memory code = a.code;
    if (code.length == 0) return Kind.PlainEOA;
    if (code.length == 23 && bytes3(code) == DELEGATION_PREFIX) {
        return Kind.DelegatedEOA;
    }
    return Kind.Contract;
}
```

Decide for each call site which state you mean:

- **Fee tiers, "individual" pricing:** treat PlainEOA and DelegatedEOA the same; both have a key holder behind them.
- **Policy on delegates:** extract the delegate (`address(bytes20(...))` after the prefix) and compare it with an allowlist of reviewed wallet implementations. OpenZeppelin ships a helper for this, `EIP7702Utils.fetchDelegate`.
- **"Only people, no automation":** there is no reliable on-chain answer, and there never was. A contract under construction also has zero code. Use signatures, rate limits or allowlists.

The same logic applies off-chain. `eth_getCode` returns `0x` for a plain EOA, `0xef0100…` for a delegated one and other bytecode for a contract, so indexers and frontends can classify addresses in the same three ways.

## Our reading: identity checks are design decisions

Most of these guards were shortcuts for a question the code really wanted to ask: "can I trust this caller to behave like a person?" Code length was a convenient proxy because, before 2025, only contracts had code. EIP-7702 did not create the weakness; it removed the coincidence that hid it.

When we review contracts, we treat every `code.length`, `extcodesize`, `isContract` and `tx.origin` as a question to the team: what did you mean here, and does it still hold? Usually the answer is one of the three states above, and the fix is a few lines.

## What to do tomorrow

1. Grep the codebase for `code.length`, `extcodesize`, `isContract`, `tx.origin` and `extcodehash`.
2. For each hit, write down which of the three states the logic needs.
3. Replace anti-bot gates with signatures, allowlists or per-address limits.
4. Run tests on a local chain with the Prague hardfork or later, so delegated EOAs exist in the test environment.
5. Check that `EXTCODEHASH` allowlists do not accept a delegated account by accident.

Caller checks like these are a standard item in our [smart contract audit](/en/pricing/smart-contract-audit). For another case where a familiar assumption quietly changed, read about the [Solidity transient storage delete bug](/en/blog/solidity-transient-storage-delete-bug).

## FAQ

### Is a delegated EOA still controlled by its private key?

Yes. The key can still sign transactions and can change or clear the delegation with a new authorization.

### Does OpenZeppelin still have Address.isContract?

No. It was removed in OpenZeppelin Contracts 5.0, partly because the check was so often misused.

### How do I see if a wallet is delegated?

Call `eth_getCode` for the address. A result starting with `0xef0100` means it is delegated, and the next 20 bytes are the delegate address.
