// The outgoing provider's GET /api/evidence (contract: EvidenceSet, EvidenceVersion).
import test from "node:test";
import assert from "node:assert/strict";
import handler from "../sites/outgoing-provider/api/evidence.js";
import { createRequest, publish } from "../sites/outgoing-provider/lib/runbook-store.js";
import { ITEM_IDS, ORIGINS } from "../contract/handover-contract.js";
import { call } from "./helpers.mjs";

test("the set holds version 1 of all six items, CORS for the client only", async () => {
  const res = await call(handler, { origin: ORIGINS.client });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.items.length, ITEM_IDS.length);
  assert.ok(res.body.items.every((item) => item.version === 1 && /^[0-9a-f]{64}$/.test(item.hash)));
  assert.equal(res.headers["access-control-allow-origin"], ORIGINS.client);
  const other = await call(handler, { origin: "https://elsewhere.example" });
  assert.notEqual(other.headers["access-control-allow-origin"], "https://elsewhere.example");
});

test("version 2 is 404 without a published reference, 200 under one", async () => {
  const hidden = await call(handler, { query: { id: "backup-restore", version: "2" } });
  assert.equal(hidden.statusCode, 404);
  assert.equal(hidden.body.ok, false);
  const { reference } = await createRequest({ itemId: "backup-restore", note: "test" });
  const open = await call(handler, { query: { id: "backup-restore", version: "2", reference } });
  assert.equal(open.statusCode, 404);
  await publish(reference);
  const shown = await call(handler, { query: { id: "backup-restore", version: "2", reference } });
  assert.equal(shown.statusCode, 200);
  assert.equal(shown.body.version, 2);
  assert.equal(shown.body.reference, reference);
  const set = await call(handler, { query: { reference } });
  assert.equal(set.body.items.find((item) => item.code === "R-07").version, 2);
});

test("bad input is 400 with the field named", async () => {
  for (const [query, field] of [[{ reference: "nope" }, "reference"], [{ id: "unknown", version: "1" }, "id"], [{ id: "backup-restore" }, "version"], [{ id: "backup-restore", version: "0" }, "version"]]) {
    const res = await call(handler, { query });
    assert.equal(res.statusCode, 400, JSON.stringify(query));
    assert.equal(res.body.field, field);
  }
});

test("demo reset endpoint: only the cron secret opens it, and it resets to no requests", async () => {
  const { default: handler, authorised } = await import("../sites/outgoing-provider/api/demo-reset.js");
  assert.equal(authorised("Bearer s3cret", ""), false, "off when CRON_SECRET is unset");
  assert.equal(authorised("Bearer wrong", "s3cret"), false);
  assert.equal(authorised(undefined, "s3cret"), false);
  assert.equal(authorised("Bearer s3cret", "s3cret"), true);
  const call = async (headers) => {
    const out = {};
    await handler({ method: "GET", headers }, { status(code) { out.code = code; return this; }, json(body) { out.body = body; } });
    return out;
  };
  const saved = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "s3cret";
  try {
    assert.equal((await call({ authorization: "Bearer nope" })).code, 401);
    const ok = await call({ authorization: "Bearer s3cret" });
    assert.equal(ok.code, 200);
    assert.equal(ok.body.requestsAfter, 0);
  } finally {
    if (saved === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = saved;
  }
});
