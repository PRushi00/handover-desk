// GET /api/demo-reset: the daily demo reset, called by Vercel Cron (vercel.json "crons").
// Vercel sends "Authorization: Bearer <CRON_SECRET>"; anything else is refused, and the
// endpoint is off when CRON_SECRET is not set. Resets synthetic demo state only.
import { timingSafeEqual } from "node:crypto";
import { listRequests, resetStore } from "../lib/runbook-store.js";

export function authorised(header, secret) {
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(String(header || ""));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ ok: false, reason: "Use GET." });
    return;
  }
  if (!authorised(req.headers.authorization, process.env.CRON_SECRET)) {
    res.status(401).json({ ok: false, reason: "Only the scheduled reset may call this." });
    return;
  }
  const result = await resetStore();
  const requests = await listRequests();
  res.status(200).json({ ok: requests.length === 0, mode: result.mode, deleted: result.deleted, requestsAfter: requests.length });
}
