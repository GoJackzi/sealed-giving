# Sealed Giving — confidential zakat / tithe proof

Prove you paid your zakat or tithe, without revealing your wealth or income.
Built with the [Zama Protocol](https://docs.zama.org/protocol) (FHE) for the Zama track of
the BNB Privacy Hackathon — BNB Smart Chain **testnet** (chainId 97).

## How it works

1. **Declare** — submit wealth (zakat) or income (tithe) encrypted. The contract computes
   the amount due on ciphertext: zakat = 2.5% at/above the public nisab threshold (else 0),
   tithe = 10%. Only you can decrypt your own base and due.
2. **Pay (v3, real token)** — get free test cUSDCMock in the app (mint mock USDC →
   shield/wrap → allowance revoked), approve SealedGiving as ERC-7984 operator for
   15 minutes, then pay: the contract moves cUSDCMock giver → treasury via
   `confidentialTransferFrom` and counts only the amount **actually transferred**
   (insufficient balance transfers 0 — no fake fulfilment). Operator approval is
   revoked right after payment. Top-ups accumulate; `paid ≥ due` is checked
   entirely on ciphertext. Amounts are token base units (6 decimals) on-chain,
   whole units in the UI.
3. **Receipt** — public: owner, mode, period, timestamps, and a `fulfilled` boolean anyone
   may decrypt. Amounts are never publicly decryptable.
4. **Share view (v2)** — the owner may `grantView(receiptId, viewer)` to let a specific
   address (e.g. a zakat authority or auditor) decrypt base/due/paid with their own
   wallet permit. **Permanent:** FHE ACL in `@fhevm/solidity` 0.14.9 has no revoke, so
   the grant cannot be undone and covers future top-ups — the UI warns before granting.
   Anyone not owner/granted is refused. "Decrypt my amounts" in the app works for
   owner and granted viewers in any session.

v3 payment token: cUSDCMock (ERC-7984 wrapper, BSC testnet
`0xbD875FBC6048461f703691793049Da082CeF9e78`, verified on-chain 2026-12-23:
"Confidential USDC (Mock)", 6 decimals, supportsInterface ERC-7984, underlying
USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` with public mint,
wrap rate 1). It is a **testnet mock** — no real money moves. Treasury
(demo recipient, fixed at deploy): `0xb95eF3b36B5BA6b29E5a505460f381789f99Cc22`.

## Live on BSC testnet

- App: https://gojackzi.github.io/sealed-giving/ (GitHub Pages only; former Netlify site classy-shortbread-04738f abandoned 2026-12-20 — hitting account limits, do not use)
- Code: https://github.com/GoJackzi/sealed-giving
- Contract v3: [`0x75a486184cb4b81adc7f7afc8512bb84d75c1605`](https://testnet.bscscan.com/address/0x75a486184cb4b81adc7f7afc8512bb84d75c1605) (nisab 5,000 cUSDCMock, grantView + confidential token payment; v2 `0x92a78e…e3c` superseded)
- Deploy tx (v3): [`0xd959a44a…9260`](https://testnet.bscscan.com/tx/0xd959a44a97a9b0bf8778d45e7abc4d9ff7cc5e73b22a5f112a2b7b585a7c9260)
- Proof receipt #1 (v3): shield 2,000 cUSDCMock → declare 40,000 → pay 999
  (fulfilled **false**, treasury balance decrypts to 999) → top up 1 (fulfilled
  **true**, treasury 1,000) → unfunded pay 5,000 transfers 0. Approvals revoked
  after. Full txs in `DEPLOYMENT.md`.

**Honesty boundary:** FHE proves the maths on submitted numbers, not that declared
wealth/income is complete. Nisab/haul rules are simplified for the demo — not a fatwa,
not financial advice.

## Run locally

```sh
npm install
npm test          # 16 FHE tests on the local Hardhat network (mock/cleartext FHE)
npm run build     # compile contracts
node scripts/build-frontend.mjs           # bundle live frontend (esbuild, code-split)
python3 -m http.server -d frontend 8080   # serve the live frontend locally
node scripts/e2e-v3-testnet.mjs           # live BSC testnet v3 end-to-end proof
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

- `contracts/SealedGiving.sol` — the contract (+ `interfaces/IERC7984Minimal.sol`, test-only `mocks/MockConfidentialToken.sol`)
- `test/SealedGiving.ts` — FHE tests (nisab edges, exact/under/over pay, ACL refusal)
- `frontend/` — live static app (`src/main.js` + lazy `src/fhe.js`, bundled to `app.js` + chunks)
- `ignition/modules/SealedGiving.ts` — BSC testnet deploy module
- `RESEARCH.md` — verified versions/addresses and sources
- `video/` — video script assets and draft render

## License

MIT — see `LICENSE`.
