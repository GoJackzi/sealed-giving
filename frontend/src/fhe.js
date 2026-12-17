// Lazily-loaded Zama FHE client (keeps the initial page load small;
// the TFHE/TKMS WASM inside @fhevm/sdk is several MB).
import { createPublicClient, http } from "viem";
import { setFhevmRuntimeConfig, createFhevmClient, initFhevmRuntime } from "@fhevm/sdk/viem";
import { bscTestnet, sepolia } from "@fhevm/sdk/chains";

export async function createFhe(cfg, pub) {
  setFhevmRuntimeConfig({ singleThread: true });
  await initFhevmRuntime();
  // Chain 97 has no KMSGeneration contract; SDK key verification reads it
  // on Ethereum Sepolia (same testnet relayer/gateway in SDK definitions).
  const sepoliaPub = createPublicClient({
    chain: { id: 11155111, name: "Sepolia", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: ["https://ethereum-sepolia-rpc.publicnode.com"] } } },
    transport: http("https://ethereum-sepolia-rpc.publicnode.com"),
  });
  return createFhevmClient({
    publicClient: pub, chain: bscTestnet,
    options: { keyVerification: { chain: sepolia, client: sepoliaPub } },
  });
}
