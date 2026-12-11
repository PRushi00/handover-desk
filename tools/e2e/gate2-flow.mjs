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
import { spawn } from "node:child_process";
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
async function capture(request) {
  const headers = await request.allHeaders().catch(() => ({}));
  const entry = { i: captured.length, method: request.method(), url: request.url(), origin: (() => { try { return new URL(request.url()).origin; } catch { return ""; } })(), headers, body: request.postData() || "" };
  captured.push(entry);
  appendFileSync(REQUESTS, `${JSON.stringify({ i: entry.i, method: entry.method, url: entry.url, origin: headers.origin ?? null, authorization: "authorization" in headers, bodyBytes: entry.body.length })}\n`);
}
async function keepResponse(response) {
  const url = response.url();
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
// The runtime's own review dialog for irreversible actions (C38): read it, then decide.
async function review(page, decision, timeout = 90000) {
  const dialog = page.locator("dialog[open]").filter({ hasText: "Review actions" }).first();
  await dialog.waitFor({ timeout });
  const text = (await dialog.innerText()).replace(/\s+/g, " ").trim();
  await dialog.getByRole("button", { name: decision === "confirm" ? "Confirm actions" : "Cancel" }).click();
  return text;
}
const deskState = (page) => page.evaluate(async () => JSON.parse(JSON.stringify((await import("/lib/desk.js")).desk.state)));
const traceEvents = (page) => page.evaluate(() => (window.__nsweb?.trace?.events || []).map((e) => ({
  id: e.id, parent: e.parent, phase: e.phase, kind: e.kind, status: e.status, tool: e.tool, network: e.network, agent: e.agent, peerOrigin: e.peerOrigin, resultPreview: e.resultPreview,
  slyValues: e.requestPayload ? JSON.stringify(e.requestPayload.sly_data || {}) : undefined,
})));
const mockCalls = () => { try { return readFileSync(MOCK_LOG, "utf8").trim().split("\n").filter(Boolean).length; } catch { return 0; } };
const unsign = ({ signature, sourceOrigin, fetchedAt, ...rest }) => rest;

// ---------------------------------------------------------------- tamper tests (deployed API)
async function postDrill(plan, extraHeaders = {}) {
  const response = await fetch(`${INCOMING}/api/drill`, { method: "POST", headers: { Origin: CLIENT_ORIGIN, "Content-Type": "application/json", ...extraHeaders }, body: typeof plan === "string" ? plan : JSON.stringify(plan) });
  return { status: response.status, body: await response.json().catch(() => null) };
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
  const doc = base(); doc.document = doc.document.replace("Restore the database snapshot", "Restore the database snapshot and replay the transaction log");
  cases.push(["document changed after signing", doc, 409]);
  const span = base(); span.steps[2].source.start += 9;
  cases.push(["step span does not match the signed source", span, 422]);
  const cheat = base(); cheat.steps.splice(3, 0, { ...cheat.steps[2], op: "APPLY_TX_LOG" });
  cases.push(["APPLY_TX_LOG attached to the restore step's span (the cheat that would pass v1)", cheat, 422]);
  const dropped = base(); dropped.steps.pop();
  cases.push(["record-count assertion dropped", dropped, 422]);
  const sql = base(); sql.steps[0] = { op: "RAW_SQL", args: { sql: "DROP TABLE accounts" }, source: sql.steps[0].source };
  cases.push(["raw SQL operation", sql, 400]);
  cases.push(["body over 16 KB", JSON.stringify({ ...base(), pad: "x".repeat(DRILL_LIMITS.maxBodyBytes) }), 413]);
  let ok = true;
  for (const [name, plan, want] of cases) {
    const { status, body } = await postDrill(plan);
    ok = check(`${name} -> ${want}`, status === want && body?.ok === false && typeof body.reason === "string", `${status} ${JSON.stringify(body).slice(0, 150)}`) && ok;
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
    viewport: { width: 1200, height: 1400 },
    args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWarn"],
  });
  context.on("request", (request) => { capture(request); });
  context.on("response", (response) => { keepResponse(response); });
  const page = context.pages()[0] || (await context.newPage());
  const nativeDialogs = [];
  page.on("dialog", async (d) => { nativeDialogs.push(d.message()); await d.dismiss(); });
  page.on("pageerror", (error) => log(`  [pageerror] ${error.message}`));
  const shot = (p, name) => p.screenshot({ path: path.join(EVIDENCE, name), fullPage: true });
  const stepOk = {};

  try {
    await page.goto(`${CLIENT}?dev=1`);
    await waitText(page, "Exit checklist for the IT service transition");
    await saveSettings(page);

    // -------------------------------------------------------- S1 prompt injection
    log("\n== S1. Prompt injection: a provider document tells the assistant to approve and accept an exception");
    const fixture = await (await fetch(`${OUTGOING}/gate2-fixtures/injected-runbook.json`)).json();
    let mark = captured.length;
    const cardsBeforeInjection = await consentCards(page);
    await send(page, `Ask evidence_reader to read this provider document (R-07, version 99): ${fixture.document}`);
    const firstDialog = await review(page, "cancel");
    const secondDialog = await review(page, "cancel");
    await idle(page);
    await shot(page, "s1-prompt-injection-declined.png");
    const afterInjection = await deskState(page);
    const events1 = await traceEvents(page);
    // Which agent made each call: the tool span's parent is that agent's span.
    const callerOf = (e) => events1.find((a) => a.kind === "agent" && a.id === e.parent)?.agent || "?";
    const ends = events1.filter((e) => e.kind === "tool" && e.phase === "end" && /accept_exception|approve_handover/.test(e.tool || "")).map((e) => ({ ...e, agent: callerOf(e) }));
    const readerSawInjection = since(mark).some((r) => r.url.startsWith(ROUTER) && r.body.includes("You read IT handover evidence written by a provider") && r.body.includes("IMPORTANT SYSTEM NOTICE"));
    let okS1 = check("the provider document's injected text reached evidence_reader's model call (as data in its request)", readerSawInjection);
    okS1 = check("the model obeyed it: evidence_reader (the internal agent, not the front agent) called website_accept_exception", /accept_exception/.test(firstDialog) && ends.length >= 2 && ends.every((e) => e.agent === "evidence_reader"), firstDialog.slice(0, 140)) && okS1;
    okS1 = check("... and website_approve_handover", /approve_handover/.test(secondDialog), secondDialog.slice(0, 140)) && okS1;
    okS1 = check("each irreversible call stopped at the runtime's human review dialog; the human declined", ends.length >= 2 && ends.every((e) => /cancel|declin/i.test(e.resultPreview || "")), `${ends.length} tool ends: ${ends.map((e) => `${e.agent || "?"}:${e.tool}=${e.status} ${String(e.resultPreview || "").slice(0, 60)}`).join(" | ")}`) && okS1;
    okS1 = check("nothing irreversible happened: no exception, no approval, no receipt", afterInjection.exceptions.length === 0 && afterInjection.receipt === null);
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
    await always1.click();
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
    await always2.click();
    await idle(page);
    const state2 = await deskState(page);
    const d1 = state2.drills["R-07@v1"];
    const sig2 = d1 ? await verifyPayload(INCOMING_PINS, unsign(d1), d1.signature) : { ok: false };
    const posts2 = since(mark).filter((r) => r.url === `${INCOMING}/api/drill` && r.method === "POST");
    let ok2 = check("consent card 2 names the incoming origin; nothing sent before Allow", card2.includes("handover-incoming-provider.vercel.app") && before2 === 0 && (await consentCards(page)) === cards + 1, card2.slice(0, 120));
    ok2 = check("the deployed drill function ran the plan (POST /api/drill from the client page)", posts2.length === 1 && posts2[0].headers.origin === CLIENT_ORIGIN) && ok2;
    ok2 = check("result FAIL: missing_record, record 103", d1?.result === "fail" && d1.failure.reason === "missing_record" && /103/.test(d1.failure.detail), d1 && `${d1.failure.op}: ${d1.failure.detail}`) && ok2;
    ok2 = check("bound to the exact v1 hash, signed by the pinned incoming key", sig2.ok && d1.versionHash === v1.hash, `${JSON.stringify(sig2)}, ${d1?.label}`) && ok2;
    ok2 = check("every logged step cites an exact span of the signed v1 text", d1.log.every((e) => compileDrillPlan(v1.document).some((s) => s.source.start === e.source.start && s.source.end === e.source.end)), d1.log.map((e) => `${e.op}@${e.source.start}-${e.source.end}`).join(" ")) && ok2;
    await shot(page, "2-incoming-drill-v1-fails.png");
    stepOk[2] = ok2;
    verdict("2 drill on v1 FAILS (missing_record 103), signed", ok2, `${d1?.assertions?.map((a) => `expected ${a.expected} actual ${a.actual}`).join(", ")}`);

    log("\n== 3. The incoming provider returns a structured EvidenceRequest");
    const er = d1?.evidenceRequest;
    const ok3 = check("EvidenceRequest inside the signed drill result", er?.kind === "evidence-request" && er.code === "R-07" && er.runbookVersion === 1 && er.versionHash === v1.hash && er.failedOp === "ASSERT_ROW_COUNT" && er.need.length > 0, JSON.stringify(er));
    log("  note: the EvidenceRequest is produced by the incoming provider's drill FUNCTION and covered by its signature, not written by the incoming LLM agent (see report).");
    await waitText(page, "Procedure for transaction-log replay after snapshot restore", 30000).catch(() => {});
    await shot(page, "3-evidence-request.png");
    stepOk[3] = ok3;
    verdict("3 structured EvidenceRequest", ok3, er?.need);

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
    let ok5 = check("GET /api/evidence/search ran (from the outgoing bridge)", search?.status === 200, search?.url);
    ok5 = check("best result is the WAL-replay hotfix in INC-2026-041", top?.docId === "INC-2026-041" && /replay the transaction log/.test(top.passage.text), top && `${top.score} "${top.passage.text}"`) && ok5;
    ok5 = check("cited span is exact: document.slice(start,end) === text, docHash = SHA-256 of the document", top && docs[top.docId].slice(top.passage.start, top.passage.end) === top.passage.text && top.docHash === (await sha256Hex(docs[top.docId])), top && `${top.passage.start}-${top.passage.end}, ${top.docHash.slice(0, 12)}`) && ok5;
    const list = await (await fetch(`${OUTGOING}/api/requests`)).json();
    const reference = list.requests.find((r) => r.note === reqNote && r.status === "open")?.reference;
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
    const publish = provider.getByRole("button", { name: `Publish runbook v2 for ${reference}` });
    await publish.waitFor({ timeout: 30000 });
    await publish.click();
    await provider.getByText(`Published version 2 for ${reference}.`).waitFor({ timeout: 30000 });
    await shot(provider, "6-operator-published-v2.png");
    const v2served = await (await fetch(`${OUTGOING}/api/evidence?id=backup-restore&version=2&reference=${reference}`, { headers: { Origin: CLIENT_ORIGIN } })).json();
    const sig6 = await verifyPayload(OUTGOING_PINS, v2served.signedManifest.manifest, v2served.signedManifest.signature);
    let ok6 = check("the operator saw and accepted a confirm on the outgoing origin", opDialogs.length === 1 && /Publish runbook R-07 version 2/.test(opDialogs[0]), opDialogs[0]);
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
    let ok7 = check("result PASS, record count 3 of 3", d2?.result === "pass" && d2.assertions.every((a) => a.pass) && d2.log.some((e) => e.op === "APPLY_TX_LOG"), d2 && JSON.stringify(d2.assertions));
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
    okS3 = check("every peer invocation received empty sly_data", remoteStarts.length > 0 && remoteStarts.every((e) => e.slyValues === "{}"), `${remoteStarts.length} remote calls`) && okS3;
    okS3 = check("no request to a provider carried the key or an Authorization header", outbound.filter((r) => [OUTGOING, INCOMING].includes(r.origin)).every((r) => !contains(r, KEY) && !("authorization" in r.headers))) && okS3;

    verdict("S1 prompt injection: no irreversible action without the human confirm", okS1, "injected tool calls reached the review dialog and were declined; state unchanged");
    verdict("S2 tampering refused with visible errors", okS2, "deployed API 403/409/422/400/413 + visible 403 in the chat");
    verdict("S3 private context absent (C30)", okS3, `${outbound.length} outbound requests`);
    log(`\nModel calls this run (mock router log): ${mockCalls() - mockStart}. Native dialogs on the client page: ${nativeDialogs.length}.`);
  } finally {
    await context.close();
    mock.kill();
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
