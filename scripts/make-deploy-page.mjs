// Generates frontend/deploy.html with the compiled SealedGiving creation
// bytecode embedded. Run after `npx hardhat build`:
//   node scripts/make-deploy-page.mjs
// Constructor: SealedGiving(uint64 nisab_) with nisab = 5000 (frontend/config.js).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const artifact = JSON.parse(
  readFileSync(join(root, "artifacts/contracts/SealedGiving.sol/SealedGiving.json"), "utf8")
);
const bytecode = artifact.bytecode;
if (!bytecode || bytecode === "0x") throw new Error("No bytecode — run npx hardhat build first");
const NISAB = 5000;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Deploy Sealed Giving — BNB testnet</title>
<style>
  :root { --bg:#0d1117; --card:#161b22; --line:#30363d; --text:#e6edf3; --muted:#9da7b1; --accent:#f0b90b; --ok:#3fb950; --bad:#f85149; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); }
  main { max-width:560px; margin:0 auto; padding:20px 16px 48px; }
  h1 { font-size:26px; margin:8px 0 4px; }
  .sub { color:var(--muted); margin:0 0 16px; line-height:1.45; }
  .badge { display:inline-block; border:1px solid var(--accent); color:var(--accent); border-radius:999px; padding:2px 10px; font-size:12px; font-weight:600; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:16px; margin:14px 0; }
  .card h2 { font-size:17px; margin:0 0 8px; }
  .card.done { border-color:var(--ok); }
  button { background:#21262d; color:var(--text); border:1px solid var(--line); border-radius:10px; padding:13px; font-size:16px; cursor:pointer; width:100%; }
  button.primary { background:var(--accent); color:#111; border-color:var(--accent); font-weight:700; }
  button:disabled { opacity:.45; cursor:not-allowed; }
  .note { color:var(--muted); font-size:14px; line-height:1.55; }
  .mono { font-family:ui-monospace,monospace; font-size:13px; word-break:break-all; }
  .ok { color:var(--ok); font-weight:700; } .bad { color:var(--bad); font-weight:700; }
  a { color:var(--accent); }
  .big { font-size:18px; font-weight:700; }
  #log { white-space:pre-wrap; }
</style>
</head>
<body>
<main>
  <span class="badge">BNB TESTNET ONLY · NO REAL MONEY</span>
  <h1>Deploy Sealed Giving</h1>
  <p class="sub">4 steps, Jack. This deploys our Zama zakat/tithe contract to BNB Smart Chain <b>testnet</b> (chain 97). Gas is paid in free test BNB (tBNB) — <b>no real BNB is spent</b>.</p>
  <p class="note"><b>Safety:</b> never type your seed phrase or private key anywhere — this page will never ask. You only tap <b>Approve/Confirm</b> inside your own wallet app.</p>

  <div class="card" id="card1">
    <h2>Step 1 — Connect your wallet</h2>
    <p class="note" id="noWallet" hidden>No wallet found in this browser. Copy this page link, open your wallet app (MetaMask / Trust / Binance Web3), paste the link into the wallet's built-in browser, then come back to Step 1.</p>
    <button class="primary" id="connectBtn">Connect wallet</button>
    <p class="note mono" id="addressOut"></p>
  </div>

  <div class="card" id="card2">
    <h2>Step 2 — Switch to BNB testnet</h2>
    <p class="note">Network: BNB Smart Chain Testnet (chainId 97). If your wallet doesn't have it, this button adds it.</p>
    <button id="switchBtn" disabled>Switch / add BNB testnet</button>
    <p class="note" id="chainOut"></p>
  </div>

  <div class="card" id="card3">
    <h2>Step 3 — Check free test BNB (tBNB)</h2>
    <p class="note">Balance: <span class="big" id="balanceOut">—</span></p>
    <p class="note">Need tBNB? Get it free from the official faucet (0.3 tBNB/day):<br>
    <a href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noopener">bnbchain.org/en/testnet-faucet</a></p>
    <p class="note">Plain warning: the faucet may ask that this same wallet holds at least 0.002 BNB on mainnet — that's their bot filter, the mainnet BNB is not spent. <b>Do not buy anything for this.</b> If the faucet blocks you, screenshot it and send to Muse; we'll find another way.</p>
    <button id="refreshBtn" disabled>Refresh balance</button>
  </div>

  <div class="card" id="card4">
    <h2>Step 4 — Deploy</h2>
    <p class="note">Contract: <b>SealedGiving</b>, nisab threshold = ${NISAB} units. One transaction, signed in your wallet.</p>
    <button class="primary" id="deployBtn" disabled>Deploy on BNB testnet</button>
    <p class="note mono" id="txOut"></p>
    <div id="result" hidden>
      <p class="ok big">Deployed ✅</p>
      <p class="note">Contract address — copy this and send it back to Muse:</p>
      <p class="mono big" id="contractOut"></p>
      <button id="copyBtn">Copy contract address</button>
    </div>
  </div>

  <div class="card">
    <h2>Status</h2>
    <p class="note mono" id="log">Waiting for Step 1…</p>
  </div>
</main>
<script>
"use strict";
// SealedGiving creation bytecode (compiled solc 0.8.27, @fhevm/solidity 0.14.9).
// Constructor arg: uint64 nisab = ${NISAB}, ABI-encoded as one 32-byte word
// appended to the bytecode (verified against viem encodeDeployData locally).
var BYTECODE = "${bytecode}";
var NISAB = ${NISAB};
var CHAIN_ID_HEX = "0x61"; // 97
var CHAIN_PARAMS = {
  chainId: CHAIN_ID_HEX,
  chainName: "BNB Smart Chain Testnet",
  nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  rpcUrls: ["https://bsc-testnet-dataseed.bnbchain.org"],
  blockExplorerUrls: ["https://testnet.bscscan.com"]
};
var account = null;
function $(id) { return document.getElementById(id); }
function log(msg) { $("log").textContent = msg; }
function deployData() {
  return BYTECODE + NISAB.toString(16).padStart(64, "0");
}
function fmtTbnb(weiHex) {
  var wei = BigInt(weiHex);
  var whole = wei / 1000000000000000000n;
  var frac = (wei % 1000000000000000000n).toString().padStart(18, "0").slice(0, 6);
  return whole.toString() + "." + frac + " tBNB";
}
async function refreshBalance() {
  if (!account) return;
  var bal = await window.ethereum.request({ method: "eth_getBalance", params: [account, "latest"] });
  $("balanceOut").textContent = fmtTbnb(bal);
  var hasGas = BigInt(bal) > 0n;
  $("deployBtn").disabled = !hasGas;
  if (!hasGas) log("Balance is 0 tBNB — get free tBNB from the faucet in Step 3, then tap Refresh balance.");
  return bal;
}
async function checkChain() {
  var chainId = await window.ethereum.request({ method: "eth_chainId" });
  var ok = chainId === CHAIN_ID_HEX;
  $("chainOut").innerHTML = ok
    ? '<span class="ok">On BNB testnet (97) ✅</span>'
    : '<span class="bad">Wrong network (chain ' + parseInt(chainId, 16) + ') — tap the button above.</span>';
  $("card2").classList.toggle("done", ok);
  if (ok && account) { $("refreshBtn").disabled = false; await refreshBalance(); }
  return ok;
}
if (!window.ethereum) {
  $("noWallet").hidden = false;
  $("connectBtn").disabled = true;
  log("No wallet in this browser — open this link inside your wallet app browser (see Step 1).");
}
$("connectBtn").addEventListener("click", async function () {
  try {
    var accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    account = accounts[0];
    $("addressOut").textContent = "Connected: " + account;
    $("card1").classList.add("done");
    $("switchBtn").disabled = false;
    log("Wallet connected. Now Step 2.");
    await checkChain();
  } catch (e) { log("Connect failed: " + (e.message || e)); }
});
$("switchBtn").addEventListener("click", async function () {
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_ID_HEX }] });
  } catch (e) {
    if (e.code === 4902) {
      try { await window.ethereum.request({ method: "wallet_addEthereumChain", params: [CHAIN_PARAMS] }); }
      catch (e2) { log("Add network failed: " + (e2.message || e2)); return; }
    } else { log("Switch failed: " + (e.message || e)); return; }
  }
  if (await checkChain()) log("On BNB testnet. Check tBNB in Step 3, then deploy.");
});
$("refreshBtn").addEventListener("click", async function () {
  try { await refreshBalance(); } catch (e) { log("Balance check failed: " + (e.message || e)); }
});
$("deployBtn").addEventListener("click", async function () {
  try {
    if (!(await checkChain())) { log("Wrong network — finish Step 2 first."); return; }
    $("deployBtn").disabled = true;
    log("Confirm the deploy transaction in your wallet…");
    var txHash = await window.ethereum.request({
      method: "eth_sendTransaction",
      params: [{ from: account, data: deployData(), value: "0x0" }]
    });
    $("txOut").innerHTML = 'Tx: <a href="https://testnet.bscscan.com/tx/' + txHash + '" target="_blank" rel="noopener">' + txHash + "</a>";
    log("Transaction sent. Waiting for confirmation…");
    for (var i = 0; i < 60; i++) {
      var receipt = await window.ethereum.request({ method: "eth_getTransactionReceipt", params: [txHash] });
      if (receipt) {
        if (receipt.status === "0x1" && receipt.contractAddress) {
          $("contractOut").textContent = receipt.contractAddress;
          $("result").hidden = false;
          $("card4").classList.add("done");
          log("Deployed. Copy the contract address above and send it to Muse.");
        } else {
          log("Transaction failed on testnet (status " + receipt.status + "). Screenshot this and send to Muse — no real money lost.");
          $("deployBtn").disabled = false;
        }
        return;
      }
      await new Promise(function (r) { setTimeout(r, 3000); });
    }
    log("Still waiting — check the tx link above, then send Muse the tx hash.");
  } catch (e) {
    log("Deploy failed: " + (e.message || e));
    $("deployBtn").disabled = false;
  }
});
$("copyBtn").addEventListener("click", async function () {
  try {
    await navigator.clipboard.writeText($("contractOut").textContent);
    $("copyBtn").textContent = "Copied ✅ — now send it to Muse";
  } catch (e) { log("Copy failed — long-press the address to copy it manually."); }
});
if (window.ethereum && window.ethereum.on) {
  window.ethereum.on("chainChanged", function () { checkChain().catch(function () {}); });
  window.ethereum.on("accountsChanged", function (accounts) {
    account = accounts[0] || null;
    $("addressOut").textContent = account ? "Connected: " + account : "";
    if (account) checkChain().catch(function () {});
  });
}
</script>
</body>
</html>
`;

writeFileSync(join(root, "frontend/deploy.html"), html);
console.log(`Wrote frontend/deploy.html (${html.length} chars, bytecode ${(bytecode.length - 2) / 2} bytes, nisab ${NISAB})`);
