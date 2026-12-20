# Sealed Giving — confidential zakat / tithe proof

Prove you paid your zakat or tithe, without revealing your wealth or income.
Built with the [Zama Protocol](https://docs.zama.org/protocol) (FHE) for the Zama track of
the BNB Privacy Hackathon — BNB Smart Chain **testnet** (chainId 97).

## How it works

1. **Declare** — submit wealth (zakat) or income (tithe) encrypted. The contract computes
   the amount due on ciphertext: zakat = 2.5% at/above the public nisab threshold (else 0),
   tithe = 10%. Only you can decrypt your own base and due.
2. **Pay** — submit an encrypted payment (top-ups accumulate). The contract checks
   `paid ≥ due` entirely on ciphertext. Underpaying cannot produce a fulfilled receipt.
3. **Receipt** — public: owner, mode, period, timestamps, and a `fulfilled` boolean anyone
   may decrypt. Amounts are never publicly decryptable.
4. **Share view (v2)** — the owner may `grantView(receiptId, viewer)` to let a specific
   address (e.g. a zakat authority or auditor) decrypt base/due/paid with their own
   wallet permit. **Permanent:** FHE ACL in `@fhevm/solidity` 0.14.9 has no revoke, so
   the grant cannot be undone and covers future top-ups — the UI warns before granting.
   Anyone not owner/granted is refused. "Decrypt my amounts" in the app works for
   owner and granted viewers in any session.

Payment records the encrypted amount on-chain; it does not yet move a token.
cUSDCMock (ERC-7984, BSC testnet `0xbD875FBC6048461f703691793049Da082CeF9e78`,
verified on-chain: "Confidential USDC (Mock)", 6 decimals) transfer is the next
step — it needs a contract change binding the recorded amount to a
confidentialTransferFrom, so we state the current model honestly instead of faking it.

## Live on BSC testnet

- App: https://gojackzi.github.io/sealed-giving/ (GitHub Pages only; former Netlify site classy-shortbread-04738f abandoned 2026-12-20 — hitting account limits, do not use)
- Code: https://github.com/GoJackzi/sealed-giving
- Contract: [`0x92a78e04b464d91fc43dd289aad355fb47d66e3c`](https://testnet.bscscan.com/address/0x92a78e04b464d91fc43dd289aad355fb47d66e3c) (nisab 5000, v2 with grantView)
- Deploy tx (v2, grantView): [`0x3a2999a4…d11b3`](https://testnet.bscscan.com/tx/0x3a2999a4d84bbeb60b3bd1dddcbf27dd760f2e79874ccd1d660a24d0d08d11b3)
- Proof receipt #1: declare 40,000 → pay 999 (fulfilled **false**) → top up 1
  (fulfilled **true**); owner-decrypted due/paid = 1000/1000. Txs in `DEPLOYMENT.md`.

**Honesty boundary:** FHE proves the maths on submitted numbers, not that declared
wealth/income is complete. Nisab/haul rules are simplified for the demo — not a fatwa,
not financial advice.

## Run locally

```sh
npm install
npm test          # 13 FHE tests on the local Hardhat network (mock/cleartext FHE)
npm run build     # compile contracts
node scripts/build-frontend.mjs           # bundle live frontend (esbuild, code-split)
python3 -m http.server -d frontend 8080   # serve the live frontend locally
node scripts/e2e-testnet.mjs              # live BSC testnet end-to-end proof
```

Stack (pinned, per official Zama docs 2026-12-17): Hardhat 3.25.0,
`@fhevm/solidity` 0.14.9, `@fhevm/hardhat-plugin-v3` 0.14.1, `@fhevm/sdk` 0.14.9,
Solidity 0.8.27. Contract inherits `ZamaMultiChainConfig` (BSC testnet chainId 97 +
local 31337).

## Deploy to BSC testnet (done 2026-12-17)

Deployed from a testnet-only wallet (Jack's wallets untouched; husky Agentic
Wallet is mainnet-only). `scripts/deploy-testnet.mjs` deploys
`SealedGiving(nisab=5000)`, writes `DEPLOYMENT.md` and fills
`frontend/config.js`. Frontend SDK note: chain 97 has no KMSGeneration
contract, so `@fhevm/sdk` needs a Sepolia `keyVerification` client (same
testnet relayer/gateway) — see `frontend/src/fhe.js`.
Never enter a seed phrase or private key anywhere; testnet gas is free tBNB.

## Layout

- `contracts/SealedGiving.sol` — the contract
- `test/SealedGiving.ts` — FHE tests (nisab edges, exact/under/over pay, ACL refusal)
- `frontend/` — live static app (`src/main.js` + lazy `src/fhe.js`, bundled to `app.js` + chunks)
- `ignition/modules/SealedGiving.ts` — BSC testnet deploy module
- `RESEARCH.md` — verified versions/addresses and sources
- `video/` — video script assets and draft render

## License

MIT — see `LICENSE`.
