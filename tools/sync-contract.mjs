// Copies contract/handover-contract.js and contract/handover-kit.js into each site's lib/ (each site deploys from its own
// folder). tools/check-site.mjs fails when a copy differs. Run: node tools/sync-contract.mjs
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const site of ["client-desk", "outgoing-provider", "incoming-provider"]) {
  mkdirSync(path.join(root, "sites", site, "lib"), { recursive: true });
  for (const file of ["handover-contract.js", "handover-kit.js"]) {
    copyFileSync(path.join(root, "contract", file), path.join(root, "sites", site, "lib", file));
  }
}
console.log("contract and kit copied to sites/*/lib/");
