// The client desk's visible stop reasons come from the runtime's own trace events.
import test from "node:test";
import assert from "node:assert/strict";
import { RunErrors } from "../sites/client-desk/lib/run-errors.js";

test("budget notes, error spans and skipped partner calls are stops; other events are not", () => {
  assert.equal(RunErrors.reasonOf({ phase: "note", kind: "composition_limit", reason: "that network was already consulted for this query" }), "Stopped: that network was already consulted for this query.");
  assert.equal(RunErrors.reasonOf({ phase: "end", kind: "tool", status: "error", error: "Policy: x is not in y's allowed_peers; refusing to contact it." }), "Stopped: Policy: x is not in y's allowed_peers; refusing to contact it.");
  assert.match(RunErrors.reasonOf({ phase: "end", kind: "tool", status: "ok", resultPreview: "Skipped b: that network is already in this request's call chain." }), /^Stopped: Skipped b/);
  assert.equal(RunErrors.reasonOf({ phase: "end", kind: "tool", status: "ok", resultPreview: "{\"ok\":true}" }), null);
  assert.equal(RunErrors.reasonOf({ phase: "note", kind: "composition_skip", target: "/a/a_network", reason: "already visited in this request" }), "Stopped: composition cycle, /a/a_network is already visited in this request.");
  assert.equal(RunErrors.reasonOf({ phase: "start", kind: "tool", status: "running" }), null);
});
