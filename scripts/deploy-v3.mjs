// Deploy SealedGiving v3 (confidential token payment) to BSC testnet.
// Constructor: nisab 5000 whole units in token base units (6 dec),
// paymentToken = real Zama cUSDCMock wrapper, treasury = demo recipient
// wallet (key in ../.env.treasury, gitignored, never printed).
import { createPublicClient, createWalletClient, http, formatEther } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { readFileSync, writeFileSync, appendFileSync, existsSync } from "fs";

const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const env = Object.fromEntries(readFileSync(new URL("../.env.testnet", import.meta.url), "utf8").split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const account = privateKeyToAccount(env.BSC_TESTNET_PRIVATE_KEY);
const treasuryPath = new URL("../.env.treasury", import.meta.url);
if (!existsSync(treasuryPath)) writeFileSync(treasuryPath, "TREASURY_PRIVATE_KEY=" + generatePrivateKey() + "\n", { mode: 0o600 });
const treasury = privateKeyToAccount(readFileSync(treasuryPath, "utf8").match(/TREASURY_PRIVATE_KEY=(0x[0-9a-fA-F]+)/)[1]);
const rpc = "https://bsc-testnet-dataseed.bnbchain.org";
const chain = { id: 97, name: "BNB Smart Chain Testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } };
const pub = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ account, chain, transport: http(rpc) });
console.log("deployer", account.address, "balance", formatEther(await pub.getBalance({ address: account.address })), "tBNB");
console.log("treasury", treasury.address, "token", CUSDC);
const artifact = JSON.parse(readFileSync(new URL("../artifacts/contracts/SealedGiving.sol/SealedGiving.json", import.meta.url), "utf8"));
const hash = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [5000n * 1000000n, CUSDC, treasury.address] });
console.log("tx", hash);
const receipt = await pub.waitForTransactionReceipt({ hash });
console.log("status", receipt.status, "contract", receipt.contractAddress, "gasUsed", receipt.gasUsed.toString());
if (receipt.status !== "success" || !receipt.contractAddress) process.exit(1);
writeFileSync(new URL("../frontend/abi.json", import.meta.url), JSON.stringify(artifact.abi, null, 2));
let cfg = readFileSync(new URL("../frontend/config.js", import.meta.url), "utf8");
cfg = cfg.replace(/contractAddress: "[^"]*"/, `contractAddress: "${receipt.contractAddress}"`);
if (!cfg.includes("treasuryAddress")) cfg = cfg.replace(/nisab: 5000,/, `nisab: 5000,\n  // v3: payments move cUSDCMock (ERC-7984, 6 dec) giver -> treasury.\n  treasuryAddress: "${treasury.address}",\n  tokenDecimals: 6,`);
else cfg = cfg.replace(/treasuryAddress: "[^"]*"/, `treasuryAddress: "${treasury.address}"`);
writeFileSync(new URL("../frontend/config.js", import.meta.url), cfg);
appendFileSync(new URL("../DEPLOYMENT.md", import.meta.url), `
## v3 deployment (confidential token payment, cUSDCMock ERC-7984)

- Network: BNB Smart Chain Testnet (chainId 97)
- Contract: \`${receipt.contractAddress}\`
- Explorer: https://testnet.bscscan.com/address/${receipt.contractAddress}
- Deploy tx: \`${hash}\`
- Deployer (testnet-only wallet): \`${account.address}\`
- Constructor: \`SealedGiving(nisab = 5000_000000 base units, paymentToken = cUSDCMock ${CUSDC}, treasury = ${treasury.address})\`
- Gas used: ${receipt.gasUsed.toString()}
- Approvals granted: none (contract creation only, value 0)
- Date: ${new Date().toISOString()}
- v2 contract \`0x92a78e04b464d91fc43dd289aad355fb47d66e3c\` superseded (recorded-payment model).
`);
console.log("DEPLOYED_V3", receipt.contractAddress);
