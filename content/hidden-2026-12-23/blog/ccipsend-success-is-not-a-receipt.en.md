A Chainlink CCIP receiver is the contract on the destination chain that gets the tokens and the message. Most cross-chain accounting bugs come from treating the source side as the truth: `ccipSend` returned a message ID, the explorer is green, so the books are updated. A successful send proves that the message left. It does not prove how much arrived, that your receiver ran, or that it ran only once. This article maps those gaps to the CCIP documentation and gives the receiver rules we apply in reviews.

## What a successful ccipSend actually guarantees

On the source chain, `ccipSend` charges the fee, locks or burns the tokens and emits the message. Everything else happens later and elsewhere:

| Step | Where | Can differ from what you sent |
|---|---|---|
| Pool fee in basis points | source, before lock/burn | amount is reduced |
| Decimal conversion | destination pool | amount is rounded to destination precision |
| `ccipReceive` execution | destination | may revert → message is `FAILURE` |
| Receiver without code or interface | destination | tokens arrive, `ccipReceive` is never called |

All four are documented. [CCIP fees](https://docs.chain.link/ccip/concepts/fees-and-billing) note that a token pool fee can be a percentage deducted from the transferred amount. [Token pools](https://docs.chain.link/ccip/v1/evm/concepts/cross-chain-token/token-pools) round to the destination chain's decimals. A reverting receiver leaves the message in a failed state that can be [executed manually](https://docs.chain.link/ccip/concepts/manual-execution). And if the receiving address has no code or does not report the receiver interface, only the tokens are transferred.

## Rule 1: account from what arrived

A CCIP receiver gets `Client.Any2EVMMessage`, whose `destTokenAmounts` field holds the token amounts in destination chain representation. That is the number to account from, not the amount stored on the source chain:

```solidity
function _ccipReceive(Client.Any2EVMMessage memory m) internal override {
    if (!allowedSource[m.sourceChainSelector][abi.decode(m.sender, (address))])
        revert UnknownSender();
    if (m.destTokenAmounts.length != 1 || m.destTokenAmounts[0].token != asset)
        revert UnexpectedTokens();
    uint256 received = m.destTokenAmounts[0].amount;
    _credit(abi.decode(m.data, (address)), received);
}
```

If the source chain needs to show shares immediately, mark them as provisional and settle them when a confirmation with the received amount comes back. Nothing is final until it is counted on the chain where the money is.

![Abstract isometric illustration of a parcel splitting into a smaller parcel between two platforms, the gap a Chainlink CCIP receiver must reconcile](/images/blog/ccipsend-success-is-not-a-receipt/mid.webp)

## Rule 2: bind every instruction to its receiver

Cross-chain systems often pass signed instructions: reports, withdrawal approvals, rebalancing orders. A signature over the content alone can be replayed on another chain or another instance of the same contract. Put the destination inside the signed data:

```solidity
bytes32 digest = keccak256(abi.encode(
    REPORT_TYPEHASH, block.chainid, address(this), reportHash, nonce
));
```

Then consume the nonce. This is the idea behind EIP-712 domain separation, applied to your own protocol messages. CCIP authenticates the transport; it does not know what your payload means.

## Rule 3: retry only what can change

A failed message can be retried manually, often with more gas. That helps when the cause was temporary. It does not help when the cause is structural, for example an amount so small that the destination vault rounds it to zero shares. Every retry hits the same wall and, if your logic processes messages in order, blocks everything behind it.

Before storing a retry, ask what would make the same call succeed later. If the answer is "nothing", record the amount separately, emit an event and move on. `previewDeposit` on an ERC-4626 vault answers the zero-shares question without moving funds.

Chainlink's own [Cross-chain Vault Adapters](https://docs.chain.link/solutions/cross-chain-vault-adapter) show the same distinction: failures there are held rather than reverted, the CCIP Explorer still shows success, so the docs tell you to track the `MessageFailed` event instead. "Delivered" and "deposited" are two different states.

## Our reading: test with a hostile bridge

These bugs survive testing because the test bridge is too kind. A mock router that always delivers exactly what was sent, once and in order, can only test the happy path. Give it knobs: skim a fee, round to fewer decimals, deliver twice, deliver late, revert in the receiver. Then check one invariant after every step:

```text
shares or credits issued  <=  assets actually received on the destination
```

Add fork tests against the real token pools you use, and a test that replays one signed instruction against every other receiver and chain in your setup, expecting a revert each time.

## What to do tomorrow

1. Find every place that updates balances on `ccipSend` success and move it to the receiver.
2. Read `destTokenAmounts` in every receiver; never reuse the source amount.
3. Add `chainid` and `address(this)` to every signed cross-chain instruction.
4. Classify failures as temporary or structural before you allow retries.
5. Monitor failed messages and your own failure events, not only explorer status.

Cross-chain receivers are a priority item in our [smart contract audit](/en/pricing/smart-contract-audit). For a related change in what an address can do, read [how to check if an address is a contract after EIP-7702](/en/blog/why-iscontract-now-lies-about-eoas).

## FAQ

### If ccipReceive reverts, are the tokens lost?

No. The message is recorded as failed and can be executed manually, usually after fixing the cause or with a higher gas limit.

### Why did my receiver get tokens but no message?

If the address has no code, or `supportsInterface` returns false or reverts, CCIP transfers only the tokens and never calls `ccipReceive`.

### Is the message ID proof of delivery?

No. It is a tracking number. Delivery depends on source finality, the destination execution and your receiver not reverting.
