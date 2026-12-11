// The shared kit (contract/handover-kit.js): small checks that do not need the desk story.
// The full receipt checks run in desk.test.mjs on a receipt the desk really signs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { call } from "./helpers.mjs";
import handler from "../sites/client-desk/api/sign-approval.js";
import { checkDrillPlan, jwkThumbprint, receiptHash, verifyPayload, verifyReceipt } from "../contract/handover-kit.js";

test("jwkThumbprint matches RFC 8037 A.3 (Ed25519)", async () => {
  assert.equal(await jwkThumbprint({ kty: "OKP", crv: "Ed25519", x: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo" }), "kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k");
});

test("checkDrillPlan names the field and refuses raw SQL", () => {
  assert.equal(checkDrillPlan(null).field, "body");
  assert.equal(checkDrillPlan({ kind: "drill-plan", extra: 1 }).field, "extra");
  const plan = { kind: "drill-plan", schemaVersion: 1, code: "R-07", runbookVersion: 1, versionHash: "a".repeat(64), document: "x", signedManifest: { manifest: {}, signature: {} }, steps: [{ op: "RAW_SQL", args: {}, source: { start: 0, end: 1, quote: "x" } }] };
  assert.match(checkDrillPlan(plan).reason, /No raw SQL/);
  plan.steps[0].op = "VERIFY_INTEGRITY";
  assert.equal(checkDrillPlan(plan), null);
});

test("receiptHash ignores only the two approval blocks", async () => {
  const base = { kind: "handover-receipt", signatures: { outgoing: [], incoming: { result: null } } };
  const signed = { ...base, signatures: { ...base.signatures, bankOrganisation: { a: 1 }, approver: { b: 2 } } };
  assert.equal(await receiptHash(base), await receiptHash(signed));
  assert.notEqual(await receiptHash(base), await receiptHash({ ...base, limits: "x" }));
});

test("verifyPayload: unpinned key, and a signature value with a changed padding bit, both fail", async () => {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const { kty, crv, x, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const { signPayload } = await import("../contract/handover-kit.js");
  const pins = [{ keyId: "k", alg: "Ed25519", publicKeyJwk: { kty, crv, x } }];
  const sig = await signPayload({ kty, crv, x, d }, "k", { a: 1 }, "2026-12-11T00:00:00.000Z");
  assert.equal((await verifyPayload(pins, { a: 1 }, sig)).ok, true);
  assert.match((await verifyPayload([], { a: 1 }, sig)).reason, /not pinned/);
  // An Ed25519 signature is 86 base64url characters; the last one carries 2 data bits and 4 padding bits.
  const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const twin = ALPHABET[ALPHABET.indexOf(sig.value.at(-1)) ^ 1];
  assert.deepEqual(Buffer.from(sig.value.slice(0, -1) + twin, "base64url"), Buffer.from(sig.value, "base64url"), "same bytes");
  assert.equal((await verifyPayload(pins, { a: 1 }, { ...sig, value: sig.value.slice(0, -1) + twin })).ok, false);
});

test("verifyReceipt never throws on junk", async () => {
  for (const junk of [null, 1, "x", {}, { kind: "handover-receipt", schemaVersion: 2, acceptedVersions: [{}], signatures: { outgoing: 1, incoming: 2, bankOrganisation: 3, approver: 4 } }]) {
    assert.equal((await verifyReceipt(junk, {})).ok, false);
  }
});

test("sign-approval HTTP: cross-origin 403, wrong method 405, bad JSON 400, no store", async () => {
  assert.equal((await call(handler, { method: "POST", origin: "https://evil.example", body: {} })).statusCode, 403);
  assert.equal((await call(handler, { method: "GET", origin: "https://handover-client-desk.vercel.app" })).statusCode, 405);
  const bad = await call(handler, { method: "POST", origin: "https://handover-client-desk.vercel.app", body: "{not json" });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.headers["cache-control"], "no-store");
  const keys = JSON.parse(readFileSync(new URL("../sites/client-desk/.well-known/handover-keys.json", import.meta.url), "utf8"));
  assert.equal(keys.keys[0].keyId, "bank-approval-2026-12");
  assert.equal("d" in keys.keys[0].publicKeyJwk, false);
});
