// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";

/// @notice Minimal ERC-7984 surface SealedGiving needs. Full standard:
/// OpenZeppelin confidential-contracts IERC7984. The deployed cUSDCMock on
/// BSC testnet (0xbD875FBC6048461f703691793049Da082CeF9e78) implements it
/// (supportsInterface(0x4958f2a4) == true, verified on-chain 2026-12-23).
interface IERC7984Minimal {
    function confidentialBalanceOf(address account) external view returns (euint64);
    function isOperator(address holder, address spender) external view returns (bool);
    function setOperator(address operator, uint48 until) external;
    /// @notice Transfers `amount` from `from` to `to`; caller must be `from`
    /// or an operator for `from`. Returns the amount ACTUALLY transferred:
    /// on insufficient balance ERC-7984 transfers 0 (it does not revert and
    /// does not partially fill), so callers must account the return value,
    /// never the requested amount.
    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64 transferred);
}
