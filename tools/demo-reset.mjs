// One-command demo reset. Steps:
//   1. Runs tools/demo-check.mjs (in memory, no credentials). Stops if it fails.
//   2. Clears the outgoing provider's Blob store: every blob, including leftover diagnostic
//      requests, then writes the clean state (no requests). Destructive for that store.
//   3. Incoming provider: nothing to clear. Its drill keeps no state (a fresh in-memory
//      database per request) and its stored runs are code. Said so in the output.
//
// Credentials: the Blob store is reached with BLOB_STORE_ID plus the OIDC token from
// `vercel env pull`, or with BLOB_READ_WRITE_TOKEN. Put them only in the gitignored
// sites/outgoing-provider/.env.local (names in .env.example). Without them, step 2 resets
// the in-memory state only, which is the local run.
//
// Run from the project root:
//   node --env-file-if-exists=sites/outgoing-provider/.env.local tools/demo-reset.mjs
// The values are never printed.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { listRequests, resetStore } from "../sites/outgoing-provider/lib/runbook-store.js";

const check = spawnSync(process.execPath, [fileURLToPath(new URL("./demo-check.mjs", import.meta.url))], { stdio: "inherit" });
if (check.status !== 0) {
  console.error("Reset stopped: the demo check failed. Fix it before resetting.");
  process.exit(1);
}

const hasCredentials = Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
console.log(hasCredentials
  ? "Target: outgoing provider Blob store (handover-outgoing-state), object handover-outgoing/state.json. Every blob in it is deleted."
  : "No Blob credentials in the environment: resetting the in-memory state only (local run).");

const before = await listRequests();
console.log(`Requests before reset: ${before.length}${before.length ? ` (${before.map((request) => request.reference).join(", ")})` : ""}`);

const result = await resetStore();
const after = await listRequests();
console.log(`Reset done (${result.mode}): ${result.deleted} blob(s) deleted. Requests after reset: ${after.length}.`);
console.log("Incoming provider: stateless (drill database is in memory per request; no store), nothing to reset.");
console.log("Client desk: each visitor's case is in their browser's localStorage; the page's Start over clears it.");

// Public check (only after a real Blob reset): the deployed outgoing provider must answer the clean
// demo state: no requests, R-07 served at version 1 only, version 2 refused without a reference.
if (hasCredentials) {
  const provider = new URL(process.env.PROVIDER_URL ?? "https://handover-outgoing-provider.vercel.app/");
  const getJson = async (path) => {
    const response = await fetch(new URL(path, provider));
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const requests = await getJson("/api/requests");
  const runbook = await getJson("/api/runbook");
  const v1 = await getJson("/api/evidence?id=backup-restore&version=1");
  const v2 = await getJson("/api/evidence?id=backup-restore&version=2");
  const checks = [
    ["public requests empty", requests.status === 200 && requests.body?.requests?.length === 0],
    ["runbook without a reference is R-07 v1", runbook.status === 200 && runbook.body?.version === 1 && runbook.body?.reference === null],
    ["R-07 v1 served", v1.status === 200 && v1.body?.version === 1],
    ["R-07 v2 not served without a reference", v2.status !== 200],
  ];
  for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"} public: ${name}`);
  if (checks.some(([, ok]) => !ok)) {
    console.error("Reset check FAILED on the public provider. Do not present until this passes.");
    process.exit(1);
  }
  console.log("Public provider is at the clean demo start (no requests, R-07 v1 only).");
}
