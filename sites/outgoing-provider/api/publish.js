// POST /api/publish {reference} publishes runbook version 2 for one request. Only the
// provider's own page calls it (same origin), as the provider's operator. It is not an
// action any agent can call.
import { publish } from "../lib/runbook-store.js";
import { readJson, sameOrigin } from "../lib/http.js";
import { getEvidence } from "../lib/runbook-store.js";
import { attachSignature } from "../lib/signing.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, reason: "Use POST." });
    return;
  }
  if (!sameOrigin(req)) {
    res.status(403).json({ ok: false, reason: "Publishing is done from this site's own page only." });
    return;
  }
  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    res.status(400).json({ ok: false, reason: error.message });
    return;
  }
  const result = await publish(String(body.reference ?? ""));
  if (result.ok) {
    // v2 is signed by this provider as it is published (call-graph step 6).
    const { body: served } = await getEvidence({ id: "backup-restore", version: result.version, reference: result.reference });
    result.signedManifest = (await attachSignature(served)).signedManifest ?? null;
  }
  res.status(result.ok ? 200 : 400).json(result);
}
