# Sealed Giving — research notes (phase 1, 2026-12-17)

All claims verified against official Zama docs / installed packages today.
Season 5 notes (0.11.1, ZamaEthereumConfig, Sepolia) are superseded for BSC.

## Sources

| Source | What was taken |
|---|---|
| https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain | Season 6 rules, prizes, deadline 15 Jan 2027, submission needs, judging criteria, resource links |
| https://docs.zama.org/protocol/solidity-guides/hardhat/installation.md | Current stack: Hardhat 3, `@fhevm/hardhat-plugin-v3@^0.14.1`, `@fhevm/sdk@^0.14.9`, `@fhevm/solidity@^0.14.9`, viem, Node ≥22.23.4 |
| https://docs.zama.org/protocol/solidity-guides/hardhat/tutorial/first-contract.md | `ZamaMultiChainConfig`; also `ZamaEthereumConfig`, `ZamaBscConfig`, `ZamaPolygonConfig` in `@fhevm/solidity/config/ZamaConfig.sol` |
| https://docs.zama.org/protocol/solidity-guides/hardhat/tutorial/first-test.md | Test API: `network.create()`, `fhevm.helpers.encryptUint32/decryptUint32`, viem deploy |
| https://docs.zama.org/protocol/solidity-guides/foundry/reference/chains-and-rpc | BSC testnet chainId 97, testnet relayer https://relayer.testnet.zama.org, core addresses |
| https://docs.zama.org/protocol/addresses/testnet/apps.md | BSC testnet wrappers registry + cUSDCMock/underlying |
| https://docs.zama.org/protocol/addresses/testnet/core.md | BSC testnet core contract addresses |
| Installed `@fhevm/solidity@0.14.9` `lib/FHE.sol` + `config/ZamaConfig.sol` | Signatures: `mul/div/ge/select/asEuint64/fromExternal/allow/allowThis/makePubliclyDecryptable(ebool)`; `ZamaBscConfig` = chainId 56 + 97, `ZamaMultiChainConfig` adds local 31337 |
| Installed `@fhevm/hardhat-plugin-v3@0.14.1` types | `encryptUint64`, `decryptUint64`, `decryptPublicBool` helpers |

## Pinned versions (installed exact)

hardhat 3.25.0 · @fhevm/solidity 0.14.9 · @fhevm/hardhat-plugin-v3 0.14.1 ·
@fhevm/sdk 0.14.9 · viem 2.58.14 · @nomicfoundation/hardhat-toolbox-viem 5.0.7 ·
@nomicfoundation/hardhat-ignition 3.1.11 · typescript 7.0.2 · Node 24.22.1 · solc 0.8.27

Note: docs warn `latest` tags of `@fhevm/sdk`/`@fhevm/solidity` still point to 0.13 —
keep the `^0.14` line. This build pins exact 0.14.x.

## BSC testnet addresses (official docs, above)

- ChainId 97, relayer https://relayer.testnet.zama.org
- Wrappers registry `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`
- cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`,
  underlying USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`
- ACL `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`
- FHEVMExecutor `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`
- InputVerifier `0xDd378841F0125656b97818d9d371e1027Df4c424`
- KMSVerifier `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`
- ProtocolConfig `0xC320dd3d4e15D8E4c20dff42fE09Aa936A88b3ED`

BscScan testnet page fetch returned 403 in this environment, so addresses are
docs-verified, not explorer-verified. Re-check on explorer at deploy time.
Public RPC in config (`data-seed-prebsc-1-s1.binance.org:8545`) is the standard
BSC testnet seed node; override via `BSC_TESTNET_RPC_URL` if throttled — it was
not exercised in phase 1 (no deploy, no network calls to chain).

## Verification (phase 1, local only — nothing deployed)

- `npx hardhat build`: compiled 1 Solidity file, solc 0.8.27, cancun.
- `npx hardhat test`: **11 passing** (see test file for coverage list).
- Frontend: static, demo mode labelled; wallet connect switches/adds BSC testnet.
  Live encryption/decryption paths NOT tested — need deployed contract (phase 2).
