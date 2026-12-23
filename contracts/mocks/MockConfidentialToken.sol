// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984Minimal} from "../interfaces/IERC7984Minimal.sol";

/// @notice TEST-ONLY mock of ERC-7984 semantics for local Hardhat tests:
/// encrypted balances, time-bounded operators, and all-or-nothing transfers
/// (insufficient balance => transferred = 0, no revert), mirroring
/// OpenZeppelin confidential-contracts ERC7984._update. The live v3 deploy
/// uses the real Zama cUSDCMock wrapper on BSC testnet, not this mock.
contract MockConfidentialToken is ZamaMultiChainConfig, IERC7984Minimal {
    mapping(address => euint64) private _balances;
    mapping(address => mapping(address => uint48)) private _operators;

    event ConfidentialTransfer(address indexed from, address indexed to, euint64 amount);
    event OperatorSet(address indexed holder, address indexed operator, uint48 until);

    error NotOperator();

    /// @notice Test faucet: mint a plaintext amount (local tests only).
    function mint(address to, uint64 amount) external {
        euint64 bal = FHE.isInitialized(_balances[to])
            ? FHE.add(_balances[to], FHE.asEuint64(amount))
            : FHE.asEuint64(amount);
        _balances[to] = bal;
        FHE.allowThis(bal);
        FHE.allow(bal, to);
    }

    function confidentialBalanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }

    function isOperator(address holder, address spender) public view returns (bool) {
        return _operators[holder][spender] >= block.timestamp;
    }

    function setOperator(address operator, uint48 until) external {
        _operators[msg.sender][operator] = until;
        emit OperatorSet(msg.sender, operator, until);
    }

    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64 transferred) {
        if (msg.sender != from && !isOperator(from, msg.sender)) revert NotOperator();
        euint64 fromBal = FHE.isInitialized(_balances[from]) ? _balances[from] : FHE.asEuint64(0);
        ebool enough = FHE.ge(fromBal, amount);
        transferred = FHE.select(enough, amount, FHE.asEuint64(0));

        euint64 newFrom = FHE.sub(fromBal, transferred);
        _balances[from] = newFrom;
        FHE.allowThis(newFrom);
        FHE.allow(newFrom, from);

        euint64 toBal = FHE.isInitialized(_balances[to]) ? _balances[to] : FHE.asEuint64(0);
        euint64 newTo = FHE.add(toBal, transferred);
        _balances[to] = newTo;
        FHE.allowThis(newTo);
        FHE.allow(newTo, to);

        FHE.allow(transferred, from);
        FHE.allow(transferred, to);
        FHE.allowThis(transferred);
        FHE.allowTransient(transferred, msg.sender);
        emit ConfidentialTransfer(from, to, transferred);
    }
}
