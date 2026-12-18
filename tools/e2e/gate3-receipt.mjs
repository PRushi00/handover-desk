// Gate 3: the signed Handover Receipt and the no-key path, on the DEPLOYED HTTPS origins.
//
//   node tools/e2e/gate3-receipt.mjs            (A + B + C)
//   GATE3_PARTS=A node tools/e2e/gate3-receipt.mjs
//
// A. Keyless mode, the whole scenario with NO key and NO model request: real reads, drill, search,
//    the provider's own write window, the operator's publish, signed approval (bank key on the
//    client function + this browser's approver key). Then the receipt is verified OFFLINE (CLI and
//    in-page), and a tampered byte, a swapped key and a v1 hash in place of v2 each fail with a
//    clear reason; every leaf of the real receipt is flipped once and must fail.
// B. Idle-connection stall: agent path (DEV ONLY mock router on a loopback port), consent to the
//    outgoing network, idle 65 s, then a bridge read. Stock browser connection partitioning stays ON;
//    only the product keep-warm (lib/keep-warm.js) runs.
// C. Control for B: the same, with the keep-warm requests blocked. Reported, not a pass condition
//    (the stall depends on the network).
// Evidence: tools/.tmp/evidence/gate3/. Each run deletes only the REQ it created.
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APPROVER_KEY_LABEL, KEYLESS_LABEL, LIMITS_LINE, RECEIPT_MEANING, RECORDED_EXTRACTION_LABEL, signPayload, verifyReceipt } from "../../contract/handover-contract.js";
import { RECEIPT_PINS } from "../../sites/client-desk/lib/pinned-keys.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, "..", "..");
const EVIDENCE = path.join(ROOT, "tools", ".tmp", "evidence", "gate3");
const LOG = path.join(EVIDENCE, "gate3.log");
mkdirSync(EVIDENCE, { recursive: true });
writeFileSync(LOG, "");

const CLIENT = (process.env.CLIENT_URL || "https://handover-client-desk.vercel.app/").replace(/\/?$/, "/");
const OUTGOING = "https://handover-outgoing-provider.vercel.app";
const INCOMING = "https://handover-incoming-provider.vercel.app";
const CLIENT_ORIGIN = new URL(CLIENT).origin;
const ORIGINS = [CLIENT_ORIGIN, OUTGOING, INCOMING];
const PARTS = (process.env.GATE3_PARTS || "ABC").toUpperCase();
const PORT = Number(process.env.MOCK_PORT || 9996);
const ROUTER = `http://127.0.0.1:${PORT}/v1`;
const KEY = `gate3-dummy-${randomBytes(12).toString("hex")}`; // never printed
const IDLE_MS = Number(process.env.IDLE_MS || 65000);

const results = [];
const createdRefs = [];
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

async function browser(name, extraArgs = []) {
  const profile = mkdtempSync(path.join(os.tmpdir(), `gate3-${name}-`));
  // No connection-partitioning flag: a stock browser. LocalNetworkAccess only lets the https page reach the loopback mock router (B, C).
  return chromium.launchPersistentContext(profile, { headless: true, viewport: { width: 1200, height: 1400 }, args: extraArgs });
}
const keyless = (page, step, ...args) => page.evaluate(async ({ step, args }) => {
  const { keyless } = await import("/lib/keyless.js");
  return JSON.parse(JSON.stringify(await keyless[step](...args)));
}, { step, args });
async function allowCard(page, timeout = 30000) {
  const button = page.locator(".ns-consent:not(.ns-action-window)").last().getByRole("button", { name: "Always allow", exact: true });
  await button.waitFor({ timeout });
  const text = (await page.locator(".ns-consent:not(.ns-action-window)").last().innerText()).replace(/\s+/g, " ");
  await button.click();
  return text;
}
// A step that raises a consent card: start it, answer the card, then take its result.
async function withCard(page, step, ...args) {
  const pending = keyless(page, step, ...args);
  const card = await allowCard(page);
  return { card, out: await pending };
}
function cli(file) {
  const out = spawnSync(process.execPath, [path.join(ROOT, "tools", "verify-receipt.mjs"), file], { encoding: "utf8" });
  return { status: out.status, text: `${out.stdout}${out.stderr}`.trim() };
}
function leafPaths(value, at = []) {
  return value !== null && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => leafPaths(v, [...at, k])) : [at];
}
function flipLeaf(receipt, at) {
  const copy = structuredClone(receipt);
  const parent = at.slice(0, -1).reduce((node, key) => node[key], copy);
  const old = parent[at.at(-1)];
  parent[at.at(-1)] = typeof old === "string" ? (old ? old.slice(0, -1) + (old.at(-1) === "x" ? "y" : "x") : "x") : typeof old === "number" ? old + 1 : typeof old === "boolean" ? !old : "x";
  return copy;
}

// ---------------------------------------------------------------- A. keyless flow + receipt
async function partA() {
  log("\n== A. Keyless mode: the whole scenario with no key and no model request");
  const context = await browser("keyless");
  const requests = [];
  context.on("request", (r) => requests.push({ url: r.url(), method: r.method() }));
  const page = context.pages()[0] || (await context.newPage());
  page.on("pageerror", (error) => log(`  [pageerror] ${error.message}`));
  const shot = (p, name) => p.screenshot({ path: path.join(EVIDENCE, name), fullPage: true });
  let receipt = null;
  try {
    page.on("dialog", (d) => { log(`  [native dialog, dismissed] ${d.message().slice(0, 120)}`); d.dismiss().catch(() => {}); });
    await page.goto(CLIENT);
    // Wait for site.js to finish wiring (desk.consent = the runtime's card), not just the engine:
    // before that, desk falls back to the browser's confirm(), which headless dismisses as a decline.
    await page.waitForFunction(() => /^Assistant (needs|connected)/.test(document.querySelector("#assistant-status")?.textContent || ""), null, { timeout: 60000 });
    const mode = await keyless(page, "on");
    let ok = check("keyless mode switched on, with its label", mode.active === true && mode.label === KEYLESS_LABEL, mode.label);

    const read = await withCard(page, "readEvidence");
    ok = check("1 read six items from the outgoing provider after consent card 1", read.out.items?.length === 6 && read.card.includes("handover-outgoing-provider.vercel.app"), `${read.out.items?.length} items`) && ok;
    const drill1 = await withCard(page, "runDrill", 1);
    ok = check("2 drill on v1 FAILS (missing_record), signature verified against the pin", drill1.out.result === "fail" && drill1.out.failure?.reason === "missing_record" && drill1.out.signature?.verified === true && drill1.card.includes("handover-incoming-provider.vercel.app"), drill1.out.failure?.detail) && ok;
    const explained = await keyless(page, "explainDrill", 1);
    ok = check("3 recorded incoming reply, labelled, cross-checked against the signed request", explained.ok === true && explained.label === KEYLESS_LABEL, explained.evidenceRequest?.need) && ok;
    const search = await keyless(page, "searchOutgoing", 1);
    ok = check("5 real ranked search: INC-2026-041 first", search.results?.[0]?.docId === "INC-2026-041", `${search.results?.[0]?.docId} ${search.results?.[0]?.score}`) && ok;

    // 4: the provider's own write window (popup on the outgoing origin), confirmed by the visitor there.
    const pending = keyless(page, "requestCorrection", 1);
    pending.catch(() => {});
    // The runtime's partner-window prompt names the provider ("Open <name>"); its fallback dialog says "Open action site".
    const open = page.getByRole("button", { name: /^Open (Ridgeline|Outgoing provider|action site)/ }).first();
    await open.waitFor({ timeout: 30000 });
    const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 30000 }), open.click()]);
    await popup.waitForLoadState("domcontentloaded");
    await popup.getByLabel("Your name").fill("Demo client service manager");
    await shot(popup, "a4-write-window.png");
    await popup.getByRole("button", { name: "Send the request to the provider" }).click();
    const sent = await pending;
    if (sent.reference) createdRefs.push(sent.reference);
    ok = check("4 correction request confirmed in the provider's own window", sent.ok === true && /^REQ-[0-9A-F]{6}$/.test(sent.reference || ""), sent.reference || sent.reason) && ok;

    // 6: the outgoing operator publishes v2 on its own site (human click).
    const provider = await context.newPage();
    provider.on("dialog", (d) => d.accept());
    await provider.goto(`${OUTGOING}/`);
    await provider.getByRole("button", { name: new RegExp(`^Publish runbook (v2|version 2) for ${String(sent.reference).replace("-", "-?")}`) }).click();
    await provider.getByText(new RegExp(`Published version 2 for ${String(sent.reference).replace("-", "-?")}\\.`)).waitFor({ timeout: 30000 });
    await provider.close();
    const v2 = await keyless(page, "readPublished", sent.reference);
    ok = check("6 v2 read under the reference (no new card: Always allow)", v2.items?.[0]?.version === 2, v2.items?.[0]?.hash?.slice(0, 12)) && ok;
    const drill2 = await keyless(page, "runDrill", 2);
    ok = check("7 drill on v2 PASSES, signed", drill2.result === "pass" && drill2.signature?.verified === true, JSON.stringify(drill2.assertions)) && ok;
    const checked = await keyless(page, "checkAll");
    ok = check("8a recorded readings checked live by code, labelled", checked.label === RECORDED_EXTRACTION_LABEL && checked.results?.length === 6, checked.results?.map((r) => `${r.code} ${r.status}`).join(", ")) && ok;
    const exception = await keyless(page, "acceptException", { id: "incident-register", status: "Refused", reason: "The outgoing provider declined to name an owner before cutover (demo)" });
    ok = check("8b REC-03 accepted as a named exception with status Refused", exception.ok === true && exception.exception.status === "Refused") && ok;
    const approved = await keyless(page, "approve");
    ok = check("8c approved: bank organisational signature + this browser's approver key, receipt verified before storing", approved.ok === true && approved.verified === true, approved.reason || approved.decidedAt) && ok;
    await shot(page, "a8-approved.png");
    receipt = await page.evaluate(async () => (await import("/lib/desk.js")).desk.state.receipt);
    const inPage = await page.evaluate(async () => { const { desk } = await import("/lib/desk.js"); return desk.verifyReceipt(desk.receiptJson()); });
    ok = check("the page's own verifier accepts the stored receipt", inPage.ok === true, `${inPage.checks.length} checks`) && ok;
    const labelOnScreen = await page.getByText(KEYLESS_LABEL, { exact: false }).first().isVisible().catch(() => false);
    log(`  info: keyless label visible on the page: ${labelOnScreen ? "yes" : "no (frontend wires it from keyless.label)"}`);

    // No model request at all, and no trace of one.
    const modelCalls = await page.evaluate(() => (window.__nsweb?.trace?.events || []).filter((e) => e.kind === "model_call").length);
    const foreign = requests.filter((r) => { try { const u = new URL(r.url); return /^https?:$/.test(u.protocol) && !ORIGINS.includes(u.origin); } catch { return false; } });
    const routerish = requests.filter((r) => /\/chat\/completions|\/v1\/(chat|responses|messages)|api\.otari\.ai|openrouter\.ai\/api/.test(r.url));
    ok = check("no model request: 0 requests outside the three origins, 0 router-like URLs, 0 model_call trace events", foreign.length === 0 && routerish.length === 0 && modelCalls === 0, `${requests.length} requests; outside: ${foreign.map((r) => r.url).slice(0, 3).join(" ") || "none"}; router-like: ${routerish.map((r) => r.url).slice(0, 3).join(" ") || "none"}; model_call events: ${modelCalls}`) && ok;
    verdict("A keyless flow completes with no model request, labelled", ok, `${receipt?.handoverId}, extraction ${receipt?.extraction?.mode} "${receipt?.extraction?.label}"`);
  } catch (error) {
    await shot(page, "a-error.png").catch(() => {});
    verdict("A keyless flow completes with no model request, labelled", false, `stopped: ${error.message.split("\n")[0]}`);
  } finally {
    await context.close();
  }
  return receipt;
}

// ---------------------------------------------------------------- receipt verification (offline)
async function receiptChecks(receipt) {
  log("\n== Receipt: offline verification and tampering");
  const file = path.join(EVIDENCE, "receipt.json");
  const text = JSON.stringify(receipt, null, 2);
  writeFileSync(file, text);
  const good = cli(file);
  let ok = check("CLI verifies the receipt offline (exit 0, pinned keys, no network)", good.status === 0 && /^VALID/m.test(good.text), good.text.split("\n").at(-1));
  ok = check("three signed claims + meaning + limits line verbatim", receipt.limits === LIMITS_LINE && receipt.meaning === RECEIPT_MEANING && receipt.signatures.outgoing.length === 6 && receipt.signatures.incoming.result.result === "pass" && receipt.signatures.bankOrganisation.signature.keyId === "bank-approval-2026-12" && receipt.signatures.approver.label === APPROVER_KEY_LABEL) && ok;
  verdict("R1 the receipt verifies offline", ok, good.text.split("\n").filter((l) => /^PASS/.test(l)).length + " checks PASS");

  // A tampered byte: one character of the R-07 quote in the file.
  const quote = receipt.items.find((i) => i.code === "R-07").quote;
  const at = text.indexOf(quote) + 8;
  writeFileSync(path.join(EVIDENCE, "tampered-byte.json"), text.slice(0, at) + (text[at] === "X" ? "Y" : "X") + text.slice(at + 1));
  const byte = cli(path.join(EVIDENCE, "tampered-byte.json"));
  verdict("R2 a tampered byte fails with a clear reason", byte.status === 1 && /FAIL receipt body: The receipt was changed after signing/.test(byte.text), byte.text.split("\n").find((l) => l.startsWith("FAIL")));

  // A swapped key: the bank's event re-signed by another key under the bank's key id.
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const { kty, crv, x, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const swapped = structuredClone(receipt);
  swapped.signatures.bankOrganisation.signature = await signPayload({ kty, crv, x, d }, "bank-approval-2026-12", swapped.signatures.bankOrganisation.event, receipt.decision.decidedAt);
  writeFileSync(path.join(EVIDENCE, "swapped-key.json"), JSON.stringify(swapped, null, 2));
  const key = cli(path.join(EVIDENCE, "swapped-key.json"));
  verdict("R3 a swapped key fails with a clear reason", key.status === 1 && /FAIL bank signature: .*does not verify with the pinned key/.test(key.text), key.text.split("\n").find((l) => l.startsWith("FAIL")));

  // R-07 v1's hash substituted for v2's (accepted version and item).
  const v1hash = (await (await fetch(`${OUTGOING}/api/evidence?id=backup-restore&version=1`, { headers: { Origin: CLIENT_ORIGIN } })).json()).hash;
  const v1 = structuredClone(receipt);
  v1.acceptedVersions.find((v) => v.code === "R-07").hash = v1hash;
  v1.items.find((i) => i.code === "R-07").hash = v1hash;
  writeFileSync(path.join(EVIDENCE, "v1-hash-for-v2.json"), JSON.stringify(v1, null, 2));
  const sub = cli(path.join(EVIDENCE, "v1-hash-for-v2.json"));
  verdict("R4 a v1 hash in place of v2 fails with a clear reason", Boolean(v1hash) && sub.status === 1 && /FAIL outgoing R-07 v2: R-07 v2: the accepted hash .* is not the hash the outgoing provider signed/.test(sub.text) && /FAIL incoming drill: R-07: the drill passed on v2/.test(sub.text), sub.text.split("\n").filter((l) => l.startsWith("FAIL")).join(" | "));

  // Every leaf of the real (deployed-signed) receipt, changed once.
  const paths = leafPaths(receipt);
  const missed = [];
  for (const p of paths) {
    if ((await verifyReceipt(flipLeaf(receipt, p), RECEIPT_PINS)).ok) missed.push(p.join("."));
  }
  // And a key ADDED at every object node.
  const nodes = (value, at = []) => (Array.isArray(value) ? value.flatMap((v, i) => nodes(v, [...at, i]))
    : value !== null && typeof value === "object" ? [at, ...Object.entries(value).flatMap(([k, v]) => nodes(v, [...at, k]))] : []);
  const objects = nodes(receipt);
  for (const at of objects) {
    const copy = structuredClone(receipt);
    at.reduce((node, key) => node[key], copy).note = "approved by the CEO";
    if ((await verifyReceipt(copy, RECEIPT_PINS)).ok) missed.push(`+key at ${at.join(".") || "(top)"}`);
  }
  verdict("R5 every value of the receipt changed once, and a key added at every object, fails verification", missed.length === 0, `${paths.length} leaves, ${objects.length} objects; undetected: ${missed.join(", ") || "none"}`);
}

// ---------------------------------------------------------------- B and C. idle stall
async function idleRun(name, blockKeepWarm) {
  const context = await browser(name, ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWarn"]);
  const seen = [];
  context.on("request", (r) => seen.push({ url: r.url(), at: Date.now() }));
  // Whether the bridge frame after the idle got a NEW connection (connectStart >= 0) or reused a warm one (-1).
  const connects = [];
  context.on("requestfinished", (r) => { if (r.url().startsWith(`${OUTGOING}/bridge/action-bridge.html`)) connects.push({ at: Date.now(), connectStart: r.timing().connectStart }); });
  if (blockKeepWarm) await context.route(/keep-warm=/, (route) => route.abort());
  const page = context.pages()[0] || (await context.newPage());
  const send = async (text) => {
    await page.getByPlaceholder("Type a request…").fill(text);
    await page.getByRole("button", { name: /^Send/ }).first().click();
  };
  const idle = async () => {
    await page.getByRole("button", { name: /^Update/ }).first().waitFor({ timeout: 5000 }).catch(() => {});
    await page.getByRole("button", { name: /^Send/ }).first().waitFor({ timeout: 120000 });
  };
  try {
    await page.goto(`${CLIENT}?dev=1`);
    await page.waitForFunction(() => Boolean(window.__nsweb?.engine), null, { timeout: 60000 });
    await page.getByText("AI model settings", { exact: false }).first().click();
    await page.getByText("Advanced settings", { exact: false }).first().click();
    await page.locator("#ns-router").fill(ROUTER);
    await page.locator("#ns-model").fill("alibaba/qwen3.8-flash");
    await page.locator("#ns-key").fill(KEY);
    await page.getByRole("button", { name: "Save and start" }).click();
    await page.waitForTimeout(2500);
    await send("Ask outgoing_handover_network: website_get_runbook");
    const consentAt = Date.now();
    await allowCard(page, 90000);
    await page.getByText("Restore tested on the staging copy", { exact: false }).first().waitFor({ timeout: 120000 });
    await idle();
    log(`  ${name}: turn 1 done; idling ${IDLE_MS / 1000} s with no turn`);
    await page.waitForTimeout(IDLE_MS);
    const before = seen.length;
    const asked = Date.now();
    await send('Ask outgoing_handover_network: website_search_evidence {"q":"transaction log replay after snapshot restore"}');
    await idle();
    const after = seen.slice(before);
    const bridge = after.find((r) => r.url.startsWith(`${OUTGOING}/bridge/action-bridge.html`));
    const searched = after.find((r) => r.url.startsWith(`${OUTGOING}/api/evidence/search`));
    const unavailable = await page.getByText("Action bridge unavailable", { exact: false }).first().isVisible().catch(() => false);
    const warm = seen.filter((r) => r.url.includes("keep-warm=") && r.url.startsWith(OUTGOING));
    await page.screenshot({ path: path.join(EVIDENCE, `${name}-after-idle.png`), fullPage: true });
    const bridgeConnect = connects.filter((c) => c.at >= asked).map((c) => c.connectStart)[0];
    return {
      newConnection: bridgeConnect === undefined ? "unknown" : bridgeConnect >= 0,
      searchedMs: searched ? searched.at - asked : null,
      bridgeToSearchMs: bridge && searched ? searched.at - bridge.at : null,
      unavailable,
      warmCount: warm.length,
      warmAfterConsent: warm.every((r) => r.at >= consentAt),
    };
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- main
async function main() {
  log(`Gate 3 run ${new Date().toISOString()} against ${CLIENT}, ${OUTGOING}, ${INCOMING} (parts ${PARTS})`);
  let mock = null;
  try {
    if (PARTS.includes("A")) {
      const receipt = await partA();
      if (receipt) await receiptChecks(receipt);
      else verdict("R1 the receipt verifies offline", false, "no receipt from part A");
    }
    if (PARTS.includes("B") || PARTS.includes("C")) {
      mock = spawn(process.execPath, [path.join(ROOT, "tools", "mock-router.mjs"), "--port", String(PORT)], { stdio: "ignore" });
      await new Promise((r) => setTimeout(r, 800));
      log("\nModel for B and C: DEV ONLY mock router on a loopback port (chooses the tool calls named in the chat). Dummy key, never printed.");
    }
    if (PARTS.includes("B")) {
      log(`\n== B. Idle ${IDLE_MS / 1000} s between turns, product keep-warm on, stock connection partitioning`);
      const b = await idleRun("b-keepwarm", false);
      verdict("B a bridge read after a long idle works (no 'Action bridge unavailable')", !b.unavailable && b.searchedMs !== null && b.warmCount > 0 && b.warmAfterConsent,
        `search ran ${b.searchedMs} ms after the turn was sent (bridge to search ${b.bridgeToSearchMs} ms; bridge frame on a new connection: ${b.newConnection}); ${b.warmCount} keep-warm loads, all after consent: ${b.warmAfterConsent}`);
    }
    if (PARTS.includes("C")) {
      log(`\n== C. Control: same, keep-warm requests blocked (informational)`);
      const c = await idleRun("c-control", true);
      log(`INFO C control: ${c.unavailable ? "STALL REPRODUCED ('Action bridge unavailable')" : "no stall this time"}; search ${c.searchedMs ?? "never ran"} ms after send (bridge to search ${c.bridgeToSearchMs} ms; bridge frame on a new connection: ${c.newConnection})`);
    }
  } finally {
    mock?.kill();
    if (createdRefs.length) {
      const out = spawnSync(process.execPath, ["--env-file-if-exists=sites/outgoing-provider/.env.local", "tools/delete-requests.mjs", ...createdRefs], { cwd: ROOT, encoding: "utf8" });
      const left = (await (await fetch(`${OUTGOING}/api/requests`)).json()).requests.filter((r) => createdRefs.includes(r.reference));
      log(`\nCleanup: removed this run's synthetic request(s) ${createdRefs.join(", ")}: exit ${out.status}, ${(out.stdout || out.stderr).trim()}; still listed: ${left.length}`);
      if (out.status !== 0 || left.length) {
        log(`WARN: not removed. Pull credentials (cd sites/outgoing-provider && vercel env pull .env.local --environment development --scope sussy3 --yes), then: node --env-file-if-exists=sites/outgoing-provider/.env.local tools/delete-requests.mjs ${createdRefs.join(" ")}`);
      }
    }
  }
  const passed = results.filter((r) => r.ok).length;
  log(`\nGate 3: ${passed}/${results.length} PASS.`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
}

main().catch((error) => {
  log(`GATE 3 ERROR: ${error.stack || error.message}`);
  process.exitCode = 1;
});
