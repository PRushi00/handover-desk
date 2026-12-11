// GET /api/test-run?code=R-07&version=1[&versionHash=<hex>]: the incoming provider's own
// test of one runbook version, bound to the hash of the exact text it tested (contract:
// TestRun). Public read, synthetic demo data. CORS answers the client desk only.
import { findTestRun } from "../lib/test-runs.js";
import { allowedCaller } from "../lib/handover-contract.js";

export default function handler(req, res) {
  const caller = allowedCaller(req.headers.origin);
  if (caller) {
    res.setHeader("Access-Control-Allow-Origin", caller);
  }
  res.setHeader("Vary", "Origin");
  if (req.method !== "GET") {
    res.status(405).json({ ok: false, reason: "Use GET." });
    return;
  }
  const query = req.query ?? {};
  const one = (name) => (typeof query[name] === "string" ? query[name] : undefined);
  const { status, body } = findTestRun(one("code"), one("version"), one("versionHash"));
  res.status(status).json(body);
}
