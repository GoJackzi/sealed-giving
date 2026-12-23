// Sealed Giving — BSC TESTNET config (chainId 97). Testnet only, no real funds.
// Addresses verified 2026-12-17 from official Zama docs:
//   https://docs.zama.org/protocol/addresses/testnet/apps.md (BSC Testnet)
//   https://docs.zama.org/protocol/addresses/testnet/core.md (BSC Testnet)
window.SEALED_GIVING_CONFIG = {
  chainId: 97,
  chainIdHex: "0x61",
  chainName: "BNB Smart Chain Testnet",
  rpcUrl: "https://bsc-testnet-dataseed.bnbchain.org",
  explorer: "https://testnet.bscscan.com",
  relayerUrl: "https://relayer.testnet.zama.org",
  // Filled in after the BSC testnet deploy (phase 2). Empty = demo mode.
  contractAddress: "0x75a486184cb4b81adc7f7afc8512bb84d75c1605",
  nisab: 5000,
  // v3: payments move cUSDCMock (ERC-7984, 6 dec) giver -> treasury.
  treasuryAddress: "0xb95eF3b36B5BA6b29E5a505460f381789f99Cc22",
  tokenDecimals: 6,
  // Reown/WalletConnect public client ID (safe in frontend).
  walletConnectProjectId: "7af0d3d20c31ad8254b1436641a1b106",
  zama: {
    wrappersRegistry: "0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43",
    cUSDCMock: "0xbD875FBC6048461f703691793049Da082CeF9e78",
    usdcMockUnderlying: "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC",
    acl: "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36",
    fhevmExecutor: "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08",
    inputVerifier: "0xDd378841F0125656b97818d9d371e1027Df4c424",
    kmsVerifier: "0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB",
    protocolConfig: "0xC320dd3d4e15D8E4c20dff42fE09Aa936A88b3ED",
  },
};
