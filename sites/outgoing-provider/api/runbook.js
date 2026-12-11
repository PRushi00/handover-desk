// GET /api/runbook?reference=REQ-XXXXXX returns the runbook a caller reads.
// Public read: the same data the provider's page shows. Synthetic demo data.
import { getRunbook } from "../lib/runbook-store.js";
import { corsForClient } from "../lib/http.js";
import { attachSignature } from "../lib/signing.js";

export default async function handler(req, res) {
  corsForClient(req, res);
  if (req.method !== "GET") {
    res.status(405).json({ ok: false, reason: "Use GET." });
    return;
  }
  const reference = typeof req.query?.reference === "string" ? req.query.reference : undefined;
  if (reference !== undefined && !/^REQ-[0-9A-F]{6}$/.test(reference)) {
    res.status(400).json({ ok: false, reason: "The reference looks like REQ-XXXXXX." });
    return;
  }
  res.status(200).json(await attachSignature(await getRunbook(reference)));
}
