import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

// BSC TESTNET deploy module (chainId 97). Nisab is a deploy-time parameter
// (whole units) so it can track the operator's chosen gold/silver threshold.
// Deploy (phase 2, needs faucet test BNB + testnet-only key in env):
//   BSC_TESTNET_PRIVATE_KEY=0x... npx hardhat ignition deploy \
//     ignition/modules/SealedGiving.ts --network bscTestnet
export default buildModule("SealedGivingModule", (m) => {
  const nisab = m.getParameter("nisab", 5000n);
  const sealedGiving = m.contract("SealedGiving", [nisab]);
  return { sealedGiving };
});
