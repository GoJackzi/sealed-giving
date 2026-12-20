// Sealed Giving — live BSC testnet frontend (chainId 97).
// Encrypts inputs client-side with @fhevm/sdk 0.14.9, calls the deployed
// SealedGiving contract, publicly decrypts only the `fulfilled` boolean,
// and user-decrypts the owner's own due/paid with an EIP-712 permit.
// Payment model (honest): `pay` records an encrypted amount on-chain; it
// does not move a token. See README honesty boundary.
import { createPublicClient, createWalletClient, custom, http, parseEventLogs } from "viem";

const cfg = window.SEALED_GIVING_CONFIG;
const CONTRACT = cfg.contractAddress;
const $ = (id) => document.getElementById(id);

const bscChain = {
  id: 97, name: cfg.chainName,
  nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  rpcUrls: { default: { http: [cfg.rpcUrl] } },
  blockExplorers: { default: { name: "BscScan", url: cfg.explorer } },
};
const pub = createPublicClient({ chain: bscChain, transport: http(cfg.rpcUrl) });

let abi = null;
let fhe = null;
let wallet = null;
let account = null;
let mode = "zakat";
let receiptId = null;
let permit = null; // { transportKeyPair, signedPermit }

function status(html) { $("status").innerHTML = html; }
function txLink(hash) { return `<a href="${cfg.explorer}/tx/${hash}" target="_blank" rel="noopener">tx ${hash.slice(0, 10)}…</a>`; }
function busy(id, on, label) { const b = $(id); b.disabled = on; if (label) b.textContent = label; }

async function initFhe() {
  if (fhe) return fhe;
  status("Loading Zama FHE runtime (one-time, a few MB)…");
  const { createFhe } = await import("./fhe.js");
  fhe = await createFhe(cfg, pub);
  return fhe;
}

async function loadAbi() {
  if (!abi) abi = await (await fetch("abi.json")).json();
  return abi;
}

// EIP-6963 wallet discovery, window.ethereum fallback.
const discovered = [];
window.addEventListener("eip6963:announceProvider", (e) => {
  if (e.detail && e.detail.provider && !discovered.includes(e.detail.provider)) discovered.push(e.detail.provider);
});
window.dispatchEvent(new Event("eip6963:requestProvider"));

function getProvider() {
  return discovered[0] || window.ethereum || null;
}

function showWalletOptions() {
  $("walletOpts").hidden = false;
  status("No wallet in this browser — connect with WalletConnect above (sign in your wallet app), or open this page inside your wallet app. Receipt lookup below works without a wallet.");
}

let activeProvider = null;

function resetConnection() {
  account = null; wallet = null; permit = null; activeProvider = null;
  $("connect").textContent = "Connect wallet (BSC testnet)";
}

function watchProvider(provider) {
  if (!provider.on || provider.__sealedWatched) return;
  provider.__sealedWatched = true;
  provider.on("accountsChanged", (accounts) => {
    if (!accounts || accounts.length === 0) { resetConnection(); status("Wallet disconnected."); }
    else if (account && accounts[0].toLowerCase() !== account.toLowerCase()) {
      account = accounts[0]; permit = null;
      wallet = createWalletClient({ account, chain: bscChain, transport: custom(provider) });
      $("connect").textContent = `Connected ${account.slice(0, 6)}…${account.slice(-4)} · BSC testnet`;
    }
  });
  provider.on("disconnect", () => { resetConnection(); status("Wallet disconnected."); });
  provider.on("session_delete", () => { resetConnection(); status("WalletConnect session ended."); });
}

// Shared finalize for injected and WalletConnect providers: both are
// EIP-1193, so viem custom transport + signTypedData (EIP-712 permit)
// work identically over either.
async function finalizeConnect(provider, accounts) {
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: cfg.chainIdHex }] });
  } catch (e) {
    if (e && e.code === 4902) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: cfg.chainIdHex, chainName: cfg.chainName, rpcUrls: [cfg.rpcUrl], nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, blockExplorerUrls: [cfg.explorer] }],
      });
    } else if (!provider.isWalletConnect) throw e;
    // WalletConnect session is already scoped to chain 97; some wallets
    // reject switch/add over WC even when already on the right chain.
  }
  account = accounts[0];
  activeProvider = provider;
  watchProvider(provider);
  wallet = createWalletClient({ account, chain: bscChain, transport: custom(provider) });
  permit = null;
  $("walletOpts").hidden = true;
  $("connect").textContent = `Connected ${account.slice(0, 6)}…${account.slice(-4)} · BSC testnet`;
  status(`Live contract <a href="${cfg.explorer}/address/${CONTRACT}" target="_blank" rel="noopener">${CONTRACT.slice(0, 10)}…</a> · nisab ${cfg.nisab.toLocaleString()} units. Testnet only — gas is free tBNB.`);
}

async function connect() {
  // Give EIP-6963 wallets a moment to announce on first tap.
  if (!getProvider()) {
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    await new Promise((r) => setTimeout(r, 300));
  }
  const provider = getProvider();
  if (!provider) { showWalletOptions(); return; }
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  await finalizeConnect(provider, accounts);
}

async function connectWalletConnect() {
  busy("connectWC", true, "Opening WalletConnect…");
  try {
    status("Loading WalletConnect — approve the connection in your wallet app…");
    const { createWcProvider } = await import("./wc.js");
    const provider = await createWcProvider(cfg);
    const accounts = provider.accounts && provider.accounts.length
      ? provider.accounts
      : await provider.enable();
    if (!accounts || accounts.length === 0) throw new Error("no account returned by wallet");
    await finalizeConnect(provider, accounts);
  } finally { busy("connectWC", false, "Connect with WalletConnect"); }
}

// Silent session restore for returning WalletConnect users only —
// the WC bundle is not loaded for anyone else.
async function restoreWcSession() {
  // Inline check first so the WalletConnect bundle stays unloaded
  // for visitors with no previous session.
  let hasSession = false;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("wc@2:")) { hasSession = true; break; }
    }
  } catch { /* storage unavailable */ }
  if (!hasSession || getProvider()) return;
  const { createWcProvider } = await import("./wc.js");
  const provider = await createWcProvider(cfg);
  if (provider.session && provider.accounts && provider.accounts.length) {
    await finalizeConnect(provider, provider.accounts);
  }
}

async function encrypt64(value) {
  const f = await initFhe();
  const { encryptedValue, inputProof } = await f.encryptValue({
    value: { type: "uint64", value },
    contractAddress: CONTRACT, userAddress: account,
  });
  return { handle: encryptedValue, inputProof };
}

async function getReceipt(id) {
  const r = await pub.readContract({ address: CONTRACT, abi: await loadAbi(), functionName: "getReceipt", args: [id] });
  return { owner: r[0], mode: Number(r[1]), period: r[2], declaredAt: r[3], lastPaidAt: r[4], base: r[5], due: r[6], paid: r[7], fulfilled: r[8] };
}

async function renderReceipt(id) {
  const f = await initFhe();
  const r = await getReceipt(id);
  const pubRes = await f.decryptPublicValue({ encryptedValue: r.fulfilled });
  $("receiptCard").hidden = false;
  $("rId").textContent = "#" + id.toString();
  $("rOwner").textContent = r.owner.slice(0, 6) + "…" + r.owner.slice(-4);
  $("rMode").textContent = r.mode === 0 ? "Zakat" : "Tithe";
  $("rPeriod").textContent = r.period;
  $("rFulfilled").innerHTML = pubRes.value ? '<span class="ok">YES ✓</span>' : '<span class="bad">NO ✗</span>';
  return { r, fulfilled: pubRes.value };
}

async function ownerDecrypt(handle) {
  const f = await initFhe();
  if (!permit) {
    status("Sign the decryption permit in your wallet (EIP-712, no gas, no transfer)…");
    const transportKeyPair = await f.generateTransportKeyPair();
    const signedPermit = await f.signLegacyDecryptionPermit({
      contractAddresses: [CONTRACT],
      startTimestamp: Math.floor(Date.now() / 1000),
      durationSeconds: 7 * 24 * 3600,
      signerAddress: account, signer: wallet, transportKeyPair,
    });
    permit = { transportKeyPair, signedPermit };
  }
  const res = await f.decryptValue({ encryptedValue: handle, contractAddress: CONTRACT, ...permit });
  return res.value;
}

async function refreshOwnerAmounts() {
  if (receiptId === null || !account) return;
  const r = await getReceipt(receiptId);
  if (r.owner.toLowerCase() !== account.toLowerCase()) return;
  const due = await ownerDecrypt(r.due);
  const paid = await ownerDecrypt(r.paid);
  $("dueOut").textContent = due.toLocaleString() + " units";
  $("paidOut").textContent = paid.toLocaleString() + " units";
  if (!$("payAmt").value) $("payAmt").value = due > paid ? (due - paid).toString() : "0";
}

function setMode(m) {
  mode = m;
  $("tabZakat").classList.toggle("active", m === "zakat");
  $("tabTithe").classList.toggle("active", m === "tithe");
  $("baseLabel").textContent = m === "zakat"
    ? "Zakatable wealth (whole units, encrypted before sending)"
    : "Income for the period (whole units, encrypted before sending)";
  $("period").value = m === "zakat" ? "1447H" : "2026-12";
  $("nisabNote").textContent = m === "zakat"
    ? `Nisab threshold (public, set at deploy): ${cfg.nisab.toLocaleString()} units. Below it, due is 0.`
    : "Tithe due is 10% of declared income. No threshold.";
}

$("tabZakat").onclick = () => setMode("zakat");
setTimeout(() => { if (!getProvider() && !account) $("walletOpts").hidden = false; }, 600);
$("tabTithe").onclick = () => setMode("tithe");
$("connect").onclick = () => connect().catch((e) => status("Wallet connection failed: " + (e.shortMessage || e.message || e)));
$("connectWC").onclick = () => connectWalletConnect().catch((e) => status("WalletConnect failed: " + (e.shortMessage || e.message || e) + " — you can also open this page inside your wallet app below."));
restoreWcSession().catch(() => { /* stale session: user can reconnect manually */ });
$("copyLink").onclick = async () => {
  try { await navigator.clipboard.writeText(location.href); $("copyLink").textContent = "Copied ✓ — paste it in your wallet app browser"; }
  catch { $("copyLink").textContent = location.href; }
};

$("declare").onclick = async () => {
  try {
    if (!account) await connect();
    if (!account) return;
    const base = BigInt($("base").value || "0");
    if (base < 0n || base > 1000000000000n) return alert("Enter an amount between 0 and 1,000,000,000,000.");
    busy("declare", true, "Encrypting…");
    const enc = await encrypt64(base);
    busy("declare", true, "Confirm in wallet…");
    const hash = await wallet.writeContract({
      address: CONTRACT, abi: await loadAbi(), functionName: "declare",
      args: [mode === "zakat" ? 0 : 1, $("period").value || "—", enc.handle, enc.inputProof],
    });
    status("Declare sent: " + txLink(hash) + " — waiting for confirmation…");
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("declare tx reverted");
    const logs = parseEventLogs({ abi: await loadAbi(), logs: receipt.logs, eventName: "Declared" });
    receiptId = logs[0].args.receiptId;
    $("lookupId").value = receiptId.toString(); $("shareId").value = receiptId.toString(); $("decryptId").value = receiptId.toString();
    $("dueBox").hidden = false;
    const { fulfilled } = await renderReceipt(receiptId);
    status(`Receipt #${receiptId} declared on BSC testnet (${txLink(hash)}). Public fulfilled: <b>${fulfilled ? "YES" : "NO"}</b>. Now decrypt your due (only you can) and pay.`);
    await refreshOwnerAmounts();
  } catch (e) {
    status("Declare failed: " + (e.shortMessage || e.message || e));
  } finally { busy("declare", false, "1 · Declare (encrypted)"); }
};

$("pay").onclick = async () => {
  try {
    if (receiptId === null) return alert("Declare first.");
    if (!account) await connect();
    const amt = BigInt($("payAmt").value || "0");
    if (amt < 0n) return alert("Enter a valid amount.");
    busy("pay", true, "Encrypting…");
    const enc = await encrypt64(amt);
    busy("pay", true, "Confirm in wallet…");
    const hash = await wallet.writeContract({
      address: CONTRACT, abi: await loadAbi(), functionName: "pay",
      args: [receiptId, enc.handle, enc.inputProof],
    });
    status("Payment sent: " + txLink(hash) + " — waiting…");
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("pay tx reverted");
    const { fulfilled } = await renderReceipt(receiptId);
    status(fulfilled
      ? `Receipt #${receiptId} <b>fulfilled ✓</b> — anyone can verify this boolean; amounts stay encrypted. (${txLink(hash)})`
      : `Receipt #${receiptId} <b>not fulfilled</b> — paid is still below due on ciphertext. Top up. (${txLink(hash)})`);
    await refreshOwnerAmounts();
  } catch (e) {
    status("Pay failed: " + (e.shortMessage || e.message || e));
  } finally { busy("pay", false, "2 · Pay (encrypted amount)"); }
};

$("lookup").onclick = async () => {
  try {
    const id = BigInt($("lookupId").value || "0");
    if (id <= 0n) return alert("Enter a receipt ID.");
    busy("lookup", true, "Decrypting public boolean…");
    const { fulfilled } = await renderReceipt(id);
    status(`Public receipt #${id}: fulfilled = <b>${fulfilled ? "YES ✓" : "NO ✗"}</b>. Wealth, due and paid stay encrypted — only the owner (or a granted viewer) can decrypt them.`);
  } catch (e) {
    status("Lookup failed: " + (e.shortMessage || e.message || e));
  } finally { busy("lookup", false, "Look up public receipt"); }
};

$("grantView").onclick = async () => {
  try {
    if (!account) await connect();
    if (!account) return;
    const id = BigInt($("shareId").value || "0");
    const viewer = ($("viewerAddr").value || "").trim();
    if (id <= 0n) return alert("Enter your receipt ID.");
    if (!/^0x[0-9a-fA-F]{40}$/.test(viewer)) return alert("Enter a valid viewer wallet address (0x…).");
    if (!confirm(`Grant PERMANENT decrypt access to receipt #${id} amounts to ${viewer}?\n\nThis cannot be revoked — the viewer keeps access forever, including after future top-ups.`)) return;
    busy("grantView", true, "Confirm in wallet…");
    const hash = await wallet.writeContract({
      address: CONTRACT, abi: await loadAbi(), functionName: "grantView", args: [id, viewer],
    });
    status("Grant sent: " + txLink(hash) + " — waiting…");
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("grantView tx reverted (only the receipt owner can grant)");
    status(`View access granted ✓ — ${viewer.slice(0, 6)}…${viewer.slice(-4)} can now decrypt receipt #${id} amounts with their own wallet (permanent). (${txLink(hash)})`);
  } catch (e) {
    status("Grant failed: " + (e.shortMessage || e.message || e));
  } finally { busy("grantView", false, "Grant view access (permanent)"); }
};

$("decryptMine").onclick = async () => {
  try {
    if (!account) await connect();
    if (!account) return;
    const id = BigInt($("decryptId").value || "0");
    if (id <= 0n) return alert("Enter a receipt ID.");
    busy("decryptMine", true, "Checking access…");
    const r = await getReceipt(id);
    const isOwner = r.owner.toLowerCase() === account.toLowerCase();
    let granted = false;
    if (!isOwner) {
      granted = await pub.readContract({ address: CONTRACT, abi: await loadAbi(), functionName: "isViewer", args: [id, account] });
    }
    if (!isOwner && !granted) {
      $("decryptedBox").hidden = true;
      status(`Receipt #${id}: this wallet (${account.slice(0, 6)}…${account.slice(-4)}) is <b>not the owner and has no view grant</b> — amounts stay sealed. Ask the owner to grant view access to your address.`);
      return;
    }
    busy("decryptMine", true, "Sign permit & decrypting…");
    const base = await ownerDecrypt(r.base);
    const due = await ownerDecrypt(r.due);
    const paid = await ownerDecrypt(r.paid);
    $("decryptedBox").hidden = false;
    $("decBase").textContent = base.toLocaleString() + " units";
    $("decDue").textContent = due.toLocaleString() + " units";
    $("decPaid").textContent = paid.toLocaleString() + " units";
    await renderReceipt(id);
    status(`Receipt #${id} decrypted for ${isOwner ? "owner" : "granted viewer"} ✓ — shown only in this browser, amounts stay encrypted on-chain.`);
  } catch (e) {
    status("Decrypt failed: " + (e.shortMessage || e.message || e));
  } finally { busy("decryptMine", false, "Decrypt my amounts"); }
};

setMode("zakat");
status(`Live on BSC testnet · contract <a href="${cfg.explorer}/address/${CONTRACT}" target="_blank" rel="noopener">${CONTRACT.slice(0, 10)}…${CONTRACT.slice(-4)}</a>. Connect a wallet to declare & pay, or look up a public receipt below.`);
