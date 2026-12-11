// Copies contract/handover-contract.js into each site's lib/ (each site deploys from its own
// folder). tools/check-site.mjs fails when a copy differs. Run: node tools/sync-contract.mjs
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const site of ["client-desk", "outgoing-provider", "incoming-provider"]) {
  mkdirSync(path.join(root, "sites", site, "lib"), { recursive: true });
  copyFileSync(path.join(root, "contract", "handover-contract.js"), path.join(root, "sites", site, "lib", "handover-contract.js"));
}
console.log("contract copied to sites/*/lib/handover-contract.js");
