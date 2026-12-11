// Removes ONLY the named synthetic requests from the outgoing provider's store (a test cleans
// up what it created). Never a wildcard. Credentials as for demo-reset (gitignored
// sites/outgoing-provider/.env.local); values are never printed.
//   node --env-file-if-exists=sites/outgoing-provider/.env.local tools/delete-requests.mjs REQ-XXXXXX [...]
import { deleteRequests } from "../sites/outgoing-provider/lib/runbook-store.js";

const references = process.argv.slice(2);
if (!references.length || references.some((ref) => !/^REQ-[0-9A-F]{6}$/.test(ref))) {
  console.error("Give one or more references like REQ-1A2B3C.");
  process.exit(2);
}
if (!process.env.BLOB_STORE_ID && !process.env.BLOB_READ_WRITE_TOKEN) {
  console.error("No Blob credentials (sites/outgoing-provider/.env.local): nothing deleted.");
  process.exit(3);
}
const result = await deleteRequests(references);
console.log(JSON.stringify(result));
process.exitCode = result.removed.length === references.length ? 0 : 1;
