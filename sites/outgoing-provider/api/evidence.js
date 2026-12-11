// GET /api/evidence[?reference=REQ-XXXXXX]: the current version of all six items.
// GET /api/evidence?id=<item>&version=<n>[&reference=]: one version.
// Public read (contract: EvidenceSet, EvidenceVersion), synthetic demo data. CORS answers
// the client desk only.
import { getEvidence } from "../lib/runbook-store.js";
import { corsForClient } from "../lib/http.js";
import { ITEM_IDS } from "../lib/handover-contract.js";
import { attachSignature } from "../lib/signing.js";

export default async function handler(req, res) {
  corsForClient(req, res);
  if (req.method !== "GET") {
    res.status(405).json({ ok: false, reason: "Use GET." });
    return;
  }
  const query = req.query ?? {};
  const one = (name) => (typeof query[name] === "string" ? query[name] : undefined);
  const reference = one("reference");
  if (reference !== undefined && !/^REQ-[0-9A-F]{6}$/.test(reference)) {
    res.status(400).json({ ok: false, reason: "The reference looks like REQ-XXXXXX.", field: "reference" });
    return;
  }
  const id = one("id");
  const version = one("version") === undefined ? undefined : Number(one("version"));
  if (id !== undefined && !ITEM_IDS.includes(id)) {
    res.status(400).json({ ok: false, reason: `Unknown item. Known: ${ITEM_IDS.join(", ")}.`, field: "id" });
    return;
  }
  if ((id === undefined) !== (version === undefined) || (version !== undefined && (!Number.isInteger(version) || version < 1))) {
    res.status(400).json({ ok: false, reason: "Give both id and a whole-number version from 1, or neither.", field: "version" });
    return;
  }
  const { status, body } = await getEvidence({ id, version, reference });
  // Each served version carries the provider's signed manifest (call-graph step 1).
  // An EvidenceVersion has a code; an EvidenceSet holds versions in items.
  for (const served of status !== 200 ? [] : body.code ? [body] : body.items) {
    await attachSignature(served);
  }
  res.status(status).json(body);
}
