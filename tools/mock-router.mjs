// DEV ONLY. A loopback OpenAI-compatible router with canned replies, for the automated
// dev-loop test of the Handover Desk flow when no real key is available.
//
// It is never named in any shipped manifest: each site's agent-manifest.json keeps the
// real BYOK router. A tester points the chat's settings at this router by hand, on the
// local test host only.
//
// Usage: node tools/mock-router.mjs [--port 9999]
// Every chat completion is logged as one JSON line in tools/.tmp/mock-router-calls.jsonl.
// That log is the measured model-call count for a flow.
import http from "node:http";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const LOG_DIR = path.join(here, ".tmp");
const LOG = path.join(LOG_DIR, "mock-router-calls.jsonl");
mkdirSync(LOG_DIR, { recursive: true });

const port = Number(process.argv[process.argv.indexOf("--port") + 1] || 9999);
const MODEL = "alibaba/qwen3.8-flash";
let counter = 0;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
};

/**
 * Text of a message's content, whether it is a string or a list of parts.
 */
function textOf(content) {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === "string" ? part : part.text || "")).join("\n");
  }
  return "";
}

/**
 * Decide the reply from the tools on offer and the conversation so far. Tools are chosen by
 * name from the request's own "tools" list, so the mock follows whatever the runtime sent.
 *
 * :param body: The parsed chat completion request.
 * :return: {kind: "tool", name, arguments} or {kind: "text", text}, with a reason.
 */
export function decide(body) {
  const tools = (body.tools || []).map((tool) => tool.function?.name).filter(Boolean);
  const messages = body.messages || [];
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
  const lastUser = lastUserIndex >= 0 ? textOf(messages[lastUserIndex].content) : "";
  const sinceUser = messages.slice(lastUserIndex + 1);
  const toolResults = sinceUser.filter((m) => m.role === "tool");

  // Test scripts name the tools to call, in order, in the user text ("twice" repeats the
  // last one once). Only offered tools count, so a request forwarded to an agent that
  // lacks them falls through to the rules below.
  let named = tools
    .map((name) => ({ name, at: lastUser.indexOf(name) }))
    .filter((tool) => tool.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((tool) => tool.name);
  // Text after an agent's or partner's name is that delegate's request: tools named there
  // are for the delegate to call, not this agent.
  const delegate = named.findIndex((name) => !name.startsWith("website_"));
  if (delegate >= 0) {
    named = named.slice(0, delegate + 1);
  }
  if (named.length) {
    const called = sinceUser.flatMap((m) => (m.tool_calls || []).map((call) => call.function?.name));
    const plan = /\btwice\b/i.test(lastUser) ? [...named, named[named.length - 1]] : named;
    const next = plan[called.length];
    if (next) {
      // An agent or partner gets the text after its name, so it does not see the tool names.
      const rest = lastUser.slice(lastUser.indexOf(next) + next.length).trim() || lastUser;
      // A website tool takes the JSON object written right after its name, if any.
      return { kind: "tool", name: next, arguments: next.startsWith("website_") ? (inlineArgs(rest) ?? {}) : { request: rest }, reason: "named in the request" };
    }
  }

  if (toolResults.length === 0) {
    const reference = (lastUser.match(/REQ-[0-9A-F]{6}/) || [])[0];
    const partner = tools.find((name) => name.endsWith("_network"));
    if (partner) {
      return { kind: "tool", name: partner, arguments: { request: lastUser }, reason: "partner network" };
    }
    if (tools.includes("website_request_runbook_update") && /correct|update|request/i.test(lastUser)) {
      return {
        kind: "tool",
        name: "website_request_runbook_update",
        arguments: { itemId: "backup-restore", note: "Corrected evidence requested by the client." },
        reason: "corrective request",
      };
    }
    if (tools.includes("website_get_runbook")) {
      return {
        kind: "tool",
        name: "website_get_runbook",
        arguments: reference ? { reference } : {},
        reason: reference ? "runbook under reference" : "runbook",
      };
    }
    return { kind: "text", text: "Mock router: no tool matched this request.", reason: "no tool" };
  }
  const last = toolResults[toolResults.length - 1];
  return { kind: "text", text: `Answer from the tool result: ${textOf(last.content)}`, reason: "final answer" };
}

/**
 * The JSON object at the start of `text` (balanced braces, strings respected), or null.
 * DEV ONLY: lets a test script give a website tool its exact arguments.
 */
export function inlineArgs(text) {
  const body = String(text).trimStart();
  if (!body.startsWith("{")) {
    return null;
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
    } else if (c === "{") {
      depth += 1;
    } else if (c === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(body.slice(0, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function sendStream(res, decision, id) {
  res.writeHead(200, { ...CORS, "Content-Type": "text/event-stream" });
  const chunk = (delta, finish = null) => ({
    id,
    object: "chat.completion.chunk",
    model: MODEL,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  if (decision.kind === "tool") {
    res.write(`data: ${JSON.stringify(chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${id}`, type: "function", function: { name: decision.name, arguments: JSON.stringify(decision.arguments) } }] }))}\n\n`);
    res.write(`data: ${JSON.stringify(chunk({}, "tool_calls"))}\n\n`);
  } else {
    const parts = decision.text.match(/.{1,60}/gs) || [""];
    res.write(`data: ${JSON.stringify(chunk({ role: "assistant", content: "" }))}\n\n`);
    for (const part of parts) {
      res.write(`data: ${JSON.stringify(chunk({ content: part }))}\n\n`);
    }
    res.write(`data: ${JSON.stringify(chunk({}, "stop"))}\n\n`);
  }
  res.write("data: [DONE]\n\n");
  res.end();
}

function sendJson(res, decision, id) {
  const message = decision.kind === "tool"
    ? { role: "assistant", content: null, tool_calls: [{ id: `call_${id}`, type: "function", function: { name: decision.name, arguments: JSON.stringify(decision.arguments) } }] }
    : { role: "assistant", content: decision.text };
  res.writeHead(200, { ...CORS, "Content-Type": "application/json" });
  res.end(JSON.stringify({
    id,
    object: "chat.completion",
    model: MODEL,
    choices: [{ index: 0, message, finish_reason: decision.kind === "tool" ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  }));
}

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS);
    res.end();
    return;
  }
  if (req.method === "GET" && req.url.startsWith("/v1/models")) {
    res.writeHead(200, { ...CORS, "Content-Type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: [{ id: MODEL, object: "model" }] }));
    return;
  }
  if (req.method === "POST" && req.url === "/v1/chat/completions") {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      counter += 1;
      const decision = decide(body);
      const id = `mock-${counter}`;
      const entry = {
        at: new Date().toISOString(),
        id,
        call: counter,
        origin: req.headers.origin || null,
        stream: Boolean(body.stream),
        tools: (body.tools || []).map((tool) => tool.function?.name),
        messages: (body.messages || []).length,
        decision: decision.kind === "tool" ? `tool:${decision.name}` : "text",
        reason: decision.reason,
      };
      appendFileSync(LOG, `${JSON.stringify(entry)}\n`);
      if (body.stream) {
        sendStream(res, decision, id);
      } else {
        sendJson(res, decision, id);
      }
    });
    return;
  }
  res.writeHead(404, { ...CORS, "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "mock router: not found" }));
});

// Listen only when run as a script, so a test can import decide().
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(port, "127.0.0.1", () => {
    console.log(`DEV ONLY mock router on http://127.0.0.1:${port}/v1 (model ${MODEL}); log ${LOG}`);
  });
}
