// Offline Handover Receipt verifier (the kit's verifyReceipt with the client desk's pinned keys).
//
//   node tools/verify-receipt.mjs receipt.json
//
// Prints one line per check and exits 0 when the receipt is valid, 1 when any check fails, 2 when
// the file cannot be read. No network: the pins are the ones the client desk ships.
import { readFileSync } from "node:fs";
import { verifyReceipt } from "../contract/handover-kit.js";
import { RECEIPT_PINS } from "../sites/client-desk/lib/pinned-keys.js";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node tools/verify-receipt.mjs <receipt.json>");
  process.exit(2);
}
let receipt;
try {
  receipt = JSON.parse(readFileSync(file, "utf8"));
} catch (error) {
  console.error(`Cannot read ${file} as JSON: ${error.message}`);
  process.exit(2);
}
const { ok, checks } = await verifyReceipt(receipt, RECEIPT_PINS);
for (const entry of checks) {
  console.log(`${entry.ok ? "PASS" : "FAIL"} ${entry.check}: ${entry.reason}`);
}
console.log(ok ? `VALID: ${receipt.handoverId}, ${checks.length} checks passed.` : `INVALID: ${checks.filter((entry) => !entry.ok).length} of ${checks.length} checks failed.`);
process.exit(ok ? 0 : 1);
