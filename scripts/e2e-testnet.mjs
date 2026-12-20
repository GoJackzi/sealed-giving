// End-to-end live test of SealedGiving on BSC testnet (chain 97) using the
// testnet-only deployer wallet as the user. Never prints the private key.
// Flow: declare zakat base 40000 (due 1000) -> pay 999 (fulfilled=false,
// publicly decryptable) -> top up 1 (fulfilled=true) -> owner user-decrypts
// due/paid with an EIP-712 permit. No approvals are granted by any step.
import { createPublicClient, createWalletClient, http, formatEther, parseEventLogs } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { setFhevmRuntimeConfig, createFhevmClient, initFhevmRuntime } from "@fhevm/sdk/viem";
import { bscTestnet, sepolia } from "@fhevm/sdk/chains";

const CONTRACT = readFileSync(new URL("../frontend/config.js", import.meta.url), "utf8").match(/contractAddress: "([^"]+)"/)[1];
console.log("contract", CONTRACT);
const env = Object.fromEntries(
  readFileSync(new URL("../.env.testnet", import.meta.url), "utf8")
    .split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2))
);
const account = privateKeyToAccount(env.BSC_TESTNET_PRIVATE_KEY);
const rpc = "https://bsc-testnet-dataseed.bnbchain.org";
const chain = { id: 97, name: "BNB Smart Chain Testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } };
const pub = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ account, chain, transport: http(rpc) });
const abi = JSON.parse(readFileSync(new URL("../frontend/abi.json", import.meta.url), "utf8"));

console.log("user", account.address, "balance", formatEther(await pub.getBalance({ address: account.address })), "tBNB");
console.log("nisab", (await pub.readContract({ address: CONTRACT, abi, functionName: "nisab" })).toString());

setFhevmRuntimeConfig({ singleThread: true });
await initFhevmRuntime();
// Chain 97 has no KMSGeneration contract: SDK requires an Ethereum
// key-verification client. BSC testnet pairs with Sepolia (same testnet
// relayer + gateway in the SDK chain definitions).
const sepoliaPub = createPublicClient({
  chain: { id: 11155111, name: "Sepolia", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: ["https://ethereum-sepolia-rpc.publicnode.com"] } } },
  transport: http("https://ethereum-sepolia-rpc.publicnode.com"),
});
const fhe = createFhevmClient({
  publicClient: pub,
  chain: bscTestnet,
  options: { keyVerification: { chain: sepolia, client: sepoliaPub } },
});
console.log("fhevm client ready, relayer", bscTestnet.fhevm.relayerUrl);

async function encrypt64(value) {
  const { encryptedValue, inputProof } = await fhe.encryptValue({
    value: { type: "uint64", value },
    contractAddress: CONTRACT,
    userAddress: account.address,
  });
  return { handle: encryptedValue, inputProof };
}

async function send(fn, args) {
  const hash = await wallet.writeContract({ address: CONTRACT, abi, functionName: fn, args });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log(fn, "tx", hash, "status", receipt.status, "gas", receipt.gasUsed.toString());
  if (receipt.status !== "success") throw new Error(fn + " reverted");
  return { hash, receipt };
}

async function getReceipt(id) {
  const r = await pub.readContract({ address: CONTRACT, abi, functionName: "getReceipt", args: [id] });
  return { owner: r[0], mode: r[1], period: r[2], declaredAt: r[3], lastPaidAt: r[4], base: r[5], due: r[6], paid: r[7], fulfilled: r[8] };
}

async function publicFulfilled(id) {
  const r = await getReceipt(id);
  const res = await fhe.decryptPublicValue({ encryptedValue: r.fulfilled });
  console.log("receipt", id.toString(), "public fulfilled =", res.value, "(" + res.type + ")");
  return res.value;
}

let receiptId, afterUnderpay, afterTopup;
if (process.argv[2]) {
  // Reuse an existing receipt (user-decrypt check only, no new txs)
  receiptId = BigInt(process.argv[2]);
  afterUnderpay = false;
  afterTopup = await publicFulfilled(receiptId);
} else {
  // 1) Declare zakat, base 40000 -> due 1000
  const encBase = await encrypt64(40000n);
  const { receipt: declReceipt } = await send("declare", [0, "1447H-e2e", encBase.handle, encBase.inputProof]);
  const logs = parseEventLogs({ abi, logs: declReceipt.logs, eventName: "Declared" });
  receiptId = logs[0].args.receiptId;
  console.log("receiptId", receiptId.toString());
  await publicFulfilled(receiptId); // expect false (paid 0 < due 1000)

  // 2) Underpay by 1: pay 999 -> fulfilled must stay false
  const enc999 = await encrypt64(999n);
  await send("pay", [receiptId, enc999.handle, enc999.inputProof]);
  afterUnderpay = await publicFulfilled(receiptId);

  // 3) Top up 1 -> paid 1000 = due -> fulfilled true
  const enc1 = await encrypt64(1n);
  await send("pay", [receiptId, enc1.handle, enc1.inputProof]);
  afterTopup = await publicFulfilled(receiptId);
}

// 4) Owner user-decrypt due + paid (EIP-712 permit)
const r = await getReceipt(receiptId);
const transportKeyPair = await fhe.generateTransportKeyPair();
const signedPermit = await fhe.signLegacyDecryptionPermit({
  contractAddresses: [CONTRACT],
  startTimestamp: Math.floor(Date.now() / 1000),
  durationSeconds: 7 * 24 * 3600,
  signerAddress: account.address,
  // SDK passes account as an address string; force the local account so
  // viem signs locally instead of via RPC eth_signTypedData_v4.
  signer: { signTypedData: (args) => wallet.signTypedData({ ...args, account }) },
  transportKeyPair,
});
const dueClear = await fhe.decryptValue({ encryptedValue: r.due, contractAddress: CONTRACT, transportKeyPair, signedPermit });
const paidClear = await fhe.decryptValue({ encryptedValue: r.paid, contractAddress: CONTRACT, transportKeyPair, signedPermit });
console.log("owner decrypt due =", dueClear.value.toString(), "paid =", paidClear.value.toString());

// 5) Owner grants view to a second test wallet; viewer decrypts with own permit.
//    Ungranted stranger must be refused. Grant is permanent (no ACL revoke).
const viewerEnvPath = new URL("../.env.viewer", import.meta.url);
if (!existsSync(viewerEnvPath)) writeFileSync(viewerEnvPath, "VIEWER_PRIVATE_KEY=" + generatePrivateKey() + "\n", { mode: 0o600 });
const viewerKey = readFileSync(viewerEnvPath, "utf8").match(/VIEWER_PRIVATE_KEY=(0x[0-9a-fA-F]+)/)[1];
const viewer = privateKeyToAccount(viewerKey);
const viewerWallet = createWalletClient({ account: viewer, chain, transport: http(rpc) });
console.log("viewer", viewer.address);
const grant = await send("grantView", [receiptId, viewer.address]);
console.log("isViewer", await pub.readContract({ address: CONTRACT, abi, functionName: "isViewer", args: [receiptId, viewer.address] }));

async function decryptAs(acct, wal, handle) {
  const kp = await fhe.generateTransportKeyPair();
  const permit = await fhe.signLegacyDecryptionPermit({
    contractAddresses: [CONTRACT],
    startTimestamp: Math.floor(Date.now() / 1000),
    durationSeconds: 7 * 24 * 3600,
    signerAddress: acct.address,
    signer: { signTypedData: (args) => wal.signTypedData({ ...args, account: acct }) },
    transportKeyPair: kp,
  });
  const res = await fhe.decryptValue({ encryptedValue: handle, contractAddress: CONTRACT, transportKeyPair: kp, signedPermit: permit });
  return res.value;
}
const r2 = await getReceipt(receiptId);
const viewerBase = await decryptAs(viewer, viewerWallet, r2.base);
const viewerDue = await decryptAs(viewer, viewerWallet, r2.due);
const viewerPaid = await decryptAs(viewer, viewerWallet, r2.paid);
console.log("viewer decrypt base =", viewerBase.toString(), "due =", viewerDue.toString(), "paid =", viewerPaid.toString());

const stranger = privateKeyToAccount(generatePrivateKey());
const strangerWallet = createWalletClient({ account: stranger, chain, transport: http(rpc) });
let strangerRefused = false;
try { await decryptAs(stranger, strangerWallet, r2.due); } catch (e) { strangerRefused = true; console.log("stranger decrypt refused:", String(e.message || e).slice(0, 160)); }
console.log("stranger", stranger.address, "refused =", strangerRefused);

console.log(JSON.stringify({
  contract: CONTRACT, receiptId: receiptId.toString(),
  afterUnderpay, afterTopup,
  due: dueClear.value.toString(), paid: paidClear.value.toString(),
  grantTx: grant.hash, viewer: viewer.address,
  viewerBase: viewerBase.toString(), viewerDue: viewerDue.toString(), viewerPaid: viewerPaid.toString(),
  strangerRefused,
  ok: afterUnderpay === false && afterTopup === true && dueClear.value === 1000n && paidClear.value === 1000n
    && viewerBase === 40000n && viewerDue === 1000n && viewerPaid === 1000n && strangerRefused,
}));
