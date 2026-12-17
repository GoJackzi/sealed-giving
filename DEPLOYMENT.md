# Sealed Giving — BSC testnet deployment

- Network: BNB Smart Chain Testnet (chainId 97)
- Contract: `0x980371d60bf70df9091d4b9ca60403afa7eeacc3`
- Explorer: https://testnet.bscscan.com/address/0x980371d60bf70df9091d4b9ca60403afa7eeacc3
- Deploy tx: `0x67d0d51fd27bb6d55ee5bb83deeb41ea920e3021dee94140a546b8a5979a6cdc`
- Tx explorer: https://testnet.bscscan.com/tx/0x67d0d51fd27bb6d55ee5bb83deeb41ea920e3021dee94140a546b8a5979a6cdc
- Deployer (testnet-only wallet, no real funds): `0xE6b7a0d7fbF8b8A1e6dC25150eA4637a9DBdE2B1`
- Constructor: `SealedGiving(uint64 nisab_ = 5000)`
- Gas used: 2067347
- Approvals granted: none (contract creation only, value 0)
- Date: 2026-12-17T15:58:49.740Z

## Live end-to-end proof (2026-12-17, testnet deployer as user)

Script: `scripts/e2e-testnet.mjs` (@fhevm/sdk 0.14.9, relayer
https://relayer.testnet.zama.org, Sepolia key-verification client).

- Declare zakat base 40,000 (encrypted) → receipt #1, public fulfilled=false
  tx `0x407ee73e75100eab50b0fe429d8820d3f43cdd7012766dcfa14a5f1875f16248`
- Pay 999 (due 1,000; underpay by 1) → public fulfilled=false
  tx `0x9c437605c17b426334b987d8b5962748c8976e293df9508558492fe9df69bf58`
- Top up 1 → public fulfilled=true
  tx `0x50fc2cc53522825c0235f510556077b131409c41740faa3ded1d256fe5683d78`
- Owner user-decrypt (EIP-712 permit): due=1000, paid=1000 ✓
- Approvals granted during testing: none (no token approvals; permit is
  off-chain signature only). Nothing to revoke.
- cUSDCMock checked on-chain: "Confidential USDC (Mock)" cUSDCMock, 6
  decimals. Token transfer NOT integrated: it needs a contract change
  (operator approval + confidentialTransferFrom binding) plus shielding
  underlying USDCMock; recorded-payment model kept and stated in UI/docs.
