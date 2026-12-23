import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";

// Sealed Giving v3 — local cleartext/mock FHE tests (Hardhat network 31337).
// Amounts are token base units (6 decimals); U = 1 whole unit.
// Nisab for tests: 5,000 whole units. Payments move MockConfidentialToken
// (ERC-7984 semantics) from giver to treasury (carol).
const U = 1000000n;
const NISAB = 5000n * U;
const ZAKAT = 0;
const TITHE = 1;

void describe("SealedGiving", async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const [alice, bob, carol] = await viem.getWalletClients();

  async function deploy() {
    const token = await viem.deployContract("MockConfidentialToken", []);
    const contract = await viem.deployContract("SealedGiving", [NISAB, token.address, carol.account.address]);
    // Fund alice + bob with 100,000 whole units; approve SealedGiving as
    // operator for 1 hour (the app uses a short expiry, then revokes).
    const until = BigInt(Math.floor(Date.now() / 1000) + 3600);
    for (const user of [alice, bob]) {
      await token.write.mint([user.account.address, 100000n * U]);
      const asUser = await viem.getContractAt("MockConfidentialToken", token.address, { client: { wallet: user } });
      await asUser.write.setOperator([contract.address, until]);
    }
    return Object.assign(contract, { token });
  }

  async function tokenBalance(contract: Awaited<ReturnType<typeof deploy>>, who: typeof alice) {
    const handle = await contract.token.read.confidentialBalanceOf([who.account.address]);
    return fhevm.helpers.decryptUint64({
      euint64: handle,
      contractAddress: contract.token.address,
      userAddress: who.account.address,
    });
  }

  async function declare(
    contract: Awaited<ReturnType<typeof deploy>>,
    mode: number,
    period: string,
    base: bigint,
    user = alice,
  ) {
    const enc = await fhevm.helpers.encryptUint64({
      value: base,
      contractAddress: contract.address,
      userAddress: user.account.address,
    });
    const asUser = await viem.getContractAt("SealedGiving", contract.address, { client: { wallet: user } });
    await asUser.write.declare([mode, period, enc.externalEuint64, enc.inputProof]);
    return contract.read.totalReceipts();
  }

  async function pay(
    contract: Awaited<ReturnType<typeof deploy>>,
    receiptId: bigint,
    amount: bigint,
    user = alice,
  ) {
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: contract.address,
      userAddress: user.account.address,
    });
    const asUser = await viem.getContractAt("SealedGiving", contract.address, { client: { wallet: user } });
    await asUser.write.pay([receiptId, enc.externalEuint64, enc.inputProof]);
  }

  async function receipt(contract: Awaited<ReturnType<typeof deploy>>, id: bigint) {
    const r = await contract.read.getReceipt([id]);
    return {
      owner: r[0],
      mode: r[1],
      period: r[2],
      declaredAt: r[3],
      lastPaidAt: r[4],
      encryptedBase: r[5],
      encryptedDue: r[6],
      encryptedPaid: r[7],
      fulfilled: r[8],
    };
  }

  async function dueOf(contract: Awaited<ReturnType<typeof deploy>>, id: bigint, user = alice) {
    const r = await receipt(contract, id);
    return fhevm.helpers.decryptUint64({
      euint64: r.encryptedDue,
      contractAddress: contract.address,
      userAddress: user.account.address,
    });
  }

  async function fulfilledOf(contract: Awaited<ReturnType<typeof deploy>>, id: bigint) {
    const r = await receipt(contract, id);
    // Public decryption: no permit, anyone may read the boolean.
    return fhevm.helpers.decryptPublicBool({ ebool: r.fulfilled, contractAddress: contract.address });
  }

  void it("zakat above nisab: due is 2.5% of wealth", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 40000n * U);
    assert.equal(await dueOf(c, id), 1000n * U);
    assert.equal(await fulfilledOf(c, id), false);
  });

  void it("zakat below nisab: due is zero and receipt is fulfilled with no payment", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 4999n * U);
    assert.equal(await dueOf(c, id), 0n);
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("zakat exactly at nisab: due applies", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 5000n * U);
    assert.equal(await dueOf(c, id), 125n * U);
  });

  void it("tithe: due is 10% of income", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n * U);
    assert.equal(await dueOf(c, id), 300n * U);
  });

  void it("exact payment fulfils the receipt", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n * U);
    await pay(c, id, 300n * U);
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("CHEAT DEMO: underpayment does NOT fulfil, top-up then does", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 40000n * U); // due 1000
    await pay(c, id, 999n * U); // one unit short
    assert.equal(await fulfilledOf(c, id), false);
    await pay(c, id, 1n * U); // top up the missing unit
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("overpayment fulfils", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n * U);
    await pay(c, id, 500n * U);
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("receipt public view carries no plaintext amounts", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 40000n * U);
    await pay(c, id, 1000n * U);
    const r = await receipt(c, id);
    assert.equal(r.owner.toLowerCase(), alice.account.address.toLowerCase());
    assert.equal(r.mode, ZAKAT);
    assert.equal(r.period, "1447H");
    // Handles are 32-byte ciphertext references, never the amounts.
    for (const h of [r.encryptedBase, r.encryptedDue, r.encryptedPaid]) {
      assert.match(h, /^0x[0-9a-fA-F]{64}$/);
      assert.notEqual(BigInt(h), 40000n * U);
      assert.notEqual(BigInt(h), 1000n * U);
    }
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("only the owner can decrypt due/paid; a stranger is refused", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n * U);
    await pay(c, id, 300n * U);
    const r = await receipt(c, id);
    // Owner succeeds.
    assert.equal(
      await fhevm.helpers.decryptUint64({
        euint64: r.encryptedPaid,
        contractAddress: c.address,
        userAddress: alice.account.address,
      }),
      300n * U,
    );
    // Bob has no ACL grant on alice's amounts.
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: r.encryptedDue,
        contractAddress: c.address,
        userAddress: bob.account.address,
      }),
    );
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: r.encryptedBase,
        contractAddress: c.address,
        userAddress: bob.account.address,
      }),
    );
  });

  void it("a stranger cannot pay into someone else's receipt", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n * U);
    await assert.rejects(pay(c, id, 300n * U, bob));
    assert.equal(await fulfilledOf(c, id), false);
  });

  void it("owner grants view: viewer can decrypt due/paid, incl. after top-up", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 40000n * U); // due 1000
    await pay(c, id, 999n * U);
    // Before grant, bob is refused.
    let r = await receipt(c, id);
    await assert.rejects(
      fhevm.helpers.decryptUint64({ euint64: r.encryptedDue, contractAddress: c.address, userAddress: bob.account.address }),
    );
    await c.write.grantView([id, bob.account.address]);
    assert.equal(await c.read.isViewer([id, bob.account.address]), true);
    r = await receipt(c, id);
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: r.encryptedDue, contractAddress: c.address, userAddress: bob.account.address }),
      1000n * U,
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: r.encryptedPaid, contractAddress: c.address, userAddress: bob.account.address }),
      999n * U,
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: r.encryptedBase, contractAddress: c.address, userAddress: bob.account.address }),
      40000n * U,
    );
    // Top-up creates new paid handle; granted viewer keeps access.
    await pay(c, id, 1n * U);
    r = await receipt(c, id);
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: r.encryptedPaid, contractAddress: c.address, userAddress: bob.account.address }),
      1000n * U,
    );
    // Ungranted carol still refused.
    await assert.rejects(
      fhevm.helpers.decryptUint64({ euint64: r.encryptedDue, contractAddress: c.address, userAddress: carol.account.address }),
    );
  });

  void it("stranger cannot grant view; zero viewer reverts", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n * U);
    const asBob = await viem.getContractAt("SealedGiving", c.address, { client: { wallet: bob } });
    await assert.rejects(asBob.write.grantView([id, bob.account.address]));
    await assert.rejects(c.write.grantView([id, "0x0000000000000000000000000000000000000000"]));
    await assert.rejects(c.write.grantView([999n * U, bob.account.address]));
  });

  void it("v3: payment actually moves tokens giver -> treasury", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 40000n * U); // due 1000
    const aliceBefore = await tokenBalance(c, alice);
    await pay(c, id, 999n * U);
    assert.equal(await fulfilledOf(c, id), false);
    assert.equal(await tokenBalance(c, alice), aliceBefore - 999n * U);
    assert.equal(await tokenBalance(c, carol), 999n * U); // treasury received
    await pay(c, id, 1n * U);
    assert.equal(await fulfilledOf(c, id), true);
    assert.equal(await tokenBalance(c, carol), 1000n * U);
  });

  void it("v3: unfunded payment transfers 0 and cannot fulfil (no fake pay)", async function () {
    const c = await deploy();
    // Drain alice: declare huge, pay almost everything is complex; instead
    // use bob-funded check via a fresh receipt where amount > balance.
    const id = await declare(c, TITHE, "2026-12", 3000n * U); // due 300
    await pay(c, id, 200000n * U); // > alice balance 100,000 -> transfers 0
    assert.equal(await fulfilledOf(c, id), false);
    const r = await receipt(c, id);
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: r.encryptedPaid, contractAddress: c.address, userAddress: alice.account.address }),
      0n,
    );
    assert.equal(await tokenBalance(c, carol), 0n);
    // A funded exact payment still fulfils afterwards.
    await pay(c, id, 300n * U);
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("v3: pay without operator approval reverts", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n * U);
    // Revoke operator (until in the past), like the app does after paying.
    const asAlice = await viem.getContractAt("MockConfidentialToken", c.token.address, { client: { wallet: alice } });
    await asAlice.write.setOperator([c.address, 0n]);
    assert.equal(await c.token.read.isOperator([alice.account.address, c.address]), false);
    await assert.rejects(pay(c, id, 300n * U));
    assert.equal(await fulfilledOf(c, id), false);
  });

  void it("unknown receipt reverts", async function () {
    const c = await deploy();
    await assert.rejects(c.read.getReceipt([999n * U]));
  });
});
