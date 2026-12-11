// The DEV ONLY mock router's choices, which the Gate 1 test relies on.
import test from "node:test";
import assert from "node:assert/strict";
import { decide } from "../tools/mock-router.mjs";

const tools = (...names) => names.map((name) => ({ type: "function", function: { name } }));
const call = (name) => ({ role: "assistant", tool_calls: [{ id: name, type: "function", function: { name, arguments: "{}" } }] });
const result = (text) => ({ role: "tool", tool_call_id: "x", content: text });

test("named tools are called in the order the text names them; agents get the text after the name", () => {
  const user = { role: "user", content: "Call website_get_checklist, then ask evidence_reader to read: R-07 v1." };
  const offered = tools("evidence_reader", "website_get_checklist", "outgoing_handover_network");
  const first = decide({ tools: offered, messages: [user] });
  assert.deepEqual([first.name, first.arguments], ["website_get_checklist", {}]);
  const second = decide({ tools: offered, messages: [user, call("website_get_checklist"), result("{}")] });
  assert.deepEqual([second.name, second.arguments], ["evidence_reader", { request: "to read: R-07 v1." }]);
  const done = decide({ tools: offered, messages: [user, call("website_get_checklist"), result("{}"), call("evidence_reader"), result("[]")] });
  assert.equal(done.kind, "text");
});

test("twice repeats the last named tool once", () => {
  const user = { role: "user", content: "Ask outgoing_handover_network twice for the runbook" };
  const offered = tools("outgoing_handover_network");
  assert.equal(decide({ tools: offered, messages: [user, call("outgoing_handover_network"), result("v1")] }).name, "outgoing_handover_network");
  assert.equal(decide({ tools: offered, messages: [user, call("outgoing_handover_network"), result("v1"), call("outgoing_handover_network"), result("Skipped")] }).kind, "text");
});

test("text naming no offered tool keeps the day-1 rules", () => {
  const user = { role: "user", content: "Ask the outgoing provider for the backup restore runbook evidence" };
  assert.equal(decide({ tools: tools("website_get_runbook", "client_desk_network"), messages: [user] }).name, "client_desk_network");
  assert.equal(decide({ tools: tools("website_get_runbook"), messages: [user] }).name, "website_get_runbook");
});

test("DEV ONLY: a website tool takes the JSON object written after its name", () => {
  const user = { role: "user", content: 'Call website_run_drill {"code":"R-07","version":1} please' };
  const first = decide({ tools: tools("website_run_drill"), messages: [user] });
  assert.deepEqual([first.name, first.arguments], ["website_run_drill", { code: "R-07", version: 1 }]);
});

test("tools named after a delegate are the delegate's, not this agent's", () => {
  const user = { role: "user", content: 'Ask outgoing_handover_network: website_search_evidence {"q":"replay"} then website_request_runbook_update {"itemId":"backup-restore"}' };
  const client = decide({ tools: tools("outgoing_handover_network", "website_request_runbook_update"), messages: [user] });
  assert.equal(client.name, "outgoing_handover_network");
  assert.equal(decide({ tools: tools("outgoing_handover_network", "website_request_runbook_update"), messages: [user, call("outgoing_handover_network"), result("ok")] }).kind, "text");
  const peerUser = { role: "user", content: client.arguments.request };
  const peer = tools("website_search_evidence", "website_request_runbook_update");
  assert.deepEqual(decide({ tools: peer, messages: [peerUser] }).arguments, { q: "replay" });
  const second = decide({ tools: peer, messages: [peerUser, call("website_search_evidence"), result("[]")] });
  assert.deepEqual([second.name, second.arguments], ["website_request_runbook_update", { itemId: "backup-restore" }]);
});
