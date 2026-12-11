// POST /api/drill: the incoming provider's recovery drill on a disposable in-memory SQLite
// database (contract: DrillPlan -> DrillResult). Authorisation is the outgoing provider's
// pinned signature (lib/drill.js); CORS only lets the client desk's browser read the answer.
// Limits: 16 KB body, 10 s, 20 requests a minute per instance, JSON errors only.
import { runDrill } from "../lib/drill.js";
import { DRILL_LIMITS, allowedCaller } from "../lib/handover-contract.js";

const hits = new Map(); // caller -> request times in the last minute (this instance only)

// shortcut: per-instance memory, so the limit resets on a cold start; upgrade to a shared store if abuse appears.
export function rateLimited(key, now = Date.now()) {
  const recent = (hits.get(key) ?? []).filter((at) => now - at < 60000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > DRILL_LIMITS.perInstancePerMinute;
}

async function readBody(req) {
  if (req.body !== undefined) {
    // Vercel parsed it already; measure the same bytes again.
    const text = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    return { text, parsed: typeof req.body === "string" ? null : req.body };
  }
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > DRILL_LIMITS.maxBodyBytes) break;
  }
  return { text, parsed: null };
}

export default async function handler(req, res) {
  const caller = allowedCaller(req.headers.origin);
  if (caller) {
    res.setHeader("Access-Control-Allow-Origin", caller);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  res.setHeader("Vary", "Origin");
  if (req.method === "OPTIONS") {
    res.status(caller ? 204 : 403).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, reason: "Use POST with a DrillPlan." });
    return;
  }
  const who = String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "unknown").split(",")[0].trim();
  if (rateLimited(who)) {
    res.status(429).json({ ok: false, reason: `Rate limited: ${DRILL_LIMITS.perInstancePerMinute} drills a minute. Try again shortly.` });
    return;
  }
  if (Number(req.headers["content-length"] ?? 0) > DRILL_LIMITS.maxBodyBytes) {
    res.status(413).json({ ok: false, reason: `The body is over ${DRILL_LIMITS.maxBodyBytes} bytes.` });
    return;
  }
  let plan;
  try {
    const { text, parsed } = await readBody(req);
    if (new TextEncoder().encode(text).length > DRILL_LIMITS.maxBodyBytes) {
      res.status(413).json({ ok: false, reason: `The body is over ${DRILL_LIMITS.maxBodyBytes} bytes.` });
      return;
    }
    plan = parsed ?? JSON.parse(text);
  } catch {
    res.status(400).json({ ok: false, reason: "The body is not valid JSON.", field: "body" });
    return;
  }
  try {
    const { status, body } = await runDrill(plan);
    res.status(status).json(body);
  } catch {
    // No stack trace to the caller.
    res.status(500).json({ ok: false, reason: "The drill failed unexpectedly; nothing was signed." });
  }
}
