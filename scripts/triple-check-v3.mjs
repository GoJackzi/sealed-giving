// Triple-check v3 live: bytecode match, receipt#1, fresh-wallet tithe e2e,
// stranger decrypt refusal, treasury ACL, revoke. Never prints keys.
import { createPublicClient, createWalletClient, http, formatEther, parseEventLogs, keccak256 } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { setFhevmRuntimeConfig, createFhevmClient, initFhevmRuntime } from "@fhevm/sdk/viem";
import { bscTestnet, sepolia } from "@fhevm/sdk/chains";

const U = 1000000n;
const CONTRACT = "0x75a486184cb4b81adc7f7afc8512bb84d75c1605";
const TREASURY = "0xb95eF3b36B5BA6b29E5a505460f381789f99Cc22";
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const UNDER = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const rpc = "https://bsc-testnet-dataseed.bnbchain.org";
const chain = { id: 97, name: "BNB Smart Chain Testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } };
const pub = createPublicClient({ chain, transport: http(rpc) });
const abi = JSON.parse(readFileSync(new URL("../frontend/abi.json", import.meta.url), "utf8"));
const erc20Abi = [
  { type: "function", name: "mint", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "approve", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" },
  { type: "function", name: "allowance", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
];
const tokenAbi = [
  { type: "function", name: "wrap", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bytes32" }], stateMutability: "nonpayable" },
  { type: "function", name: "setOperator", inputs: [{ type: "address" }, { type: "uint48" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "isOperator", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "bool" }], stateMutability: "view" },
  { type: "function", name: "confidentialBalanceOf", inputs: [{ type: "address" }], outputs: [{ type: "bytes32" }], stateMutability: "view" },
  { type: "function", name: "decimals", inputs: [], outputs: [{ type: "uint8" }], stateMutability: "view" },
  { type: "function", name: "symbol", inputs: [], outputs: [{ type: "string" }], stateMutability: "view" },
];
const out = { checks: {}, txs: {} };
const ok = (name, cond, extra = "") => { out.checks[name] = !!cond; console.log(cond ? "PASS" : "FAIL", name, extra); };

// --- bytecode match (mask immutables + metadata tail) ---
const artifact = JSON.parse(readFileSync(new URL("../artifacts/contracts/SealedGiving.sol/SealedGiving.json", import.meta.url), "utf8"));
const deployed = await pub.getCode({ address: CONTRACT });
let local = artifact.deployedBytecode;
console.log("deployed bytes", (deployed.length - 2) / 2, "artifact bytes", (local.length - 2) / 2);
for (const refs of Object.values(artifact.immutableReferences || {}))
  for (const r of refs) {
    const start = 2 + r.start * 2, len = r.length * 2;
    local = local.slice(0, start) + "0".repeat(len) + local.slice(start + len);
    var deployedMasked = (deployedMasked || deployed).slice(0, start) + "0".repeat(len) + (deployedMasked || deployed).slice(start + len);
  }
// strip CBOR metadata tail (last 53 bytes typical: compare prefix len-106 hex chars, but lengths must match)
ok("bytecode length matches artifact", deployed.length === local.length);
const strip = (h) => h.slice(0, h.length - 106);
ok("bytecode matches repo (immutables+metadata masked)", strip(deployedMasked || deployed) === strip(local));
console.log("deployed codehash", keccak256(deployed));

// --- config reads ---
const read = (address, abi_, fn, args = []) => pub.readContract({ address, abi: abi_, functionName: fn, args });
console.log("nisab", (await read(CONTRACT, abi, "nisab")).toString(),
  "token", await read(CONTRACT, abi, "paymentToken"),
  "treasury", await read(CONTRACT, abi, "treasury"),
  "totalReceipts", (await read(CONTRACT, abi, "totalReceipts")).toString(),
  "tokenSymbol", await read(CUSDC, tokenAbi, "symbol"), "dec", await read(CUSDC, tokenAbi, "decimals"));

// --- FHE client ---
setFhevmRuntimeConfig({ singleThread: true });
await initFhevmRuntime();
const sepoliaPub = createPublicClient({ chain: { id: 11155111, name: "Sepolia", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: ["https://ethereum-sepolia-rpc.publicnode.com"] } } }, transport: http("https://ethereum-sepolia-rpc.publicnode.com") });
const fhe = createFhevmClient({ publicClient: pub, chain: bscTestnet, options: { keyVerification: { chain: sepolia, client: sepoliaPub } } });

async function getReceipt(id) {
  const r = await read(CONTRACT, abi, "getReceipt", [id]);
  return { owner: r[0], mode: Number(r[1]), period: r[2], base: r[5], due: r[6], paid: r[7], fulfilled: r[8] };
}
const pubFulfilled = async (id) => (await fhe.decryptPublicValue({ encryptedValue: (await getReceipt(id)).fulfilled })).value;
async function decryptAs(acct, wal, contractAddress, handle) {
  const kp = await fhe.generateTransportKeyPair();
  const permit = await fhe.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress], startTimestamp: Math.floor(Date.now() / 1000), durationSeconds: 86400,
    signerAddress: acct.address, signer: { signTypedData: (a) => wal.signTypedData({ ...a, account: acct }) }, transportKeyPair: kp,
  });
  return (await fhe.decryptValue({ encryptedValue: handle, contractAddress, transportKeyPair: kp, signedPermit: permit })).value;
}

// receipt #1 + proof txs exist
const r1 = await getReceipt(1n);
console.log("receipt1 owner", r1.owner, "mode", r1.mode, "period", r1.period);
ok("receipt1 public fulfilled true", (await pubFulfilled(1n)) === true);
for (const [label, hash] of Object.entries({
  deploy: "0xd959a44a97a9b0bf8778d45e7abc4d9ff7cc5e73b22a5f112a2b7b585a7c9260",
  declare1: "0xfc64e047176c1067f4bb38b8ec404bc8768e7250b54c41c2cafe5942ef830ca3",
  pay999: "0xcbb75a203d927270a4fd250a8ba3785d7d42ba15e2b2cf5e3812926370bd8baf",
  topup1: "0x11cafeb9c16cc158a2aca8f8f438e53d9a55c185b8c9a1cba7cdf7c03ffae0f0",
  unfunded: "0x4c657dccddaafe4530263368815ee4cbaf50e960a015b0df5d7d47e9edcf2d09",
})) {
  const rc = await pub.getTransactionReceipt({ hash });
  ok("tx exists " + label, rc.status === "success", "block " + rc.blockNumber);
}

// stranger (fresh key, no funds) refused on receipt1 amounts + treasury balance
const stranger = privateKeyToAccount(generatePrivateKey());
const strangerWal = createWalletClient({ account: stranger, chain, transport: http(rpc) });
for (const [label, handle] of [["base", r1.base], ["due", r1.due], ["paid", r1.paid]]) {
  try { const v = await decryptAs(stranger, strangerWal, CONTRACT, handle); ok("stranger refused receipt1 " + label, false, "decrypted " + v); }
  catch (e) { ok("stranger refused receipt1 " + label, true, String(e.message || e).slice(0, 90)); }
}
const treasHandle = await read(CUSDC, tokenAbi, "confidentialBalanceOf", [TREASURY]);
try { const v = await decryptAs(stranger, strangerWal, CUSDC, treasHandle); ok("stranger refused treasury balance", false, "decrypted " + v); }
catch (e) { ok("stranger refused treasury balance", true, String(e.message || e).slice(0, 90)); }
// treasury itself can decrypt
const treasuryAcct = privateKeyToAccount(readFileSync(new URL("../.env.treasury", import.meta.url), "utf8").match(/TREASURY_PRIVATE_KEY=(0x[0-9a-fA-F]+)/)[1]);
const treasuryWal = createWalletClient({ account: treasuryAcct, chain, transport: http(rpc) });
const treasBalBefore = await decryptAs(treasuryAcct, treasuryWal, CUSDC, treasHandle);
console.log("treasury balance before fresh e2e (whole)", (treasBalBefore / U).toString());

// --- fresh wallet e2e: tithe 1,000 -> due 100, pay 99 false, +1 true ---
const env = Object.fromEntries(readFileSync(new URL("../.env.testnet", import.meta.url), "utf8").split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const deployer = privateKeyToAccount(env.BSC_TESTNET_PRIVATE_KEY);
const deployerWal = createWalletClient({ account: deployer, chain, transport: http(rpc) });
console.log("deployer tBNB", formatEther(await pub.getBalance({ address: deployer.address })));
let freshKey;
const keyPath = new URL("../.env.triplecheck", import.meta.url);
if (existsSync(keyPath)) freshKey = readFileSync(keyPath, "utf8").match(/=(0x[0-9a-fA-F]+)/)[1];
else { freshKey = generatePrivateKey(); writeFileSync(keyPath, "TRIPLECHECK_PRIVATE_KEY=" + freshKey + "\n", { mode: 0o600 }); }
const fresh = privateKeyToAccount(freshKey);
const freshWal = createWalletClient({ account: fresh, chain, transport: http(rpc) });
console.log("fresh wallet", fresh.address, "tBNB", formatEther(await pub.getBalance({ address: fresh.address })));
if ((await pub.getBalance({ address: fresh.address })) < 5000000000000000n) {
  const hash = await deployerWal.sendTransaction({ to: fresh.address, value: 20000000000000000n });
  await pub.waitForTransactionReceipt({ hash }); out.txs.fundFresh = hash; console.log("funded fresh", hash);
}
async function send(label, address, abi_, fn, args) {
  const hash = await freshWal.writeContract({ address, abi: abi_, functionName: fn, args });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log(label, hash, receipt.status);
  if (receipt.status !== "success") throw new Error(label + " reverted");
  out.txs[label] = hash; return { hash, receipt };
}
const encrypt64 = async (value) => {
  const { encryptedValue, inputProof } = await fhe.encryptValue({ value: { type: "uint64", value }, contractAddress: CONTRACT, userAddress: fresh.address });
  return { handle: encryptedValue, inputProof };
};
await send("mint", UNDER, erc20Abi, "mint", [fresh.address, 150n * U]);
await send("approve", UNDER, erc20Abi, "approve", [CUSDC, 150n * U]);
await send("wrap", CUSDC, tokenAbi, "wrap", [fresh.address, 150n * U]);
await send("revokeAllowance1", UNDER, erc20Abi, "approve", [CUSDC, 0n]);
const encBase = await encrypt64(1000n * U);
const { receipt: declRc } = await send("declareTithe", CONTRACT, abi, "declare", [1, "2026-12-check", encBase.handle, encBase.inputProof]);
const rid = parseEventLogs({ abi, logs: declRc.logs, eventName: "Declared" })[0].args.receiptId;
console.log("fresh receiptId", rid.toString());
ok("fresh tithe fulfilled false at declare", (await pubFulfilled(rid)) === false);
await send("setOperator", CUSDC, tokenAbi, "setOperator", [CONTRACT, BigInt(Math.floor(Date.now() / 1000) + 900)]);
const enc99 = await encrypt64(99n * U);
await send("pay99", CONTRACT, abi, "pay", [rid, enc99.handle, enc99.inputProof]);
ok("pay99/100 fulfilled false", (await pubFulfilled(rid)) === false);
const enc1 = await encrypt64(1n * U);
await send("pay1", CONTRACT, abi, "pay", [rid, enc1.handle, enc1.inputProof]);
ok("topup1 fulfilled true", (await pubFulfilled(rid)) === true);
const rf = await getReceipt(rid);
const due = await decryptAs(fresh, freshWal, CONTRACT, rf.due);
const paid = await decryptAs(fresh, freshWal, CONTRACT, rf.paid);
const base = await decryptAs(fresh, freshWal, CONTRACT, rf.base);
console.log("owner decrypt base/due/paid whole", (base / U).toString(), (due / U).toString(), (paid / U).toString());
ok("owner decrypt 1000/100/100", base === 1000n * U && due === 100n * U && paid === 100n * U);
try { await decryptAs(stranger, strangerWal, CONTRACT, rf.paid); ok("stranger refused fresh paid", false); }
catch { ok("stranger refused fresh paid", true); }
const treasBalAfter = await decryptAs(treasuryAcct, treasuryWal, CUSDC, await read(CUSDC, tokenAbi, "confidentialBalanceOf", [TREASURY]));
console.log("treasury delta whole", ((treasBalAfter - treasBalBefore) / U).toString());
ok("treasury received exactly 100", treasBalAfter - treasBalBefore === 100n * U);
await send("revokeOperator", CUSDC, tokenAbi, "setOperator", [CONTRACT, 0n]);
ok("operator revoked", (await read(CUSDC, tokenAbi, "isOperator", [fresh.address, CONTRACT])) === false);
ok("allowance 0", (await read(UNDER, erc20Abi, "allowance", [fresh.address, CUSDC])) === 0n);
out.freshReceiptId = rid.toString(); out.freshWallet = fresh.address;
console.log(JSON.stringify(out, null, 1));
console.log(Object.values(out.checks).every(Boolean) ? "TRIPLECHECK_CHAIN_OK" : "TRIPLECHECK_CHAIN_FAIL");
