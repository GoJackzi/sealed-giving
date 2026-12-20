// Lazily-loaded WalletConnect provider (keeps initial page load light;
// only fetched when the user taps "Connect with WalletConnect", or on
// load when a previous WalletConnect session exists to restore).
// Lets Safari/Chrome users connect and sign in their wallet app without
// opening this page in a wallet in-app browser.
import { EthereumProvider } from "@walletconnect/ethereum-provider";

let providerPromise = null;

export function createWcProvider(cfg) {
  if (!providerPromise) {
    providerPromise = EthereumProvider.init({
      projectId: cfg.walletConnectProjectId,
      optionalChains: [97], // BNB Smart Chain Testnet only
      rpcMap: { 97: cfg.rpcUrl },
      showQrModal: true,
      // EIP-712 decryption permit + tx sending + chain switch must be
      // in the session namespace or the wallet rejects those requests.
      optionalMethods: [
        "eth_sendTransaction",
        "eth_signTypedData_v4",
        "personal_sign",
        "wallet_switchEthereumChain",
        "wallet_addEthereumChain",
      ],
      metadata: {
        name: "Sealed Giving",
        description: "Confidential zakat / tithe proof on BNB Chain testnet with Zama FHE",
        url: "https://gojackzi.github.io/sealed-giving/",
        icons: [],
      },
    }).catch((e) => { providerPromise = null; throw e; });
  }
  return providerPromise;
}
