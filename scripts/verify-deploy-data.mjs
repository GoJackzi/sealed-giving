// Verifies deploy.html's manual calldata encoding equals viem's
// encodeDeployData for SealedGiving(uint64 nisab = 5000).
//   node scripts/verify-deploy-data.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeDeployData } from "viem";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const artifact = JSON.parse(
  readFileSync(join(root, "artifacts/contracts/SealedGiving.sol/SealedGiving.json"), "utf8")
);
const NISAB = 5000;

// Exactly what deploy.html does in the browser:
const manual = artifact.bytecode + NISAB.toString(16).padStart(64, "0");

// Reference encoding:
const reference = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: [BigInt(NISAB)] });

// And what is actually embedded in the generated page:
const page = readFileSync(join(root, "frontend/deploy.html"), "utf8");
const embedded = page.match(/var BYTECODE = "(0x[0-9a-fA-F]+)";/)?.[1];
const pageNisab = Number(page.match(/var NISAB = (\d+);/)?.[1]);

console.log("bytecode bytes:", (artifact.bytecode.length - 2) / 2);
console.log("manual == viem encodeDeployData:", manual.toLowerCase() === reference.toLowerCase());
console.log("embedded bytecode == artifact bytecode:", embedded?.toLowerCase() === artifact.bytecode.toLowerCase());
console.log("page NISAB:", pageNisab);
console.log("deploy data tail (constructor word):", manual.slice(-64));
if (manual.toLowerCase() !== reference.toLowerCase() || embedded?.toLowerCase() !== artifact.bytecode.toLowerCase() || pageNisab !== NISAB) {
  console.error("MISMATCH — do not use deploy.html");
  process.exit(1);
}
console.log("OK: deploy calldata encoding verified");
