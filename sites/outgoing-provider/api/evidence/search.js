// GET /api/evidence/search?q=&limit=: ranked search over runbook R-07 v1 and incident record
// INC-2026-041, with cited passages (contract: EvidenceSearchResult). Public read, synthetic
// demo data. CORS answers the client desk only.
import { searchEvidence } from "../../lib/search.js";
import { corsForClient } from "../../lib/http.js";

export default async function handler(req, res) {
  corsForClient(req, res);
  if (req.method !== "GET") {
    res.status(405).json({ ok: false, reason: "Use GET." });
    return;
  }
  const query = req.query ?? {};
  const one = (name) => (typeof query[name] === "string" ? query[name] : undefined);
  const { status, body } = await searchEvidence(one("q"), one("limit"));
  res.status(status).json(body);
}
