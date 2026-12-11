// Gate 2: the outgoing provider's ranked evidence search and its signed manifests.
import test from "node:test";
import assert from "node:assert/strict";
import searchHandler from "../sites/outgoing-provider/api/evidence/search.js";
import evidenceHandler from "../sites/outgoing-provider/api/evidence.js";
import { searchEvidence } from "../sites/outgoing-provider/lib/search.js";
import { EVIDENCE, INCIDENTS } from "../sites/outgoing-provider/lib/evidence.js";
import { EXAMPLES, KEY_IDS, ORIGINS, hashVersion, sha256Hex, verifyPayload } from "../contract/handover-contract.js";
import { call, testKeys } from "./helpers.mjs";

const NEED = "Procedure for transaction-log replay after snapshot restore";
const docs = { "INC-2026-041": INCIDENTS[0].document, "R-07": EVIDENCE[0].versions[0].document };

test("the evidence request finds the WAL-replay hotfix in INC-2026-041 first, with exact cited spans", async () => {
  const { status, body } = await searchEvidence(NEED);
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), Object.keys(EXAMPLES.evidenceSearch).sort());
  assert.equal(body.results.length, 3);
  assert.equal(body.results[0].docId, "INC-2026-041");
  assert.match(body.results[0].passage.text, /replay the transaction log \(WAL\) from the archive/);
  for (const result of body.results) {
    assert.equal(docs[result.docId].slice(result.passage.start, result.passage.end), result.passage.text, "text is the exact span");
    assert.equal(result.docHash, await sha256Hex(docs[result.docId]));
  }
  assert.ok(body.results.every((r, i) => i === 0 || r.score <= body.results[i - 1].score), "best first");
});

test("ranking is on words, so case and punctuation do not matter; limits and refusals", async () => {
  const loud = await searchEvidence("TRANSACTION LOG, replay!!", 1);
  assert.equal(loud.body.results.length, 1);
  assert.equal(loud.body.results[0].docId, "INC-2026-041");
  assert.equal((await searchEvidence("verify the backup checksum", 1)).body.results[0].docId, "R-07");
  assert.equal((await searchEvidence("xy")).status, 400);
  assert.equal((await searchEvidence("restore", 9)).body.field, "limit");
  assert.deepEqual((await searchEvidence("zebra giraffe okapi")).body.results, []);
});

test("GET /api/evidence/search: CORS client only, GET only", async () => {
  const ok = await call(searchHandler, { query: { q: NEED }, origin: ORIGINS.client });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers["access-control-allow-origin"], ORIGINS.client);
  assert.equal((await call(searchHandler, { query: { q: NEED }, origin: "https://evil.example" })).headers["access-control-allow-origin"], undefined);
  assert.equal((await call(searchHandler, { method: "POST" })).statusCode, 405);
  assert.equal((await call(searchHandler, { query: { q: "a" } })).statusCode, 400);
});

test("every served version carries a manifest signed by the outgoing key; the hash ignores it", async () => {
  const keys = await testKeys();
  process.env.OUTGOING_SIGNING_KEY = keys.outgoing.keyJson;
  try {
    const res = await call(evidenceHandler, { query: { id: "backup-restore", version: "1" }, origin: ORIGINS.client });
    const { signedManifest } = res.body;
    assert.equal(signedManifest.signature.keyId, KEY_IDS.outgoing);
    assert.deepEqual(await verifyPayload(keys.outgoing.pins, signedManifest.manifest, signedManifest.signature), { ok: true });
    assert.equal(signedManifest.manifest.hash, res.body.hash);
    assert.equal(await hashVersion(res.body), res.body.hash, "signedManifest is not part of the version hash");
    assert.equal(signedManifest.manifest.docHash, await sha256Hex(res.body.document));
    assert.equal(signedManifest.manifest.origin, ORIGINS.outgoing);
    const set = await call(evidenceHandler, {});
    assert.ok(set.body.items.every((item) => item.signedManifest?.signature?.value));
  } finally {
    delete process.env.OUTGOING_SIGNING_KEY;
  }
  const unsigned = await call(evidenceHandler, { query: { id: "backup-restore", version: "1" } });
  assert.equal(unsigned.body.signedManifest, null, "no key configured: served unsigned, and the drill refuses it");
});
