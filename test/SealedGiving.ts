import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";

// Sealed Giving — local cleartext/mock FHE tests (Hardhat network 31337).
// Nisab for tests: 5,000 whole units.
const NISAB = 5000n;
const ZAKAT = 0;
const TITHE = 1;

void describe("SealedGiving", async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const [alice, bob, carol] = await viem.getWalletClients();

  async function deploy() {
    return viem.deployContract("SealedGiving", [NISAB]);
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
    const id = await declare(c, ZAKAT, "1447H", 40000n);
    assert.equal(await dueOf(c, id), 1000n);
    assert.equal(await fulfilledOf(c, id), false);
  });

  void it("zakat below nisab: due is zero and receipt is fulfilled with no payment", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 4999n);
    assert.equal(await dueOf(c, id), 0n);
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("zakat exactly at nisab: due applies", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 5000n);
    assert.equal(await dueOf(c, id), 125n);
  });

  void it("tithe: due is 10% of income", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n);
    assert.equal(await dueOf(c, id), 300n);
  });

  void it("exact payment fulfils the receipt", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n);
    await pay(c, id, 300n);
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("CHEAT DEMO: underpayment does NOT fulfil, top-up then does", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 40000n); // due 1000
    await pay(c, id, 999n); // one unit short
    assert.equal(await fulfilledOf(c, id), false);
    await pay(c, id, 1n); // top up the missing unit
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("overpayment fulfils", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n);
    await pay(c, id, 500n);
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("receipt public view carries no plaintext amounts", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 40000n);
    await pay(c, id, 1000n);
    const r = await receipt(c, id);
    assert.equal(r.owner.toLowerCase(), alice.account.address.toLowerCase());
    assert.equal(r.mode, ZAKAT);
    assert.equal(r.period, "1447H");
    // Handles are 32-byte ciphertext references, never the amounts.
    for (const h of [r.encryptedBase, r.encryptedDue, r.encryptedPaid]) {
      assert.match(h, /^0x[0-9a-fA-F]{64}$/);
      assert.notEqual(BigInt(h), 40000n);
      assert.notEqual(BigInt(h), 1000n);
    }
    assert.equal(await fulfilledOf(c, id), true);
  });

  void it("only the owner can decrypt due/paid; a stranger is refused", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n);
    await pay(c, id, 300n);
    const r = await receipt(c, id);
    // Owner succeeds.
    assert.equal(
      await fhevm.helpers.decryptUint64({
        euint64: r.encryptedPaid,
        contractAddress: c.address,
        userAddress: alice.account.address,
      }),
      300n,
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
    const id = await declare(c, TITHE, "2026-12", 3000n);
    await assert.rejects(pay(c, id, 300n, bob));
    assert.equal(await fulfilledOf(c, id), false);
  });

  void it("owner grants view: viewer can decrypt due/paid, incl. after top-up", async function () {
    const c = await deploy();
    const id = await declare(c, ZAKAT, "1447H", 40000n); // due 1000
    await pay(c, id, 999n);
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
      1000n,
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: r.encryptedPaid, contractAddress: c.address, userAddress: bob.account.address }),
      999n,
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: r.encryptedBase, contractAddress: c.address, userAddress: bob.account.address }),
      40000n,
    );
    // Top-up creates new paid handle; granted viewer keeps access.
    await pay(c, id, 1n);
    r = await receipt(c, id);
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: r.encryptedPaid, contractAddress: c.address, userAddress: bob.account.address }),
      1000n,
    );
    // Ungranted carol still refused.
    await assert.rejects(
      fhevm.helpers.decryptUint64({ euint64: r.encryptedDue, contractAddress: c.address, userAddress: carol.account.address }),
    );
  });

  void it("stranger cannot grant view; zero viewer reverts", async function () {
    const c = await deploy();
    const id = await declare(c, TITHE, "2026-12", 3000n);
    const asBob = await viem.getContractAt("SealedGiving", c.address, { client: { wallet: bob } });
    await assert.rejects(asBob.write.grantView([id, bob.account.address]));
    await assert.rejects(c.write.grantView([id, "0x0000000000000000000000000000000000000000"]));
    await assert.rejects(c.write.grantView([999n, bob.account.address]));
  });

  void it("unknown receipt reverts", async function () {
    const c = await deploy();
    await assert.rejects(c.read.getReceipt([999n]));
  });
});
