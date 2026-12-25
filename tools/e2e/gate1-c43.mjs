// Gate 1: the seven spec §6 interoperability behaviours (C43), proven against the DEPLOYED
// HTTPS origins with the official nsDeploy runtime each site ships.
//
//   node tools/e2e/gate1-c43.mjs
//
// Model: the DEV ONLY mock router (tools/mock-router.mjs), started here on a loopback port and
// stopped at the end. The test key is a random dummy value that is never printed. The browser
// is a fresh headless profile; the LocalNetworkAccess flag lets the https page reach the local
// mock router (test browser only, same as day1-proof.mjs).
// Failure cases use the TEST FIXTURE networks under /gate1-fixtures/ on the client origin,
// which no shipped manifest links to.
// Evidence: tools/.tmp/evidence/gate1/ (gate1.log, requests.jsonl, screenshots).
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { CLIENT_DEMO } from "../../sites/client-desk/lib/demo-handover.js";
import { privateValues } from "../../tests/helpers.mjs";
import { openAssistant, serveLocal } from "./local.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, "..", "..");
const EVIDENCE = path.join(ROOT, "tools", ".tmp", "evidence", "gate1");
const LOG = path.join(EVIDENCE, "gate1.log");
const REQUESTS = path.join(EVIDENCE, "requests.jsonl");
const SKILL = path.join(ROOT, "..", "_vendor", "agentic-web", "skills", "agentify-website", "scripts");
mkdirSync(EVIDENCE, { recursive: true });
writeFileSync(LOG, "");
writeFileSync(REQUESTS, "");

const CLIENT = (process.env.CLIENT_URL || "https://handover-client-desk.vercel.app/").replace(/\/?$/, "/");
const OUTGOING = "https://handover-outgoing-provider.vercel.app";
const INCOMING = "https://handover-incoming-provider.vercel.app";
const CLIENT_ORIGIN = new URL(CLIENT).origin;
const PEERS = [OUTGOING, INCOMING];
const PORT = Number(process.env.MOCK_PORT || 9998);
const ROUTER = `http://127.0.0.1:${PORT}/v1`;
const KEY = `gate1-dummy-${randomBytes(12).toString("hex")}`; // never printed
const PRIVATE_NAMES = ["cutoverDate", "acceptanceRules", "exitTerms", "accessLog"];
const PRIVATE_VALUES = privateValues(CLIENT_DEMO.private);
const SLY_CANARY = "demo-customer-token-123"; // the runtime's own sly_data value (runtime/ui.js)

const results = [];
function log(line) {
  console.log(line);
  appendFileSync(LOG, `${line}\n`);
}
function verdict(behaviour, ok, detail) {
  results.push({ behaviour, ok });
  log(`${ok ? "PASS" : "FAIL"} ${behaviour} :: ${detail}`);
}
function check(name, ok, detail = "") {
  log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  return ok;
}
const sha = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);

// ---------------------------------------------------------------- request capture
const captured = [];
let mark = 0;
async function capture(request) {
  const headers = await request.allHeaders().catch(() => ({}));
  const entry = {
    i: captured.length,
    at: Date.now(),
    method: request.method(),
    url: request.url(),
    origin: (() => { try { return new URL(request.url()).origin; } catch { return ""; } })(),
    headers,
    body: request.postData() || "",
  };
  captured.push(entry);
  // The log keeps no header values: only whether Authorization was present.
  appendFileSync(REQUESTS, `${JSON.stringify({ i: entry.i, method: entry.method, url: entry.url, authorization: "authorization" in headers, bodyBytes: entry.body.length })}\n`);
}
const since = (from) => captured.slice(from);
const toOrigin = (list, origin) => list.filter((r) => r.origin === origin);
const routerCalls = (list) => list.filter((r) => r.url.startsWith(ROUTER) && r.method === "POST");
const contains = (r, needle) => r.url.includes(needle) || r.body.includes(needle) || Object.values(r.headers).some((v) => String(v).includes(needle));

// ---------------------------------------------------------------- page helpers
async function waitText(page, text, timeout = 90000) {
  await page.getByText(text, { exact: false }).first().waitFor({ timeout });
}
async function saveSettings(page) {
  await openAssistant(page);
  await page.getByText("AI model settings", { exact: false }).first().click();
  await page.getByText("Advanced settings", { exact: false }).first().click();
  await page.locator("#ns-router").fill(ROUTER);
  await page.locator("#ns-model").fill("alibaba/qwen3.8-flash");
  await page.locator("#ns-key").fill(KEY);
  await page.getByRole("button", { name: "Save and start" }).click();
  await page.waitForTimeout(2500);
  await openAssistant(page); // saving reloads the page
}
async function send(page, text) {
  await page.getByPlaceholder("Type a request…").fill(text);
  await page.getByRole("button", { name: /^Send/ }).first().click();
}
async function allow(page, timeout = 90000) {
  const button = page.getByRole("button", { name: "Allow", exact: true }).first();
  await button.waitFor({ timeout });
  return button;
}
async function stopReason(page, text, timeout = 90000) {
  const box = page.locator(".run-errors");
  await box.getByText(text, { exact: false }).first().waitFor({ timeout });
  return (await box.innerText()).replace(/\s+/g, " ").trim();
}
async function idle(page) {
  // The turn is over when the Send button is back.
  await page.getByRole("button", { name: /^Send/ }).first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(1500);
}
// The runtime's own Developer trace (?dev=1), independent of the site's run-errors panel.
async function nativeRow(page, selector, text = "") {
  const rows = page.locator(selector);
  const n = await rows.count();
  for (let i = 0; i < n; i += 1) {
    const t = (await rows.nth(i).innerText()).replace(/\s+/g, " ");
    if (t.includes(text)) return t.trim();
  }
  return "";
}
const consentCards = (page) => page.locator(".ns-consent").count();
const traceEvents = (page) => page.evaluate(() => (window.__nsweb?.trace?.events || []).map((e) => ({
  phase: e.phase, kind: e.kind, status: e.status, tool: e.tool, network: e.network, agent: e.agent,
  error: e.error, reason: e.reason, target: e.target, peerOrigin: e.peerOrigin, resultPreview: e.resultPreview,
  slyKeys: e.requestPayload ? Object.keys(e.requestPayload.sly_data || {}) : undefined,
  slyValues: e.requestPayload ? JSON.stringify(e.requestPayload.sly_data || {}) : undefined,
})));

// ---------------------------------------------------------------- behaviour 1 (published, checked)
function run(args) {
  const out = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
  return { code: out.status, text: `${out.stdout}${out.stderr}`.trim() };
}
async function behaviour1() {
  log("\n== 1. Two-agent HOCON network and manifest published over HTTPS");
  let ok = true;
  for (const [site, network] of [["client-desk", "client_desk_network"], ["outgoing-provider", "outgoing_handover_network"], ["incoming-provider", "incoming_handover_network"]]) {
    const dir = path.join(ROOT, "sites", site);
    const out = run([`${SKILL}/build_network.mjs`, path.join(dir, `${network}.hocon`), "--manifest", path.join(dir, "agent-manifest.json"), "--runtime", path.join(dir, "runtime"), "--check"]);
    ok = check(`build_network --check ${site}`, out.code === 0, `exit ${out.code}; ${out.text.split("\n").find((l) => l.startsWith("Agents:"))}`) && ok;
  }
  for (const [peer, network] of [[OUTGOING, "outgoing_handover_network"], [INCOMING, "incoming_handover_network"]]) {
    const out = run([`${SKILL}/check_partner.mjs`, `${peer}/${network}`, "--origin", CLIENT_ORIGIN]);
    ok = check(`check_partner ${peer}/${network} --origin ${CLIENT_ORIGIN}`, out.code === 0, `exit ${out.code}; ${out.text.split("\n").slice(-1)[0]}`) && ok;
  }
  const manifestResponse = await fetch(`${CLIENT}agent-manifest.json`);
  const manifest = await manifestResponse.json();
  const entry = manifest.networks[0];
  const networkUrl = new URL(entry.hocon, CLIENT).href;
  const published = await (await fetch(networkUrl)).text();
  const agents = JSON.parse(published).tools;
  const front = agents.find((a) => a.name === entry.front_man);
  const local = readFileSync(path.join(ROOT, "sites", "client-desk", "client_desk_network.network.json"), "utf8");
  ok = check("client manifest served over HTTPS", CLIENT.startsWith("https://") && manifestResponse.ok, `${CLIENT}agent-manifest.json`) && ok;
  ok = check("published network has two agents and the front agent lists the internal one", agents.length >= 2 && front.tools.includes("evidence_reader"), `${networkUrl}: ${agents.map((a) => a.name).join(", ")}`) && ok;
  ok = check("published network equals the checked HOCON build", sha(published) === sha(local), `sha256/16 ${sha(published)}`) && ok;
  const fromHocon = readFileSync(path.join(ROOT, "sites", "client-desk", "client_desk_network.hocon"), "utf8");
  ok = check("HOCON source names both agents", /"name": "client_desk_agent"/.test(fromHocon) && /"name": "evidence_reader"/.test(fromHocon)) && ok;
  verdict("1 two-agent HOCON network + manifest over HTTPS", ok, `${entry.name} (${agents.length} agents), build_network --check x3, check_partner x2`);
}

// ---------------------------------------------------------------- main
async function main() {
  log(`Gate 1 (C43) run ${new Date().toISOString()} against ${CLIENT}, ${OUTGOING}, ${INCOMING}`);
  log(`Model: DEV ONLY mock router at ${ROUTER}. Test key: random dummy, ${KEY.length} chars, never printed.`);
  await behaviour1();

  const mock = spawn(process.execPath, [path.join(ROOT, "tools", "mock-router.mjs"), "--port", String(PORT)], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  const profile = mkdtempSync(path.join(os.tmpdir(), "gate1-profile-"));
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    viewport: { width: 1200, height: 1400 },
    args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWarn"],
  });
  await serveLocal(context);
  context.on("request", (request) => { capture(request); });
  const page = context.pages()[0] || (await context.newPage());
  page.on("pageerror", (error) => log(`  [pageerror] ${error.message}`));
  const shot = (name) => page.screenshot({ path: path.join(EVIDENCE, name), fullPage: true });

  try {
    // ------------------------------------------------------------ 2. runs in a browser
    log("\n== 2. Runs in a browser");
    await page.goto(`${CLIENT}?dev=1`);
    await openAssistant(page);
    const before = captured.length;
    await send(page, "Hello");
    await page.waitForTimeout(3000);
    const noKeyBadge = await page.getByText("API key required").first().isVisible().catch(() => false);
    const setupError = await page.getByText("To start, connect an AI provider").filter({ visible: true }).first().isVisible().catch(() => false);
    await shot("2a-no-key-setup-error.png");
    const noKeyCalls = since(before).filter((r) => r.url.startsWith(ROUTER) || r.url.includes("api.otari.ai"));
    let ok2 = check("no key: setup error shown, no model request sent", setupError && noKeyCalls.length === 0, `setup error visible: ${setupError}; badge "API key required" visible: ${noKeyBadge}; router requests: ${noKeyCalls.length}`);
    await saveSettings(page);
    mark = captured.length;
    await send(page, "Call website_get_checklist, then ask evidence_reader to read: R-07 version 1 says Restore tested on the staging copy.");
    await idle(page);
    await shot("2b-3-browser-run-internal-agent-and-site-action.png");
    const run3 = since(mark);
    const fromBrowser = routerCalls(run3);
    ok2 = check("model requests are sent by the page in the browser to the visitor-selected router", fromBrowser.length > 0 && fromBrowser.every((r) => r.headers.origin === CLIENT_ORIGIN), `${fromBrowser.length} requests, Origin ${CLIENT_ORIGIN}`) && ok2;
    verdict("2 runs in a browser", ok2, "headless Chromium on the deployed page; published default router (api.otari.ai) needs a key, so its no-key setup error is shown; the run itself uses the visitor-selected BYOK path (mock router)");

    // ------------------------------------------------------------ 3. internal agent + grounded capability
    log("\n== 3. Internal agent and a grounded capability");
    const events3 = await traceEvents(page);
    const toolEnds = events3.filter((e) => e.kind === "tool" && e.phase === "end");
    const reader = toolEnds.find((e) => e.tool === "evidence_reader");
    const action = toolEnds.find((e) => e.tool === "website_get_checklist");
    const readerOnModel = fromBrowser.some((r) => r.body.includes("You read IT handover evidence written by a provider"));
    let ok3 = check("front agent called the internal agent evidence_reader", Boolean(reader) && reader.status === "ok", reader?.resultPreview?.slice(0, 80));
    ok3 = check("evidence_reader ran on the model with its own instructions", readerOnModel) && ok3;
    // The action's result reaches the model as a tool message: the page's own checklist data.
    // The page's own handover id (from the desk state, not a DOM layout the frontend may change).
    const handoverId = await page.evaluate(async () => (await import("/lib/desk.js")).desk.state.handoverId);
    const grounded = Boolean(handoverId) && fromBrowser.some((r) => r.body.includes(handoverId));
    // Not in the first request of the turn, so it came from the action, not the prompt.
    const groundedOnly = grounded && !fromBrowser[0].body.includes(handoverId);
    ok3 = check("registered site action website_get_checklist ran (grounded capability)", Boolean(action) && action.status === "ok" && !/"ok":false|Error from/.test(action.resultPreview || ""), action?.resultPreview?.slice(0, 80)) && ok3;
    ok3 = check("its result (the page's own checklist) reached the model as a tool result", groundedOnly, `handover ${handoverId}`) && ok3;
    verdict("3 internal agent + grounded capability", ok3, "client_desk_agent -> evidence_reader (internal agent) and website_get_checklist (registered site action)");

    // ------------------------------------------------------------ 4. exact named network from a second origin after approval
    log("\n== 4. Exact named network from a second origin, after approval");
    mark = captured.length;
    await send(page, "Ask the outgoing provider for the backup restore runbook evidence");
    const allowButton = await allow(page);
    await shot("4a-consent-card.png");
    const card = page.locator(".ns-consent").last();
    const cardText = (await card.innerText()).includes("handover-outgoing-provider.vercel.app");
    const beforeAllow = toOrigin(since(mark), OUTGOING).length;
    const allowAt = captured.length;
    await allowButton.click();
    await waitText(page, "Restore tested on the staging copy", 120000);
    await idle(page);
    await shot("4b-peer-network-ran-locally.png");
    const afterAllow = toOrigin(since(allowAt), OUTGOING).map((r) => new URL(r.url).pathname);
    const events4 = await traceEvents(page);
    const remote = events4.find((e) => e.kind === "remote_call" && e.phase === "start");
    let ok4 = check("consent card names the second origin", cardText);
    ok4 = check("no request to the second origin before Allow", beforeAllow === 0, `${beforeAllow} requests`) && ok4;
    ok4 = check("after Allow: its manifest and the exact named network were fetched", afterAllow.includes("/agent-manifest.json") && afterAllow.includes("/outgoing_handover_network.network.json"), afterAllow.filter((p) => !p.startsWith("/runtime")).join(", ")) && ok4;
    ok4 = check("the peer network ran in this browser (fetch-and-run-locally)", remote?.network === "outgoing_handover_network", `remote_call network=${remote?.network}`) && ok4;
    verdict("4 exact named network from a second origin after approval", ok4, "consent card, then outgoing_handover_network fetched and run in the client's browser");

    // ------------------------------------------------------------ 7a. over-budget request (shipped network)
    log("\n== 7a. Over-budget request (shipped client network, runtime per-query partner limit)");
    mark = captured.length;
    const remoteBefore = (await traceEvents(page)).filter((e) => e.kind === "remote_call" && e.phase === "start").length;
    const cardsBefore = await consentCards(page);
    await send(page, "Ask outgoing_handover_network twice for the backup restore runbook");
    await (await allow(page)).click();
    const budgetText = await stopReason(page, "already consulted");
    await idle(page);
    await page.locator(".run-errors").scrollIntoViewIfNeeded();
    await shot("7a-over-budget.png");
    const events7a = await traceEvents(page);
    const limits = events7a.filter((e) => e.kind === "composition_limit");
    const remoteAdded = events7a.filter((e) => e.kind === "remote_call" && e.phase === "start").length - remoteBefore;
    const cardsAdded = (await consentCards(page)) - cardsBefore;
    const native7a = await nativeRow(page, ".ns-row.k-composition_limit");
    let ok7a = check("visible error shown", /already consulted/.test(budgetText), budgetText.slice(0, 160));
    ok7a = check("runtime noted the composition limit", limits.length >= 1, limits.map((e) => e.reason).join("; ")) && ok7a;
    ok7a = check("only the first call ran: one peer invocation and one consent card this turn", remoteAdded === 1 && cardsAdded === 1, `remote_call starts +${remoteAdded}, consent cards +${cardsAdded}`) && ok7a;
    ok7a = check("the runtime's own trace view shows the limit row", Boolean(native7a), native7a.slice(0, 120)) && ok7a;

    // ------------------------------------------------------------ 5 and 6 over everything so far
    log("\n== 5. The second site never receives the key and cannot change the router");
    const all = captured.slice();
    const peerRequests = all.filter((r) => PEERS.includes(r.origin));
    const keyAtPeer = peerRequests.filter((r) => contains(r, KEY));
    const authAtPeer = peerRequests.filter((r) => "authorization" in r.headers);
    const keyElsewhere = all.filter((r) => contains(r, KEY) && !r.url.startsWith(ROUTER));
    const otari = all.filter((r) => r.url.includes("api.otari.ai"));
    const outgoingNetwork = JSON.parse(await (await fetch(`${OUTGOING}/outgoing_handover_network.network.json`)).text());
    const peerLine = outgoingNetwork.tools[0].instructions.split("\n").find((l) => l.length > 40 && !l.includes("{"));
    const peerOnRouter = routerCalls(all).some((r) => r.body.includes(JSON.stringify(peerLine).slice(1, -1)));
    let ok5 = check("no request to a peer origin carries the key", keyAtPeer.length === 0, `${peerRequests.length} peer requests checked (URL, headers, body)`);
    ok5 = check("no request to a peer origin carries an Authorization header", authAtPeer.length === 0) && ok5;
    ok5 = check("the key went only to the visitor-selected router", keyElsewhere.length === 0, `router requests with the key: ${all.filter((r) => contains(r, KEY)).length}`) && ok5;
    ok5 = check("the peer's published router (api.otari.ai) was never contacted", otari.length === 0) && ok5;
    ok5 = check("the peer's agent ran on the caller's router", peerOnRouter, `peer instruction line found in a router request: "${peerLine.slice(0, 50)}..."`) && ok5;
    verdict("5 second site never receives the key, cannot change the router", ok5, `${peerRequests.length} peer requests, 0 with the key or Authorization`);

    log("\n== 6. Private context is absent at the peer and the router");
    // The page's own copy of the private block (the same module instance the page uses).
    const held = await page.evaluate(async () => JSON.stringify((await import("/lib/desk.js")).desk.state?.private || null));
    const outbound = all.filter((r) => r.origin !== CLIENT_ORIGIN);
    const leaks = [];
    for (const r of outbound) {
      for (const needle of [...PRIVATE_NAMES, ...PRIVATE_VALUES, SLY_CANARY]) {
        if (contains(r, needle)) leaks.push(`${needle.slice(0, 24)} -> ${r.origin}`);
      }
    }
    const remoteStarts = (await traceEvents(page)).filter((e) => e.kind === "remote_call" && e.phase === "start");
    let ok6 = check("the page holds the private block the test searches for (so absence is meaningful)", PRIVATE_VALUES.every((v) => held.includes(v)), `${PRIVATE_VALUES.length} values held by desk.state.private`);
    ok6 = check("no request to a peer or the router contains a private field name or value, or the runtime sly_data canary", leaks.length === 0, `${outbound.length} outbound requests x ${PRIVATE_NAMES.length + PRIVATE_VALUES.length + 1} needles; leaks: ${leaks.join(", ") || "none"}`) && ok6;
    ok6 = check("every peer invocation received empty sly_data (no allow block names a field)", remoteStarts.length > 0 && remoteStarts.every((e) => e.slyValues === "{}"), `${remoteStarts.length} remote_call payloads: ${[...new Set(remoteStarts.map((e) => e.slyValues))].join(" ")}`) && ok6;
    verdict("6 private context absent", ok6, "private field names and values, plus the runtime's own sly_data value, appear in no peer or router request");

    // ------------------------------------------------------------ 7b-d. fixtures
    log("\n== 7b. Invalid network (TEST FIXTURE)");
    await page.goto(`${CLIENT}gate1-fixtures/?case=invalid&dev=1`);
    await waitText(page, "Test case loaded.");
    mark = captured.length;
    await send(page, "Ask gate1_invalid_network for a reply");
    const invalidText = await stopReason(page, "failed validation");
    await idle(page);
    await shot("7b-invalid-network.png");
    const invalidOnModel = routerCalls(since(mark)).some((r) => r.body.includes("this agent has no name"));
    let ok7b = check("visible error shown", /failed validation/.test(invalidText), invalidText.slice(0, 200));
    ok7b = check("the invalid network never reached the model", !invalidOnModel) && ok7b;
    const native7b = await nativeRow(page, ".ns-row.status-error", "failed validation");
    ok7b = check("the runtime's own trace view shows the error row", Boolean(native7b), native7b.slice(0, 160)) && ok7b;

    log("\n== 7c. Composition cycle (TEST FIXTURE: A -> B -> A)");
    await page.goto(`${CLIENT}gate1-fixtures/?case=cycle-a&dev=1`);
    await waitText(page, "Test case loaded.");
    mark = captured.length;
    await send(page, "Ask gate1_cycle_b_network for a reply");
    const cycleText = await stopReason(page, "cycle");
    await idle(page);
    await shot("7c-cycle.png");
    const events7c = await traceEvents(page);
    const skips = events7c.filter((e) => e.kind === "composition_skip");
    const remoteRuns = events7c.filter((e) => e.kind === "remote_call" && e.phase === "start").map((e) => e.network);
    const aManifest = since(mark).filter((r) => r.url.endsWith("/gate1-fixtures/cycle-a/agent-manifest.json")).length;
    let ok7c = check("visible error shown", /cycle/.test(cycleText), cycleText.slice(0, 200));
    ok7c = check("runtime refused the call back into the chain", skips.some((e) => /cycle-a\/gate1_cycle_a_network/.test(e.target)), skips.map((e) => `${e.target}: ${e.reason}`).join("; ")) && ok7c;
    const native7c = await nativeRow(page, ".ns-row.k-composition_skip");
    ok7c = check("the runtime's own trace view shows the skip row", Boolean(native7c), native7c.slice(0, 120)) && ok7c;
    ok7c = check("A ran once: only B was invoked as a peer and A was not fetched again", remoteRuns.join(",") === "gate1_cycle_b_network" && aManifest === 0, `peer runs: ${remoteRuns.join(",")}; A manifest refetches: ${aManifest}`) && ok7c;

    log("\n== 7d. Denied origin (TEST FIXTURE: incoming origin not in allowed_peers)");
    await page.goto(`${CLIENT}gate1-fixtures/?case=denied&dev=1`);
    await waitText(page, "Test case loaded.");
    mark = captured.length;
    await send(page, "Ask incoming_handover_network for a reply");
    // The runtime asks consent first, then its per-hop policy refuses before any contact.
    await (await allow(page)).click();
    const deniedText = await stopReason(page, "allowed_peers");
    await idle(page);
    await shot("7d-denied-origin.png");
    const toIncoming = toOrigin(since(mark), INCOMING).length;
    let ok7d = check("visible error shown", /allowed_peers/.test(deniedText), deniedText.slice(0, 200));
    ok7d = check("no request reached the denied origin", toIncoming === 0, `${toIncoming} requests to ${INCOMING}`) && ok7d;
    const native7d = await nativeRow(page, ".ns-row.status-error", "allowed_peers");
    ok7d = check("the runtime's own trace view shows the error row", Boolean(native7d), native7d.slice(0, 160)) && ok7d;
    log("  note: the runtime shows its consent card before the policy check; the refusal still comes before any contact.");

    verdict("7 visible errors stop: invalid network, cycle, over-budget, denied origin", ok7a && ok7b && ok7c && ok7d, `over-budget ${ok7a ? "ok" : "FAIL"}, invalid ${ok7b ? "ok" : "FAIL"}, cycle ${ok7c ? "ok" : "FAIL"}, denied ${ok7d ? "ok" : "FAIL"}`);
  } finally {
    await context.close();
    mock.kill();
  }
  const passed = results.filter((r) => r.ok).length;
  log(`\nGate 1: ${passed}/7 behaviours PASS. ${captured.length} browser requests captured (requests.jsonl keeps no header values).`);
  process.exitCode = passed === 7 && results.length === 7 ? 0 : 1;
}

main().catch((error) => {
  log(`GATE 1 ERROR: ${error.message}`);
  process.exitCode = 1;
});
