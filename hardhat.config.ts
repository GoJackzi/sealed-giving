import fhevmPlugin from "@fhevm/hardhat-plugin-v3";
import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { defineConfig } from "hardhat/config";

// Zama Season 6 — BSC TESTNET ONLY (chainId 97). No mainnet network is
// configured on purpose. Deploying needs a testnet-only wallet funded with
// faucet test BNB; never put a mainnet key/seed in this project.
export default defineConfig({
  plugins: [hardhatToolboxViemPlugin, fhevmPlugin],
  solidity: {
    version: "0.8.27",
  },
  networks: {
    localhost: {
      type: "http",
      chainType: "l1",
      chainId: 31337,
      url: "http://127.0.0.1:8545",
    },
    bscTestnet: {
      type: "http",
      chainType: "l1",
      chainId: 97,
      // Public BSC testnet RPC (override with BSC_TESTNET_RPC_URL if throttled).
      url: process.env.BSC_TESTNET_RPC_URL ?? "https://data-seed-prebsc-1-s1.binance.org:8545",
      // TESTNET-ONLY private key via env, supplied at deploy time by Jack.
      // Empty by default: nothing can deploy until it is set.
      accounts: process.env.BSC_TESTNET_PRIVATE_KEY ? [process.env.BSC_TESTNET_PRIVATE_KEY] : [],
    },
  },
});
