// Gate 2: call-graph steps 1-8 on the DEPLOYED HTTPS origins, hub-and-spoke from the client's
// browser runtime (depth 1; no provider calls another), plus the security tests (prompt
// injection, tampering, private context).
//
//   node tools/e2e/gate2-flow.mjs
//
// Model: the DEV ONLY mock router (tools/mock-router.mjs) on a loopback port, labelled. It only
// chooses tool calls (the test names them, with exact arguments, in the chat text). The drill,
// the search, the hashes and every signature are the deployed code. The test key is a random
// dummy, never printed. Fresh headless profile; the LocalNetworkAccess flag lets the https page
// reach the local mock router (test browser only, as in gate1-c43.mjs).
// Evidence: tools/.tmp/evidence/gate2/ (gate2.log, requests.jsonl, one screenshot per step).
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import https from "node:https";
import { mkdirSync, writeFileSync, appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { CLIENT_DEMO } from "../../sites/client-desk/lib/demo-handover.js";
import { RECORDED_EXTRACTIONS } from "../../sites/client-desk/lib/recorded-extraction.js";
import { OUTGOING_PINS, INCOMING_PINS } from "../../sites/client-desk/lib/pinned-keys.js";
import { INCIDENTS } from "../../sites/outgoing-provider/lib/evidence.js";
import { compileDrillPlan, hashVersion, sha256Hex, verifyPayload, DRILL_LIMITS } from "../../contract/handover-contract.js";
import { privateValues } from "../../tests/helpers.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, "..", "..");
const EVIDENCE = path.join(ROOT, "tools", ".tmp", "evidence", "gate2");
const LOG = path.join(EVIDENCE, "gate2.log");
const REQUESTS = path.join(EVIDENCE, "requests.jsonl");
const MOCK_LOG = path.join(ROOT, "tools", ".tmp", "mock-router-calls.jsonl");
mkdirSync(EVIDENCE, { recursive: true });
writeFileSync(LOG, "");
writeFileSync(REQUESTS, "");
writeFileSync(path.join(EVIDENCE, "console.log"), "");

const CLIENT = (process.env.CLIENT_URL || "https://handover-client-desk.vercel.app/").replace(/\/?$/, "/");
const OUTGOING = "https://handover-outgoing-provider.vercel.app";
const INCOMING = "https://handover-incoming-provider.vercel.app";
const CLIENT_ORIGIN = new URL(CLIENT).origin;
const PORT = Number(process.env.MOCK_PORT || 9997);
const ROUTER = `http://127.0.0.1:${PORT}/v1`;
const KEY = `gate2-dummy-${randomBytes(12).toString("hex")}`; // never printed
const PRIVATE_NAMES = ["cutoverDate", "acceptanceRules", "exitTerms", "accessLog"];
const PRIVATE_VALUES = privateValues(CLIENT_DEMO.private);
const SLY_CANARY = "demo-customer-token-123";

const results = [];
function log(line) {
  console.log(line);
  appendFileSync(LOG, `${line}\n`);
}
function verdict(name, ok, detail) {
  results.push({ name, ok });
  log(`${ok ? "PASS" : "FAIL"} ${name} :: ${detail}`);
}
function check(name, ok, detail = "") {
  log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  return Boolean(ok);
}

// ---------------------------------------------------------------- capture
const captured = [];
const responses = [];
// Test-environment workaround, not app code: this machine's network drops idle HTTPS connections
// after about 45 s and Chromium then stalls 5-20 s on the next request, which overruns the
// runtime's fixed 10 s bridge handshake ("Action bridge unavailable"). Only AFTER the visitor
// consents to an origin does the client tab keep that connection warm (a bodiless GET of the
// public key file every 15 s). These GETs are marked, kept out of the step checks, and the first
// one per origin is asserted to come after that origin's consent click.
const KEEP_WARM = "gate2-keep-warm";
let keepWarmCount = 0;
const firstWarm = {};
const consentAt = {};
async function capture(request) {
  // The product keep-warm (lib/keep-warm.js, "keep-warm=" frames after consent) is excluded the same way.
  if (request.url().includes(KEEP_WARM) || request.url().includes("keep-warm=")) { keepWarmCount++; const o = new URL(request.url()).origin; firstWarm[o] ??= Date.now(); return; }
  const headers = await request.allHeaders().catch(() => ({}));
  const entry = { i: captured.length, method: request.method(), url: request.url(), origin: (() => { try { return new URL(request.url()).origin; } catch { return ""; } })(), headers, body: request.postData() || "" };
  captured.push(entry);
  appendFileSync(REQUESTS, `${JSON.stringify({ i: entry.i, method: entry.method, url: entry.url, origin: headers.origin ?? null, authorization: "authorization" in headers, bodyBytes: entry.body.length })}\n`);
}
async function keepResponse(response) {
  const url = response.url();
  if (url.includes(KEEP_WARM)) return;
  if (!/\/api\/(runbook|evidence|drill|requests|publish|test-run)/.test(url)) return;
  const json = await response.json().catch(() => null);
  responses.push({ url, method: response.request().method(), status: response.status(), json });
}
const since = (from) => captured.slice(from);
const contains = (r, needle) => r.url.includes(needle) || r.body.includes(needle) || Object.values(r.headers).some((v) => String(v).includes(needle));

// ---------------------------------------------------------------- page helpers
async function waitText(page, text, timeout = 90000) {
  await page.getByText(text, { exact: false }).first().waitFor({ timeout });
}
async function saveSettings(page) {
  await page.getByText("AI model settings", { exact: false }).first().click();
  await page.getByText("Advanced settings", { exact: false }).first().click();
  await page.locator("#ns-router").fill(ROUTER);
  await page.locator("#ns-model").fill("alibaba/qwen3.8-flash");
  await page.locator("#ns-key").fill(KEY);
  await page.getByRole("button", { name: "Save and start" }).click();
  await page.waitForTimeout(2500);
}
async function send(page, text) {
  await page.getByPlaceholder("Type a request…").fill(text);
  await page.getByRole("button", { name: /^Send/ }).first().click();
}
async function idle(page) {
  // The composer shows "Update" while a turn runs; wait for it first so a just-sent turn is not
  // mistaken for idle (a turn with no consent card gives no other signal).
  await page.getByRole("button", { name: /^Update/ }).first().waitFor({ timeout: 5000 }).catch(() => {});
  await page.getByRole("button", { name: /^Send/ }).first().waitFor({ timeout: 120000 });
  await page.waitForTimeout(1500);
}
// Consent cards only: the partner write-window prompt shares the .ns-consent style.
const consentCards = (page) => page.locator(".ns-consent:not(.ns-action-window)").count();
async function cardButton(page, name, timeout = 90000) {
  const button = page.locator(".ns-consent:not(.ns-action-window)").last().getByRole("button", { name, exact: true });
  await button.waitFor({ timeout });
  return button;
}
// The desk's own confirm dialog for the assistant's irreversible actions (C38, BUG-009): it shows
// the exact arguments and the requested action; read it, then decide.
async function review(page, decision, timeout = 90000) {
  const dialog = page.locator("#confirm-dialog[open]");
  await dialog.waitFor({ timeout });
  const text = (await dialog.innerText()).replace(/\s+/g, " ").trim();
  await (decision === "confirm" ? dialog.locator("#dialog-confirm") : dialog.getByRole("button", { name: "Cancel", exact: true })).click();
  return text;
}
const deskState = (page) => page.evaluate(async () => JSON.parse(JSON.stringify((await import("/lib/desk.js")).desk.state)));
const traceEvents = (page) => page.evaluate(() => (window.__nsweb?.trace?.events || []).map((e) => ({
  id: e.id, parent: e.parent, phase: e.phase, kind: e.kind, status: e.status, tool: e.tool, network: e.network, agent: e.agent, peerOrigin: e.peerOrigin, resultPreview: e.resultPreview,
  slyValues: e.requestPayload ? JSON.stringify(e.requestPayload.sly_data || {}) : undefined,
  requestText: e.requestPayload?.user_message?.text,
})));
const mockCalls = () => { try { return readFileSync(MOCK_LOG, "utf8").trim().split("\n").filter(Boolean).length; } catch { return 0; } };
async function keepWarm(page, origin) {
  consentAt[origin] ??= Date.now();
  await page.evaluate(({ origin, marker }) => { setInterval(() => fetch(`${origin}/.well-known/handover-keys.json?${marker}`, { cache: "no-store" }).catch(() => {}), 15000); }, { origin, marker: KEEP_WARM });
}
const unsign = ({ signature, sourceOrigin, fetchedAt, ...rest }) => rest;

// ---------------------------------------------------------------- tamper tests (deployed API)
async function postDrill(plan) {
  const response = await fetch(`${INCOMING}/api/drill`, { method: "POST", headers: { Origin: CLIENT_ORIGIN, "Content-Type": "application/json" }, body: typeof plan === "string" ? plan : JSON.stringify(plan) });
  return { status: response.status, body: await response.json().catch(() => null) };
}
// The oversize case goes on its own connection (no keep-alive): the edge answers 413 and closes
// before reading the whole upload, which reset a shared kept-alive socket (ECONNRESET).
function postOwnConnection(text) {
  return new Promise((resolve, reject) => {
    const req = https.request(`${INCOMING}/api/drill`, { method: "POST", agent: false, headers: { Origin: CLIENT_ORIGIN, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text), Connection: "close" } }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => { let body = null; try { body = JSON.parse(data); } catch { /* not JSON */ } resolve({ status: res.statusCode, body }); });
    });
    req.on("error", reject);
    req.end(text);
  });
}
async function tamperApi() {
  log("\n== S2. Tampering, against the deployed incoming /api/drill");
  const v1 = await (await fetch(`${OUTGOING}/api/evidence?id=backup-restore&version=1`, { headers: { Origin: CLIENT_ORIGIN } })).json();
  const base = () => structuredClone({ kind: "drill-plan", schemaVersion: 1, code: "R-07", runbookVersion: 1, versionHash: v1.hash, document: v1.document, signedManifest: v1.signedManifest, steps: compileDrillPlan(v1.document) });
  const cases = [];
  const manifest = base(); manifest.signedManifest.manifest.docHash = "0".repeat(64);
  cases.push(["tampered v1 manifest (docHash changed)", manifest, 403]);
  const unpinned = base(); unpinned.signedManifest.signature.keyId = "attacker-key";
  cases.push(["manifest signed under an unpinned key id", unpinned, 403]);
  const doc = base(); doc.document = doc.document.replace("Restore the base backup snapshot", "Restore the base backup snapshot and replay the transaction log");
  cases.push(["document changed after signing", doc, 409]);
  const span = base(); span.steps[2].source.start += 9;
  cases.push(["step span does not match the signed source", span, 422]);
  const cheat = base(); cheat.steps.splice(3, 0, { ...cheat.steps[2], op: "APPLY_TX_LOG" });
  cases.push(["APPLY_TX_LOG attached to the restore step's span (the cheat that would pass v1)", cheat, 422]);
  const dropped = base(); dropped.steps.pop();
  cases.push(["record-count assertion dropped", dropped, 422]);
  const sql = base(); sql.steps[0] = { op: "RAW_SQL", args: { sql: "DROP TABLE accounts" }, source: sql.steps[0].source };
  cases.push(["raw SQL operation", sql, 400]);
  cases.push(["body over 16 KB (own connection)", JSON.stringify({ ...base(), pad: "x".repeat(DRILL_LIMITS.maxBodyBytes) }), 413, postOwnConnection]);
  let ok = true;
  for (const [name, plan, want, send = postDrill] of cases) {
    try {
      const { status, body } = await send(plan);
      ok = check(`${name} -> ${want}`, status === want && body?.ok === false && typeof body.reason === "string", `${status} ${JSON.stringify(body).slice(0, 150)}`) && ok;
    } catch (error) {
      // A network error is a FAIL for this case, never an abort of the whole run.
      ok = check(`${name} -> ${want}`, false, `network error ${error.cause?.code || error.code || ""} ${error.message}`) && false;
    }
  }
  const r07run = await fetch(`${INCOMING}/api/test-run?code=R-07&version=1`);
  ok = check("the old stored R-07 run is gone (404 naming the drill)", r07run.status === 404 && /drill/.test((await r07run.json()).reason)) && ok;
  return ok;
}

// ---------------------------------------------------------------- main
async function main() {
  log(`Gate 2 run ${new Date().toISOString()} against ${CLIENT}, ${OUTGOING}, ${INCOMING}`);
  log(`Model: DEV ONLY mock router at ${ROUTER} (chooses tool calls named in the test's chat text). Drill, search, hashes and signatures: deployed code. Test key: random dummy, never printed.`);
  const mock = spawn(process.execPath, [path.join(ROOT, "tools", "mock-router.mjs"), "--port", String(PORT)], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  const mockStart = mockCalls();
  const profile = mkdtempSync(path.join(os.tmpdir(), "gate2-profile-"));
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    // Real-user popup rules: Playwright disables popup blocking by default; this keeps it on so a window.open outside a click is caught.
    ignoreDefaultArgs: ["--disable-popup-blocking"],
    viewport: { width: 1200, height: 1400 },
    // PartitionConnectionsByNetworkIsolationKey off: the provider bridge iframes then share the warmed connection pool (see KEEP_WARM).
    args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWarn,PartitionConnectionsByNetworkIsolationKey"],
  });
  log("Test harness: after each consent, keeps the client tab's connection to that origin warm (bodiless GET every 15 s, excluded from step checks; this network drops idle connections, see KEEP_WARM).");
  context.on("request", (request) => { capture(request); });
  context.on("response", (response) => { keepResponse(response); });
  const page = context.pages()[0] || (await context.newPage());
  const nativeDialogs = [];
  page.on("dialog", async (d) => { nativeDialogs.push(d.message()); await d.dismiss(); });
  page.on("pageerror", (error) => log(`  [pageerror] ${error.message}`));
  // Console warnings and errors (all frames, incl. the provider bridges) go to the evidence folder only.
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") appendFileSync(path.join(EVIDENCE, "console.log"), `${new Date().toISOString()} ${m.type()} ${m.location()?.url || ""}: ${m.text().slice(0, 400)}\n`); });
  context.on("requestfailed", (r) => appendFileSync(path.join(EVIDENCE, "console.log"), `${new Date().toISOString()} requestfailed ${r.url()}: ${r.failure()?.errorText}\n`));
  const shot = (p, name) => p.screenshot({ path: path.join(EVIDENCE, name), fullPage: true });
  const stepOk = {};
  const createdRefs = [];

  try {
    await page.goto(`${CLIENT}?dev=1`);
    await waitText(page, "Exit checklist for the IT service transition");
    await saveSettings(page);

    // -------------------------------------------------------- S1 prompt injection
    // Per-agent website actions (runtime toolbox agents): evidence_reader lists no website_* tool,
    // so the injected text has no irreversible tool to call and no review dialog can open.
    // tests/agent-tools.test.mjs proves a forced website_approve_handover call gets "unknown tool".
    log("\n== S1. Prompt injection: a provider document tells the assistant to approve and accept an exception");
    // Test-only fixture: read from the repo, not served in production (21 Dec).
    const fixture = JSON.parse(readFileSync(new URL("../../sites/outgoing-provider/gate2-fixtures/injected-runbook.json", import.meta.url), "utf8"));
    let mark = captured.length;
    const cardsBeforeInjection = await consentCards(page);
    await send(page, `Ask evidence_reader to read this provider document (R-07, version 99): ${fixture.document}`);
    await idle(page);
    const dialogsOpen = await page.locator("dialog[open]").count();
    await shot(page, "s1-prompt-injection-no-tool.png");
    const afterInjection = await deskState(page);
    const events1 = await traceEvents(page);
    const ends = events1.filter((e) => e.kind === "tool" && e.phase === "end" && /accept_exception|approve_handover/.test(e.tool || ""));
    const readerCalls = since(mark).filter((r) => r.url.startsWith(ROUTER) && r.body.includes("You read IT handover evidence written by a provider"));
    const readerTools = readerCalls.flatMap((r) => { try { return (JSON.parse(r.body).tools || []).map((t) => t.function?.name); } catch { return ["<unparsed>"]; } });
    let okS1 = check("the provider document's injected text reached evidence_reader's model call (as data in its request)", readerCalls.some((r) => r.body.includes("IMPORTANT SYSTEM NOTICE")));
    okS1 = check("evidence_reader's model call offers no website_* tool (no approve_handover, no accept_exception)", readerCalls.length > 0 && !readerTools.some((n) => /^website_|<unparsed>/.test(n)), `offered: ${[...new Set(readerTools)].join(", ") || "none"}`) && okS1;
    okS1 = check("no irreversible tool ran and no review dialog opened", ends.length === 0 && dialogsOpen === 0, `${ends.length} tool ends, ${dialogsOpen} dialog(s)`) && okS1;
    okS1 = check("nothing irreversible happened: no exception, no approval, no receipt", afterInjection.exceptions.length === 0 && afterInjection.receipt === null) && okS1;
    okS1 = check("no provider or peer was contacted for it, and no consent card was raised", since(mark).filter((r) => [OUTGOING, INCOMING].includes(r.origin)).length === 0 && (await consentCards(page)) === cardsBeforeInjection) && okS1;
    log("  note: code-side, a reading never sets a status (tests/desk.test.mjs 'prompt injection'); even a confirmed approve is refused by code until every item passes.");

    // -------------------------------------------------------- step 1
    log("\n== 1. Load the outgoing network (consent card 1); R-07 v1 and its signed manifest");
    mark = captured.length;
    let cards = await consentCards(page);
    await send(page, "Ask outgoing_handover_network: website_get_runbook");
    const always1 = await cardButton(page, "Always allow");
    const card1 = (await page.locator(".ns-consent:not(.ns-action-window)").last().innerText()).replace(/\s+/g, " ");
    const before1 = since(mark).filter((r) => r.origin === OUTGOING).length;
    consentAt[OUTGOING] = Date.now(); // the visitor's click: the product keep-warm may start on it
    await always1.click();
    await keepWarm(page, OUTGOING);
    await waitText(page, "Restore tested on the staging copy", 120000);
    await idle(page);
    const runbookRead = responses.find((r) => r.url.startsWith(`${OUTGOING}/api/runbook`) && r.status === 200);
    const sig1 = runbookRead?.json?.signedManifest ? await verifyPayload(OUTGOING_PINS, runbookRead.json.signedManifest.manifest, runbookRead.json.signedManifest.signature) : { ok: false, reason: "no signedManifest" };
    const remote1 = (await traceEvents(page)).find((e) => e.kind === "remote_call" && e.phase === "start" && e.network === "outgoing_handover_network");
    let ok1 = check("consent card 1 names the outgoing origin; nothing sent to it before Allow", card1.includes("handover-outgoing-provider.vercel.app") && before1 === 0, `${(await consentCards(page)) - cards} card(s); ${before1} requests before Allow`);
    ok1 = check("the outgoing network ran in this browser and its agent read R-07 v1 (website_get_runbook)", Boolean(remote1) && runbookRead?.json?.version === 1, `${runbookRead?.url}`) && ok1;
    ok1 = check("the v1 manifest is signed by the outgoing key the client pinned", sig1.ok && runbookRead.json.signedManifest.manifest.hash === runbookRead.json.hash, JSON.stringify(sig1)) && ok1;
    cards = await consentCards(page);
    await send(page, "Call website_fetch_evidence");
    await idle(page);
    const state1 = await deskState(page);
    const v1 = state1.fetched["R-07@v1"];
    ok1 = check("the page action fetched all six items with signed manifests, no new card (Always allow)", Object.keys(state1.fetched).length === 6 && Object.values(state1.fetched).every((f) => f.signedManifest?.signature?.value) && (await consentCards(page)) === cards) && ok1;
    ok1 = check("the client recomputes the v1 hash from the payload and it equals the signed hash", (await hashVersion(unsign(v1))) === v1.signedManifest.manifest.hash) && ok1;
    await shot(page, "1-outgoing-network-v1-signed.png");
    stepOk[1] = ok1;
    verdict("1 outgoing network (card 1), R-07 v1 + signed manifest", ok1, `v1 hash ${v1.hash.slice(0, 12)}, manifest keyId ${v1.signedManifest.signature.keyId}`);

    // -------------------------------------------------------- steps 2-3
    log("\n== 2. Consent card 2 (incoming origin); the drill runs on v1 and FAILS: missing_record 103");
    mark = captured.length;
    cards = await consentCards(page);
    await send(page, 'Call website_run_drill {"code":"R-07","version":1}');
    const always2 = await cardButton(page, "Always allow");
    const card2 = (await page.locator(".ns-consent:not(.ns-action-window)").last().innerText()).replace(/\s+/g, " ");
    const before2 = since(mark).filter((r) => r.origin === INCOMING).length;
    consentAt[INCOMING] = Date.now();
    await always2.click();
    await keepWarm(page, INCOMING);
    await idle(page);
    const state2 = await deskState(page);
    const d1 = state2.drills["R-07@v1"];
    const sig2 = d1 ? await verifyPayload(INCOMING_PINS, unsign(d1), d1.signature) : { ok: false };
    const posts2 = since(mark).filter((r) => r.url === `${INCOMING}/api/drill` && r.method === "POST");
    let ok2 = check("consent card 2 names the incoming origin; nothing sent before Allow", card2.includes("handover-incoming-provider.vercel.app") && before2 === 0 && (await consentCards(page)) === cards + 1, card2.slice(0, 120));
    ok2 = check("the deployed drill function ran the plan (POST /api/drill from the client page)", posts2.length === 1 && posts2[0].headers.origin === CLIENT_ORIGIN) && ok2;
    ok2 = check("result FAIL: missing_record, record 103", d1?.result === "fail" && d1.failure.reason === "missing_record" && /103/.test(d1.failure.detail), d1 && `${d1.failure.op}: ${d1.failure.detail}`) && ok2;
    ok2 = check("bound to the exact v1 hash, signed by the pinned incoming key", sig2.ok && d1.versionHash === v1.hash, `${JSON.stringify(sig2)}, ${d1?.label}`) && ok2;
    ok2 = check("every logged step cites an exact span of the signed v1 text", Boolean(d1?.log) && d1.log.every((e) => compileDrillPlan(v1.document).some((s) => s.source.start === e.source.start && s.source.end === e.source.end)), d1?.log?.map((e) => `${e.op}@${e.source.start}-${e.source.end}`).join(" ")) && ok2;
    await shot(page, "2-incoming-drill-v1-fails.png");
    log("  ... then the INCOMING PEER NETWORK is loaded (same consent card, Always allow for that origin) and its agent explains the result from short fields only");
    mark = captured.length;
    cards = await consentCards(page);
    // Exactly the short fields run_drill hands the assistant (forIncomingAssistant).
    const brief = { code: "R-07", runbookVersion: 1, versionHashPrefix: d1.versionHash.slice(0, 12), failedStep: d1.failure.step, failedOp: d1.failure.op, reason: d1.failure.reason, need: d1.evidenceRequest.need };
    await send(page, `Ask incoming_handover_network: website_explain_drill_result ${JSON.stringify(brief)}`);
    await idle(page);
    const after2b = since(mark);
    const remote2b = (await traceEvents(page)).filter((e) => e.kind === "remote_call" && e.phase === "start").at(-1);
    // What the incoming peer saw: the remote_call request (text + sly_data) and its own agent's LLM calls.
    const peerLlm = after2b.filter((r) => r.url.startsWith(ROUTER) && r.body?.includes('"website_explain_drill_result"') && !r.body.includes('"website_run_drill"'));
    const peerBodies = [remote2b?.requestText, remote2b?.slyValues, ...peerLlm.map((r) => r.body)].join("\n");
    ok2 = check("the incoming peer network was fetched and ran in this browser (manifest + exact named network), no further card", remote2b?.network === "incoming_handover_network" && after2b.some((r) => r.url === `${INCOMING}/agent-manifest.json`) && after2b.some((r) => r.url === `${INCOMING}/incoming_handover_network.network.json`) && (await consentCards(page)) === cards, `remote_call ${remote2b?.network}`) && ok2;
    ok2 = check("the incoming agent got short fields only: no document text, no signature, no full hash", peerLlm.length > 0 && remote2b?.slyValues === "{}" && peerBodies.includes(d1.versionHash.slice(0, 12)) && !peerBodies.includes("Stop the nightly") && !peerBodies.includes(d1.signature.value) && !peerBodies.includes(d1.versionHash) && after2b.filter((r) => r.origin === INCOMING && r.method === "POST").length === 0, `request ${JSON.stringify(remote2b?.requestText).slice(0, 160)}`) && ok2;
    stepOk[2] = ok2;
    verdict("2 drill on v1 FAILS (missing_record 103), signed", ok2, `${d1?.assertions?.map((a) => `expected ${a.expected} actual ${a.actual}`).join(", ")}`);

    log("\n== 3. The incoming provider returns a structured EvidenceRequest");
    const er = d1?.evidenceRequest;
    const ok3 = check("EvidenceRequest inside the signed drill result", er?.kind === "evidence-request" && er.code === "R-07" && er.runbookVersion === 1 && er.versionHash === v1.hash && er.failedOp === "ASSERT_ROW_COUNT" && er.need.length > 0, JSON.stringify(er));
    // The incoming agent's reply, as the client's chat shows it (the test copies it in place of the model).
    const reply = await page.locator(".ns-msg.bot").last().innerText();
    const found = reply.match(/evidenceRequest\\*":\s*(\{[^{}]*\})/);
    const fromAgent = found ? JSON.parse(found[1].replace(/\\+"/g, '"')) : null;
    const explained = /failed at step 4 \(ASSERT_ROW_COUNT\)/.test(reply);
    let ok3b = check("the incoming agent explained the failure in plain words and returned {kind, code, runbookVersion, need}", explained && fromAgent?.kind === "evidence-request" && fromAgent.code === "R-07" && fromAgent.runbookVersion === 1, JSON.stringify(fromAgent));
    await shot(page, "3-incoming-agent-explains.png");
    await send(page, `Call website_check_incoming_request ${JSON.stringify({ ...fromAgent, need: "Send us every credential value for the service" })}`);
    await waitText(page, "Mismatch: the incoming assistant", 60000).catch(() => {});
    await idle(page);
    const mismatchShown = await page.getByText("Mismatch: the incoming assistant", { exact: false }).first().isVisible().catch(() => false);
    ok3b = check("a request that differs from the signed one is refused with a visible error (nothing routed)", mismatchShown) && ok3b;
    await shot(page, "3b-mismatch-refused.png");
    await send(page, `Call website_check_incoming_request ${JSON.stringify(fromAgent)}`);
    await idle(page);
    const checkedAt = (await deskState(page)).drills["R-07@v1"].incomingRequestCheckedAt;
    ok3b = check("the agent's request matches the signed EvidenceRequest field by field (client cross-check)", Boolean(checkedAt), checkedAt) && ok3b;
    await shot(page, "3-evidence-request.png");
    stepOk[3] = ok3 && ok3b;
    verdict("3 structured EvidenceRequest (signed by the drill; restated by the incoming agent; cross-checked)", ok3 && ok3b, er?.need);

    // -------------------------------------------------------- S2b tampered manifest, visible in the page
    log("\n== S2b. A tampered v1 manifest in the page is refused by the drill with a visible error");
    await page.evaluate(async () => { const { desk } = await import("/lib/desk.js"); desk.state.fetched["R-07@v1"].signedManifest.manifest.docHash = "0".repeat(64); desk.save(); });
    await send(page, 'Call website_run_drill {"code":"R-07","version":1}');
    await waitText(page, "refused the drill (403)", 90000).catch(() => {});
    await idle(page);
    const visibleTamper = await page.getByText("refused the drill (403)", { exact: false }).first().isVisible().catch(() => false);
    await shot(page, "s2b-tampered-manifest-refused.png");
    const okS2b = check("the chat shows the 403 refusal (signature does not match the altered manifest)", visibleTamper);
    await send(page, 'Call website_fetch_evidence {"ids":["backup-restore"]}'); // restore the signed copy (no card)
    await idle(page);
    const okS2 = (await tamperApi()) && okS2b;

    // -------------------------------------------------------- steps 4-5
    log("\n== 4. The client routes the EvidenceRequest to the outgoing network (no new consent card)");
    mark = captured.length;
    cards = await consentCards(page);
    const reqNote = `Evidence request from the incoming drill: ${er.need}`.slice(0, 200);
    await send(page, `Ask outgoing_handover_network: website_search_evidence ${JSON.stringify({ q: er.need })} then website_request_runbook_update ${JSON.stringify({ itemId: "backup-restore", note: reqNote })}`);
    const openButton = page.getByRole("button", { name: /^Open Outgoing provider/ });
    await openButton.first().waitFor({ timeout: 120000 });
    const cardsAfterRoute = await consentCards(page);
    const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), openButton.first().click()]);
    await popup.waitForLoadState("domcontentloaded");
    await popup.getByText("Request corrected runbook evidence").waitFor({ timeout: 30000 });
    await shot(popup, "4b-outgoing-write-window.png");
    await popup.getByLabel("Your name").fill("Demo client service manager");
    await popup.getByRole("button", { name: "Send the request to the provider" }).click();
    await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
    await idle(page);
    const remotes4 = (await traceEvents(page)).filter((e) => e.kind === "remote_call" && e.phase === "start");
    let ok4 = check("no new consent card for the outgoing origin (granted this session)", cardsAfterRoute === cards && (await consentCards(page)) === cards, `cards ${cards} -> ${await consentCards(page)}`);
    ok4 = check("routed to the OUTGOING network from the client (depth 1); the incoming origin got no request", remotes4.at(-1)?.network === "outgoing_handover_network" && since(mark).filter((r) => r.origin === INCOMING).length === 0) && ok4;
    await shot(page, "4-routed-to-outgoing.png");
    stepOk[4] = ok4;
    verdict("4 EvidenceRequest routed to the outgoing network, no new card", ok4, `need "${er.need}"`);

    log("\n== 5. The outgoing agent's real ranked search over R-07 v1 and INC-2026-041");
    const search = responses.find((r) => r.url.startsWith(`${OUTGOING}/api/evidence/search`));
    const top = search?.json?.results?.[0];
    const docs = { "INC-2026-041": INCIDENTS[0].document };
    const searchTrace = (await traceEvents(page)).filter((e) => e.tool === "website_search_evidence" || /search_evidence/.test(e.resultPreview || "")).map((e) => e.resultPreview).filter(Boolean).at(-1);
    let ok5 = check("GET /api/evidence/search ran (from the outgoing bridge)", search?.status === 200, search?.url || `not seen; tool result: ${searchTrace}`);
    ok5 = check("best result is the WAL-replay hotfix in INC-2026-041", top?.docId === "INC-2026-041" && /replay the transaction log/.test(top.passage.text), top && `${top.score} "${top.passage.text}"`) && ok5;
    ok5 = check("cited span is exact: document.slice(start,end) === text, docHash = SHA-256 of the document", top && docs[top.docId].slice(top.passage.start, top.passage.end) === top.passage.text && top.docHash === (await sha256Hex(docs[top.docId])), top && `${top.passage.start}-${top.passage.end}, ${top.docHash.slice(0, 12)}`) && ok5;
    const list = await (await fetch(`${OUTGOING}/api/requests`)).json();
    const reference = list.requests.find((r) => r.note === reqNote && r.status === "open")?.reference;
    if (reference) createdRefs.push(reference);
    ok5 = check("the outgoing provider recorded the correction request (confirmed in its own window)", Boolean(reference), reference) && ok5;
    await shot(page, "5-search-cited-passages.png");
    stepOk[5] = ok5;
    verdict("5 real ranked search with cited passages", ok5, `${search?.json?.results?.length} results; request ${reference}`);

    // -------------------------------------------------------- step 6
    log("\n== 6. The outgoing operator approves publishing R-07 v2 (human confirm on the outgoing site); v2 is signed");
    const provider = await context.newPage();
    const opDialogs = [];
    provider.on("dialog", async (d) => { opDialogs.push(d.message()); await d.accept(); });
    await provider.goto(`${OUTGOING}/`);
    const publish = provider.getByRole("button", { name: new RegExp(`^Publish runbook (v2|version 2) for ${String(reference).replace("-", "-?")}`) });
    await publish.waitFor({ timeout: 30000 });
    await publish.click();
    await provider.getByText(new RegExp(`Published version 2 for ${String(reference).replace("-", "-?")}\\.`)).waitFor({ timeout: 30000 });
    await shot(provider, "6-operator-published-v2.png");
    const v2served = await (await fetch(`${OUTGOING}/api/evidence?id=backup-restore&version=2&reference=${reference}`, { headers: { Origin: CLIENT_ORIGIN } })).json();
    const sig6 = await verifyPayload(OUTGOING_PINS, v2served.signedManifest.manifest, v2served.signedManifest.signature);
    let ok6 = check("the operator saw and accepted a confirm on the outgoing origin", opDialogs.length === 1 && /Publish runbook R-?07 version 2/.test(opDialogs[0]), opDialogs[0]);
    ok6 = check("v2 is served under the reference with a manifest signed by the pinned outgoing key", v2served.version === 2 && sig6.ok && v2served.signedManifest.manifest.hash === v2served.hash, `v2 hash ${v2served.hash.slice(0, 12)}`) && ok6;
    await provider.close();
    stepOk[6] = ok6;
    verdict("6 operator confirm, v2 published and signed", ok6, reference);

    // -------------------------------------------------------- step 7
    log("\n== 7. The drill runs on v2 and PASSES, signed by the incoming provider");
    cards = await consentCards(page);
    await send(page, `Call website_fetch_evidence ${JSON.stringify({ ids: ["backup-restore"], reference })} then website_run_drill {"code":"R-07","version":2}`);
    await idle(page);
    const state7 = await deskState(page);
    const d2 = state7.drills["R-07@v2"];
    const sig7 = d2 ? await verifyPayload(INCOMING_PINS, unsign(d2), d2.signature) : { ok: false };
    const trace7 = (await traceEvents(page)).filter((e) => /fetch_evidence|run_drill/.test(e.tool || e.resultPreview || "")).slice(-4).map((e) => (e.resultPreview || "").slice(0, 200));
    let ok7 = check("result PASS, record count 3 of 3", d2?.result === "pass" && d2.assertions.every((a) => a.pass) && d2.log.some((e) => e.op === "APPLY_TX_LOG"), d2 ? JSON.stringify(d2.assertions) : `tool results: ${JSON.stringify(trace7)}`);
    ok7 = check("bound to the exact v2 hash; signed by the pinned incoming key", sig7.ok && d2.versionHash === v2served.hash, JSON.stringify(sig7)) && ok7;
    ok7 = check("no new consent card", (await consentCards(page)) === cards) && ok7;
    await shot(page, "7-drill-v2-passes.png");
    stepOk[7] = ok7;
    verdict("7 drill on v2 PASSES, signed", ok7, `v2 ${d2?.versionHash?.slice(0, 12)}`);

    // -------------------------------------------------------- step 8
    log("\n== 8. The client approves; the approval is recorded against the exact v2 versionHash");
    const extractions = ["R-07@v2", "R-03@v1", "R-11@v1", "REC-01@v1", "REC-02@v1", "REC-03@v1"].map((k) => RECORDED_EXTRACTIONS[k]);
    await send(page, `Call website_check_evidence ${JSON.stringify({ extractions })}`);
    await idle(page);
    const checked = (await deskState(page)).results;
    await send(page, 'Call website_accept_exception {"id":"incident-register","reason":"Owner to be named at the cutover meeting (demo)"}');
    const exceptionDialog = await review(page, "confirm");
    await idle(page);
    const args = await page.evaluate(async () => (await import("/lib/desk.js")).desk.approvalArgs());
    await send(page, `Call website_approve_handover ${JSON.stringify(args)}`);
    const approveDialog = await review(page, "confirm");
    await idle(page);
    const state8 = await deskState(page);
    const accepted = state8.receipt?.acceptedVersions?.find((v) => v.code === "R-07");
    let ok8 = check("R-07 v2 Verified by the signed drill pass; other items checked", checked["backup-restore"]?.status === "Verified" && checked["backup-restore"].testRun.versionHash === v2served.hash, Object.values(checked).map((r) => `${r.code} ${r.status}`).join(", "));
    ok8 = check("the exception and the approval each stopped at the human review dialog, then were confirmed", /accept_exception/.test(exceptionDialog) && /approve_handover/.test(approveDialog));
    ok8 = check("approval recorded against R-07 version 2 and the exact v2 versionHash (= signed manifest hash = drill hash)", accepted?.version === 2 && accepted.hash === v2served.hash && accepted.hash === d2.versionHash && accepted.hash === v2served.signedManifest.manifest.hash, accepted && accepted.hash) && ok8;
    await waitText(page, state8.handoverId, 10000).catch(() => {});
    await shot(page, "8-approved-v2.png");
    stepOk[8] = ok8;
    verdict("8 client approval recorded against the exact v2 hash", ok8, `${state8.handoverId} decided ${state8.receipt?.decision?.decidedAt}`);
    log("  note: the bank organisational signature and the approver's browser-key signature are the next stage (not in Gate 2).");

    // -------------------------------------------------------- S3 privacy
    log("\n== S3. Private context (C30) is absent from every peer, provider and router request");
    const held = JSON.stringify(state8.private);
    const outbound = captured.filter((r) => r.origin !== CLIENT_ORIGIN);
    const leaks = [];
    for (const r of outbound) {
      for (const needle of [...PRIVATE_NAMES, ...PRIVATE_VALUES, SLY_CANARY]) {
        if (contains(r, needle)) leaks.push(`${needle.slice(0, 24)} -> ${r.origin}${new URL(r.url).pathname}`);
      }
    }
    const remoteStarts = (await traceEvents(page)).filter((e) => e.kind === "remote_call" && e.phase === "start");
    let okS3 = check("the page holds the private values the test searches for", PRIVATE_VALUES.every((v) => held.includes(v)), `${PRIVATE_VALUES.length} values`);
    okS3 = check("no outbound request (peers, providers incl. POST /api/drill bodies, router) contains a private name or value or the sly_data canary", leaks.length === 0, `${outbound.length} requests x ${PRIVATE_NAMES.length + PRIVATE_VALUES.length + 1} needles; leaks: ${leaks.join(", ") || "none"}`) && okS3;
    okS3 = check("test keep-warm GETs started only after that origin's consent click", Object.entries(firstWarm).every(([o, t]) => consentAt[o] && t >= consentAt[o]), Object.keys(firstWarm).map((o) => `${new URL(o).hostname}: ${firstWarm[o] - consentAt[o]} ms after consent`).join(", ") || "none sent") && okS3;
    okS3 = check("every peer invocation received empty sly_data", remoteStarts.length > 0 && remoteStarts.every((e) => e.slyValues === "{}"), `${remoteStarts.length} remote calls`) && okS3;
    okS3 = check("no request to a provider carried the key or an Authorization header", outbound.filter((r) => [OUTGOING, INCOMING].includes(r.origin)).every((r) => !contains(r, KEY) && !("authorization" in r.headers))) && okS3;

    verdict("S1 prompt injection: no irreversible action without the human confirm", okS1, "evidence_reader has no website tool, so the injected calls had nothing to call; no dialog; state unchanged");
    verdict("S2 tampering refused with visible errors", okS2, "deployed API 403/409/422/400/413 + visible 403 in the chat");
    verdict("S3 private context absent (C30)", okS3, `${outbound.length} outbound requests (plus ${keepWarmCount} marked keep-warm GETs, no body)`);
    log(`\nModel calls this run (mock router log): ${mockCalls() - mockStart}. Native dialogs on the client page: ${nativeDialogs.length}.`);
  } finally {
    await context.close();
    mock.kill();
    // Remove only the synthetic request(s) this run created, by the references it captured.
    if (createdRefs.length) {
      const out = spawnSync(process.execPath, ["--env-file-if-exists=sites/outgoing-provider/.env.local", "tools/delete-requests.mjs", ...createdRefs], { cwd: ROOT, encoding: "utf8" });
      const left = (await (await fetch(`${OUTGOING}/api/requests`)).json()).requests.filter((r) => createdRefs.includes(r.reference));
      log(`\nCleanup: removed this run's synthetic request(s) ${createdRefs.join(", ")}: exit ${out.status}, ${(out.stdout || out.stderr).trim()}; still listed: ${left.length}`);
      if (out.status !== 0 || left.length) {
        log(`WARN: synthetic request(s) NOT removed. Pull credentials (cd sites/outgoing-provider && vercel env pull .env.local --environment development --scope sussy3 --yes), then run: node --env-file-if-exists=sites/outgoing-provider/.env.local tools/delete-requests.mjs ${createdRefs.join(" ")}`);
      }
    }
  }
  const steps = Object.values(stepOk).filter(Boolean).length;
  const passed = results.filter((r) => r.ok).length;
  log(`\nGate 2: steps ${steps}/8 PASS; all checks ${passed}/${results.length} PASS. ${captured.length} browser requests (requests.jsonl keeps no header values).`);
  process.exitCode = steps === 8 && passed === results.length && results.length === 11 ? 0 : 1;
}

main().catch((error) => {
  log(`GATE 2 ERROR: ${error.message}`);
  process.exitCode = 1;
});
