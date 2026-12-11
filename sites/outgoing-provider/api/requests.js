// GET /api/requests lists the requests (the provider's own page).
// POST /api/requests creates one from the write window on this origin: {itemId, note}.
import { createRequest, listRequests } from "../lib/runbook-store.js";
import { readJson, sameOrigin } from "../lib/http.js";

export default async function handler(req, res) {
  if (req.method === "GET") {
    res.status(200).json({ requests: await listRequests() });
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, reason: "Use GET or POST." });
    return;
  }
  if (!sameOrigin(req)) {
    res.status(403).json({ ok: false, reason: "Requests are accepted from this site's own window only." });
    return;
  }
  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    res.status(400).json({ ok: false, reason: error.message });
    return;
  }
  const result = await createRequest({ itemId: body.itemId, note: body.note });
  res.status(result.ok ? 201 : 400).json(result);
}
