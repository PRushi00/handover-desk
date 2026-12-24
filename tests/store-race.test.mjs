// BUG-050: visitors who write at the same moment must not overwrite each other's change.
// A fake Blob stands in for @vercel/blob. It answers as the real service did when probed on
// 25 Dec 2026: weak ETags on reads, strong ones only in ifMatch, and the same error texts.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate as tick } from "node:timers/promises";
import requestsApi from "../sites/outgoing-provider/api/requests.js";
import { createRequest, deleteRequests, listRequests, publish } from "../sites/outgoing-provider/lib/runbook-store.js";
import { call } from "./helpers.mjs";

class BlobPreconditionFailedError extends Error {}
const fake = (globalThis.__fakeBlob = {
  BlobPreconditionFailedError,
  async get() {
    await tick();
    if (fake.readStatus) return { statusCode: fake.readStatus, stream: null, blob: { etag: "" } };
    return fake.text === null ? null : { statusCode: 200, stream: new Response(fake.text).body, blob: { etag: `W/"${fake.version}"` } };
  },
  async put(path, text, { ifMatch, allowOverwrite = Boolean(ifMatch) }) {
    await tick();
    fake.puts++;
    await fake.beforePut?.();
    if (ifMatch && fake.text === null) throw new Error("Vercel Blob: The specified key does not exist.");
    if (ifMatch && ifMatch !== `"${fake.version}"`) throw new BlobPreconditionFailedError("Vercel Blob: Precondition failed: ETag mismatch.");
    if (!allowOverwrite && fake.text !== null) throw new Error("Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.");
    fake.store(text);
  },
  store(text) { fake.text = text; fake.version++; },
});
const source = "export const { get, put, BlobPreconditionFailedError } = globalThis.__fakeBlob;";
registerHooks({
  resolve: (specifier, context, next) => (specifier === "@vercel/blob" ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true } : next(specifier, context)),
});
process.env.BLOB_STORE_ID = "fake";

const ask = (note = "test") => createRequest({ itemId: "backup-restore", note });
const stored = async () => Object.fromEntries((await listRequests()).map((request) => [request.reference, request.status]));

beforeEach((t) => {
  Object.assign(fake, { text: null, version: 0, puts: 0, readStatus: 0, beforePut: null });
  t.mock.method(Math, "random", () => 0); // no waiting between tries
});

test("requests sent at the same moment are all kept, the very first ones too", async () => {
  for (let round = 1; round <= 3; round++) {
    const answers = await Promise.all([ask(), ask(), ask()]);
    assert.ok(answers.every((answer) => answer.ok));
    const kept = await stored();
    assert.equal(Object.keys(kept).length, round * 3);
    assert.ok(answers.every((answer) => kept[answer.reference] === "open"));
  }
});

test("a publish and a new request at the same moment are both kept", async () => {
  const { reference } = await ask();
  const [published, created] = await Promise.all([publish(reference), ask()]);
  assert.ok(published.ok && created.ok);
  assert.deepEqual(await stored(), { [reference]: "published", [created.reference]: "open" });
});

test("two publishes of one request: one succeeds, the other hears it is already published", async () => {
  const { reference } = await ask();
  const answers = await Promise.all([publish(reference), publish(reference)]);
  assert.equal(answers.filter((answer) => answer.ok).length, 1);
  assert.match(answers.find((answer) => !answer.ok).reason, /already published/);
});

test("a conflict is tried again, also when a reset removed the file in between", async () => {
  await ask();
  for (const interfere of [() => fake.store('{"requests":{}}'), () => { fake.text = null; }]) {
    fake.puts = 0;
    fake.beforePut = () => { fake.beforePut = null; interfere(); };
    const { ok, reference } = await ask();
    assert.ok(ok);
    assert.equal(fake.puts, 2);
    assert.deepEqual(await stored(), { [reference]: "open" });
  }
});

test("when every try meets a conflict the caller is told that nothing was saved", async () => {
  const { reference } = await ask();
  fake.beforePut = () => fake.store(fake.text);
  const refused = await ask();
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /nothing was saved/);
  assert.equal((await publish(reference)).ok, false);
  await assert.rejects(deleteRequests([reference]), /nothing was saved/);
  const res = await call(requestsApi, { method: "POST", body: { itemId: "backup-restore", note: "test" } });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.ok, false);
  assert.deepEqual(await stored(), { [reference]: "open" });
});

test("a failed read is an error and wipes nothing", async () => {
  const { reference } = await ask();
  fake.readStatus = 503;
  await assert.rejects(ask(), /could not be read/);
  await assert.rejects(listRequests(), /could not be read/);
  fake.readStatus = 0;
  assert.deepEqual(await stored(), { [reference]: "open" });
});

test("another storage error is passed on, not tried again", async () => {
  fake.beforePut = () => { throw new Error("Vercel Blob: Access denied"); };
  await assert.rejects(ask(), /Access denied/);
  assert.equal(fake.puts, 1);
});
