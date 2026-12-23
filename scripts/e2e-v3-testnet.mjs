// Live BSC testnet e2e for SealedGiving v3 confidential token payment.
// mint USDCMock (public mock mint) -> approve wrapper -> wrap to cUSDCMock
// -> declare 40,000 (due 1,000) -> setOperator -> pay 999 (false) ->
// top up 1 (true) -> unfunded pay attempt transfers 0 -> revoke operator
// + ERC20 allowance. Amounts in token base units (6 dec). Never prints keys.
import { createPublicClient, createWalletClient, http, formatEther, parseEventLogs } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync, appendFileSync } from "fs";
import { setFhevmRuntimeConfig, createFhevmClient, initFhevmRuntime } from "@fhevm/sdk/viem";
import { bscTestnet, sepolia } from "@fhevm/sdk/chains";

const U = 1000000n;
const cfgText = readFileSync(new URL("../frontend/config.js", import.meta.url), "utf8");
const CONTRACT = cfgText.match(/contractAddress: "([^"]+)"/)[1];
const TREASURY = cfgText.match(/treasuryAddress: "([^"]+)"/)[1];
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const UNDER = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const env = Object.fromEntries(readFileSync(new URL("../.env.testnet", import.meta.url), "utf8").split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const account = privateKeyToAccount(env.BSC_TESTNET_PRIVATE_KEY);
const treasuryAcct = privateKeyToAccount(readFileSync(new URL("../.env.treasury", import.meta.url), "utf8").match(/TREASURY_PRIVATE_KEY=(0x[0-9a-fA-F]+)/)[1]);
const rpc = "https://bsc-testnet-dataseed.bnbchain.org";
const chain = { id: 97, name: "BNB Smart Chain Testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } };
const pub = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ account, chain, transport: http(rpc) });
const treasuryWallet = createWalletClient({ account: treasuryAcct, chain, transport: http(rpc) });
const abi = JSON.parse(readFileSync(new URL("../frontend/abi.json", import.meta.url), "utf8"));
const erc20Abi = [
  { type: "function", name: "mint", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "approve", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" },
  { type: "function", name: "allowance", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "balanceOf", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
];
const tokenAbi = [
  { type: "function", name: "wrap", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bytes32" }], stateMutability: "nonpayable" },
  { type: "function", name: "setOperator", inputs: [{ type: "address" }, { type: "uint48" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "isOperator", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "bool" }], stateMutability: "view" },
  { type: "function", name: "confidentialBalanceOf", inputs: [{ type: "address" }], outputs: [{ type: "bytes32" }], stateMutability: "view" },
];
console.log("contract", CONTRACT, "user", account.address, "treasury", TREASURY, "tBNB", formatEther(await pub.getBalance({ address: account.address })));
setFhevmRuntimeConfig({ singleThread: true });
await initFhevmRuntime();
const sepoliaPub = createPublicClient({ chain: { id: 11155111, name: "Sepolia", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: ["https://ethereum-sepolia-rpc.publicnode.com"] } } }, transport: http("https://ethereum-sepolia-rpc.publicnode.com") });
const fhe = createFhevmClient({ publicClient: pub, chain: bscTestnet, options: { keyVerification: { chain: sepolia, client: sepoliaPub } } });

const txs = {};
async function send(label, address, abi_, fn, args) {
  const hash = await wallet.writeContract({ address, abi: abi_, functionName: fn, args });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log(label, "tx", hash, receipt.status, "gas", receipt.gasUsed.toString());
  if (receipt.status !== "success") throw new Error(label + " reverted");
  txs[label] = hash;
  return { hash, receipt };
}
async function encrypt64(value) {
  const { encryptedValue, inputProof } = await fhe.encryptValue({ value: { type: "uint64", value }, contractAddress: CONTRACT, userAddress: account.address });
  return { handle: encryptedValue, inputProof };
}
async function decryptAs(acct, wal, contractAddress, handle) {
  const kp = await fhe.generateTransportKeyPair();
  const permit = await fhe.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress], startTimestamp: Math.floor(Date.now() / 1000), durationSeconds: 7 * 24 * 3600,
    signerAddress: acct.address, signer: { signTypedData: (args) => wal.signTypedData({ ...args, account: acct }) }, transportKeyPair: kp,
  });
  return (await fhe.decryptValue({ encryptedValue: handle, contractAddress, transportKeyPair: kp, signedPermit: permit })).value;
}
async function tokenBal(acct, wal) {
  const h = await pub.readContract({ address: CUSDC, abi: tokenAbi, functionName: "confidentialBalanceOf", args: [acct.address] });
  if (/^0x0+$/.test(h)) return 0n;
  return decryptAs(acct, wal, CUSDC, h);
}
async function getReceipt(id) {
  const r = await pub.readContract({ address: CONTRACT, abi, functionName: "getReceipt", args: [id] });
  return { owner: r[0], base: r[5], due: r[6], paid: r[7], fulfilled: r[8] };
}
async function publicFulfilled(id) {
  const v = (await fhe.decryptPublicValue({ encryptedValue: (await getReceipt(id)).fulfilled })).value;
  console.log("receipt", id.toString(), "public fulfilled =", v);
  return v;
}

// 1) Get test tokens: mint mock USDC, shield (wrap) into cUSDCMock.
await send("mintUnderlying", UNDER, erc20Abi, "mint", [account.address, 2000n * U]);
await send("approveWrapper", UNDER, erc20Abi, "approve", [CUSDC, 2000n * U]);
await send("wrap", CUSDC, tokenAbi, "wrap", [account.address, 2000n * U]);
const balAfterWrap = await tokenBal(account, wallet);
console.log("cUSDCMock balance after wrap (base units)", balAfterWrap.toString());

// 2) Declare zakat 40,000 whole -> due 1,000 whole.
const encBase = await encrypt64(40000n * U);
const { receipt: declReceipt } = await send("declare", CONTRACT, abi, "declare", [0, "1447H-v3", encBase.handle, encBase.inputProof]);
const receiptId = parseEventLogs({ abi, logs: declReceipt.logs, eventName: "Declared" })[0].args.receiptId;
console.log("receiptId", receiptId.toString());
await publicFulfilled(receiptId);

// 3) Operator approval (1h), pay 999 -> false, treasury +999.
await send("setOperator", CUSDC, tokenAbi, "setOperator", [CONTRACT, BigInt(Math.floor(Date.now() / 1000) + 3600)]);
const enc999 = await encrypt64(999n * U);
await send("pay999", CONTRACT, abi, "pay", [receiptId, enc999.handle, enc999.inputProof]);
const afterUnderpay = await publicFulfilled(receiptId);
const treasuryAfter999 = await tokenBal(treasuryAcct, treasuryWallet);
console.log("treasury cUSDCMock after 999", treasuryAfter999.toString());

// 4) Top up 1 -> true.
const enc1 = await encrypt64(1n * U);
await send("pay1", CONTRACT, abi, "pay", [receiptId, enc1.handle, enc1.inputProof]);
const afterTopup = await publicFulfilled(receiptId);
const treasuryAfter1000 = await tokenBal(treasuryAcct, treasuryWallet);
console.log("treasury cUSDCMock after top-up", treasuryAfter1000.toString());

// 5) Unfunded cheat: pay 5,000 with only ~1,000 left -> transfers 0.
const encBig = await encrypt64(5000n * U);
await send("payUnfunded", CONTRACT, abi, "pay", [receiptId, encBig.handle, encBig.inputProof]);
const treasuryAfterCheat = await tokenBal(treasuryAcct, treasuryWallet);
console.log("treasury after unfunded attempt", treasuryAfterCheat.toString());

// 6) Owner decrypt due/paid.
const r = await getReceipt(receiptId);
const due = await decryptAs(account, wallet, CONTRACT, r.due);
const paid = await decryptAs(account, wallet, CONTRACT, r.paid);
console.log("owner decrypt due", due.toString(), "paid", paid.toString());

// 7) Revoke approvals: operator off + ERC20 allowance 0.
await send("revokeOperator", CUSDC, tokenAbi, "setOperator", [CONTRACT, 0n]);
await send("revokeAllowance", UNDER, erc20Abi, "approve", [CUSDC, 0n]);
const opAfter = await pub.readContract({ address: CUSDC, abi: tokenAbi, functionName: "isOperator", args: [account.address, CONTRACT] });
const allowAfter = await pub.readContract({ address: UNDER, abi: erc20Abi, functionName: "allowance", args: [account.address, CUSDC] });
console.log("isOperator after revoke", opAfter, "allowance after revoke", allowAfter.toString());

const ok = afterUnderpay === false && afterTopup === true && due === 1000n * U && paid === 1000n * U
  && treasuryAfter999 === 999n * U && treasuryAfter1000 === 1000n * U && treasuryAfterCheat === 1000n * U
  && opAfter === false && allowAfter === 0n;
console.log(JSON.stringify({ contract: CONTRACT, receiptId: receiptId.toString(), balAfterWrap: balAfterWrap.toString(), afterUnderpay, afterTopup, due: due.toString(), paid: paid.toString(), treasuryAfter999: treasuryAfter999.toString(), treasuryAfter1000: treasuryAfter1000.toString(), treasuryAfterCheat: treasuryAfterCheat.toString(), opAfter, allowAfter: allowAfter.toString(), txs, ok }));
if (!ok) process.exit(1);
appendFileSync(new URL("../DEPLOYMENT.md", import.meta.url), `
### v3 live end-to-end proof (${new Date().toISOString().slice(0, 10)})

Script: \`scripts/e2e-v3-testnet.mjs\`. Amounts in cUSDCMock base units (6 dec).

- Mint USDCMock 2,000 (public mock mint) tx \`${txs.mintUnderlying}\`; approve wrapper tx \`${txs.approveWrapper}\`; wrap/shield 2,000 cUSDCMock tx \`${txs.wrap}\`; owner-decrypted confidential balance = 2,000 whole units.
- Declare zakat base 40,000 → receipt #${receiptId} tx \`${txs.declare}\`
- setOperator(SealedGiving, +1h) tx \`${txs.setOperator}\`; pay 999 → fulfilled **false**, treasury confidential balance decrypts to 999 tx \`${txs.pay999}\`
- Top up 1 → fulfilled **true**, treasury = 1,000 tx \`${txs.pay1}\`
- Unfunded cheat pay 5,000 (balance ~1,000) → transferred 0, treasury stays 1,000, paid stays 1,000 tx \`${txs.payUnfunded}\`
- Owner decrypt due/paid = 1000/1000 whole units.
- Approvals revoked after proof: setOperator(until=0) tx \`${txs.revokeOperator}\` (isOperator=false), USDCMock allowance -> 0 tx \`${txs.revokeAllowance}\`. Nothing left approved.
`);
console.log("E2E_V3_OK");
