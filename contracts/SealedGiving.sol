// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984Minimal} from "./interfaces/IERC7984Minimal.sol";

/// @title Sealed Giving — confidential zakat / tithe proof
/// @notice Prove you gave what was due, without revealing your wealth or income.
///
/// Two modes:
///   - Zakat: due = 2.5% of declared zakatable wealth, only if the wealth
///     reaches the public nisab threshold; below nisab the due is zero.
///   - Tithe: due = 10% of declared income.
///
/// Flow:
///   1. declare(mode, period, encryptedBase, proof)
///      The base (wealth or income) is encrypted client-side. The contract
///      computes the encrypted amount due on ciphertext. Only the declarer
///      can decrypt their own base and due (ACL).
///   2. pay(receiptId, encryptedAmount, proof)  — repeatable (top-ups add up)
///      Actually moves confidential tokens (ERC-7984 cUSDCMock on BSC
///      testnet) from the giver to the treasury via
///      confidentialTransferFrom, and adds the amount ACTUALLY transferred
///      (the token returns 0 on insufficient balance) to the receipt. The
///      giver must first setOperator(this contract, until) on the token —
///      a time-bounded operator approval they can let expire / revoke by
///      setting until in the past. Recomputes, entirely on ciphertext,
///      whether total paid >= due.
///   3. The receipt is public: owner, mode, period, timestamps, and a
///      `fulfilled` boolean that anyone may decrypt. The base, the due and
///      the paid amounts are NEVER publicly decryptable — only the owner
///      holds ACL rights to them, unless the owner explicitly grants view
///      access to a specific address via grantView (e.g. a zakat authority
///      or auditor). FHE ACL grants in fhevm-solidity 0.14.9 have no
///      revoke/disallow: a view grant is PERMANENT for that receipt,
///      including amounts after future top-up payments. Grant carefully.
///
/// Honesty boundary (also in the docs):
///   - v3: `pay` moves real cUSDCMock (ERC-7984 wrapper, BSC testnet
///     0xbD875FBC6048461f703691793049Da082CeF9e78) from giver to the fixed
///     treasury set at deploy. cUSDCMock is a TESTNET MOCK (underlying
///     USDCMock has a public mint) — no real money moves.
///   - FHE proves the maths on the numbers submitted. It cannot prove the
///     declared wealth/income is complete or true.
///   - Nisab/haul and tithe rules are simplified for the demo. This is not a
///     fatwa and not financial advice.
///
/// Amounts are token base units (6 decimals) in euint64. The frontend caps
/// inputs well below the point where base * 25 could overflow euint64.
contract SealedGiving is ZamaMultiChainConfig {
    enum Mode {
        Zakat,
        Tithe
    }

    struct Receipt {
        address owner;
        Mode mode;
        string period; // e.g. "1447H" or "2026-12" — public label chosen by the user
        uint64 declaredAt;
        uint64 lastPaidAt; // 0 until first payment
        euint64 encryptedBase; // wealth / income — owner-only decryption
        euint64 encryptedDue; // owner-only decryption
        euint64 encryptedPaid; // cumulative — owner-only decryption
        ebool fulfilled; // publicly decryptable: the whole point of the receipt
        bool exists;
    }

    /// @notice Public nisab threshold, in whole units. Set at deploy time so
    ///         it can track the gold/silver price the operator chooses.
    uint64 public immutable nisab;
    /// @notice ERC-7984 confidential token payments move in (cUSDCMock).
    IERC7984Minimal public immutable paymentToken;
    /// @notice Fixed recipient of every payment (demo treasury / charity).
    address public immutable treasury;

    uint256 public nextReceiptId = 1;
    uint256 public totalReceipts;

    mapping(uint256 => Receipt) private _receipts;
    /// @notice Addresses the owner has granted permanent view access to.
    mapping(uint256 => address[]) private _viewers;
    mapping(uint256 => mapping(address => bool)) private _isViewer;

    event Declared(uint256 indexed receiptId, address indexed owner, Mode mode, string period, uint64 declaredAt);
    /// @notice Emitted on every payment/top-up. Carries NO amounts — only the
    ///         publicly-decryptable fulfilled handle.
    event Paid(uint256 indexed receiptId, address indexed owner, bytes32 fulfilledHandle, uint64 paidAt);
    /// @notice Owner granted a viewer permanent decrypt access to the
    ///         receipt amounts. Carries no amounts.
    event ViewGranted(uint256 indexed receiptId, address indexed viewer);

    error ReceiptNotFound();
    error NotReceiptOwner();
    error EmptyPeriod();
    error ZeroViewer();
    error ZeroAddress();

    constructor(uint64 nisab_, address paymentToken_, address treasury_) {
        if (paymentToken_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        nisab = nisab_;
        paymentToken = IERC7984Minimal(paymentToken_);
        treasury = treasury_;
    }

    /// @notice Declare encrypted wealth (zakat) or income (tithe) for a period.
    /// @return receiptId id of the new receipt
    function declare(
        Mode mode,
        string calldata period,
        externalEuint64 encryptedBase,
        bytes calldata inputProof
    ) external returns (uint256 receiptId) {
        if (bytes(period).length == 0) revert EmptyPeriod();

        euint64 base = FHE.fromExternal(encryptedBase, inputProof);
        euint64 due = _computeDue(mode, base);

        receiptId = nextReceiptId++;
        totalReceipts++;

        Receipt storage r = _receipts[receiptId];
        r.owner = msg.sender;
        r.mode = mode;
        r.period = period;
        r.declaredAt = uint64(block.timestamp);
        r.encryptedBase = base;
        r.encryptedDue = due;
        r.encryptedPaid = FHE.asEuint64(0);
        r.exists = true;

        // fulfilled starts as (0 >= due) — true only when due is zero
        // (e.g. zakat below nisab). Computed on ciphertext, then made
        // publicly decryptable: the boolean is the receipt, amounts are not.
        r.fulfilled = FHE.ge(r.encryptedPaid, due);
        FHE.makePubliclyDecryptable(r.fulfilled);

        _allowOwner(r);
        emit Declared(receiptId, msg.sender, mode, period, r.declaredAt);
    }

    /// @notice Pay toward a receipt in confidential tokens. Repeatable:
    ///         top-ups accumulate, so an underpayment can be corrected.
    /// @dev Moves tokens giver -> treasury via ERC-7984
    ///      confidentialTransferFrom (giver must have setOperator(this
    ///      contract) on the token first; the app does this with a short
    ///      expiry and revokes after). Only the amount ACTUALLY transferred
    ///      counts: insufficient confidential balance transfers 0, so a
    ///      receipt can never be fulfilled by an unfunded "payment".
    function pay(uint256 receiptId, externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        Receipt storage r = _receipts[receiptId];
        if (!r.exists) revert ReceiptNotFound();
        if (r.owner != msg.sender) revert NotReceiptOwner();

        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allowTransient(amount, address(paymentToken));
        euint64 transferred = paymentToken.confidentialTransferFrom(msg.sender, treasury, amount);
        r.encryptedPaid = FHE.add(r.encryptedPaid, transferred);
        r.lastPaidAt = uint64(block.timestamp);

        // The cheat check: paid >= due, evaluated entirely on ciphertext.
        // Paying less than due can never flip this to true.
        r.fulfilled = FHE.ge(r.encryptedPaid, r.encryptedDue);
        FHE.makePubliclyDecryptable(r.fulfilled);

        _allowOwner(r);
        _allowViewers(receiptId, r);
        emit Paid(receiptId, msg.sender, ebool.unwrap(r.fulfilled), r.lastPaidAt);
    }

    /// @notice Grant a specific address (e.g. zakat authority / auditor)
    ///         decrypt access to this receipt's base, due and paid amounts.
    /// @dev Only the receipt owner may grant. WARNING: FHE ACL in
    ///      fhevm-solidity 0.14.9 provides allow/allowTransient but no
    ///      revoke — this grant is PERMANENT and cannot be undone, and it
    ///      also covers the paid amount after future top-ups (viewers are
    ///      re-allowed on new handles in pay). The viewer decrypts with
    ///      their own wallet EIP-712 permit; amounts never become public.
    function grantView(uint256 receiptId, address viewer) external {
        Receipt storage r = _receipts[receiptId];
        if (!r.exists) revert ReceiptNotFound();
        if (r.owner != msg.sender) revert NotReceiptOwner();
        if (viewer == address(0)) revert ZeroViewer();
        if (!_isViewer[receiptId][viewer]) {
            _isViewer[receiptId][viewer] = true;
            _viewers[receiptId].push(viewer);
        }
        _allowViewer(r, viewer);
        emit ViewGranted(receiptId, viewer);
    }

    /// @notice Whether an address holds owner-granted view access.
    function isViewer(uint256 receiptId, address viewer) external view returns (bool) {
        return _isViewer[receiptId][viewer];
    }

    /// @notice Public receipt view. Amounts are ciphertext handles only;
    ///         `fulfilled` is the one value anyone may decrypt.
    function getReceipt(
        uint256 receiptId
    )
        external
        view
        returns (
            address owner,
            Mode mode,
            string memory period,
            uint64 declaredAt,
            uint64 lastPaidAt,
            euint64 encryptedBase,
            euint64 encryptedDue,
            euint64 encryptedPaid,
            ebool fulfilled
        )
    {
        Receipt storage r = _receipts[receiptId];
        if (!r.exists) revert ReceiptNotFound();
        return (
            r.owner,
            r.mode,
            r.period,
            r.declaredAt,
            r.lastPaidAt,
            r.encryptedBase,
            r.encryptedDue,
            r.encryptedPaid,
            r.fulfilled
        );
    }

    /// @dev Zakat: 2.5% (= *25/1000) of wealth at/above nisab, else 0.
    ///      Tithe: 10% (= /10) of income. Integer division floors, so the due
    ///      is never rounded up against the giver.
    function _computeDue(Mode mode, euint64 base) internal returns (euint64) {
        if (mode == Mode.Tithe) {
            return FHE.div(base, 10);
        }
        ebool atOrAboveNisab = FHE.ge(base, nisab);
        euint64 zakatDue = FHE.div(FHE.mul(base, uint64(25)), 1000);
        return FHE.select(atOrAboveNisab, zakatDue, FHE.asEuint64(0));
    }

    function _allowViewer(Receipt storage r, address viewer) internal {
        FHE.allow(r.encryptedBase, viewer);
        FHE.allow(r.encryptedDue, viewer);
        FHE.allow(r.encryptedPaid, viewer);
    }

    function _allowViewers(uint256 receiptId, Receipt storage r) internal {
        address[] storage viewers = _viewers[receiptId];
        for (uint256 i = 0; i < viewers.length; i++) {
            _allowViewer(r, viewers[i]);
        }
    }

    /// @dev ACL: contract keeps compute rights; owner may decrypt
    ///      base/due/paid, plus any viewer the owner granted via grantView.
    function _allowOwner(Receipt storage r) internal {
        FHE.allowThis(r.encryptedBase);
        FHE.allow(r.encryptedBase, r.owner);
        FHE.allowThis(r.encryptedDue);
        FHE.allow(r.encryptedDue, r.owner);
        FHE.allowThis(r.encryptedPaid);
        FHE.allow(r.encryptedPaid, r.owner);
        FHE.allowThis(r.fulfilled);
    }
}
