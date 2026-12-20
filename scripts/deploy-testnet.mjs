// Deploy SealedGiving(nisab=5000) to BSC testnet (chain 97) from the
// testnet-only wallet in ../.env.testnet. Never prints the private key.
import { createPublicClient, createWalletClient, http, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync, writeFileSync, appendFileSync } from "fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.testnet", import.meta.url), "utf8")
    .split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2))
);
const account = privateKeyToAccount(env.BSC_TESTNET_PRIVATE_KEY);
const rpc = "https://bsc-testnet-dataseed.bnbchain.org";
const chain = { id: 97, name: "BNB Smart Chain Testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } };
const pub = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ account, chain, transport: http(rpc) });

const balance = await pub.getBalance({ address: account.address });
console.log("deployer", account.address, "balance", formatEther(balance), "tBNB");
if (balance === 0n) { console.log("UNFUNDED — faucet this address first"); process.exit(2); }

const artifact = JSON.parse(readFileSync(new URL("../artifacts/contracts/SealedGiving.sol/SealedGiving.json", import.meta.url), "utf8"));
const hash = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [5000n] });
console.log("tx", hash);
const receipt = await pub.waitForTransactionReceipt({ hash });
console.log("status", receipt.status, "contract", receipt.contractAddress, "gasUsed", receipt.gasUsed.toString());
if (receipt.status !== "success" || !receipt.contractAddress) process.exit(1);
const code = await pub.getCode({ address: receipt.contractAddress });
console.log("codeBytes", (code.length - 2) / 2);

const explorer = "https://testnet.bscscan.com";
appendFileSync(new URL("../DEPLOYMENT.md", import.meta.url), `
## v2 deployment (owner-granted view permit, grantView)

- Network: BNB Smart Chain Testnet (chainId 97)
- Contract: \`${receipt.contractAddress}\`
- Explorer: ${explorer}/address/${receipt.contractAddress}
- Deploy tx: \`${hash}\`
- Tx explorer: ${explorer}/tx/${hash}
- Deployer (testnet-only wallet, no real funds): \`${account.address}\`
- Constructor: \`SealedGiving(uint64 nisab_ = 5000)\`
- Gas used: ${receipt.gasUsed.toString()}
- Approvals granted: none (contract creation only, value 0)
- Date: ${new Date().toISOString()}
`);
let cfg = readFileSync(new URL("../frontend/config.js", import.meta.url), "utf8");
cfg = cfg.replace(/contractAddress: "[^"]*"/, `contractAddress: "${receipt.contractAddress}"`);
writeFileSync(new URL("../frontend/config.js", import.meta.url), cfg);
console.log("DEPLOYED", receipt.contractAddress);
