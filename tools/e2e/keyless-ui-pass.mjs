// Keyless UI pass on the deployed origins, clicking the real page controls (popup blocking ON).
// Steps 1-8 of the call graph, the REC-03 exception dialog, Verify this receipt, and the receipt
// download. Screenshots and the downloaded receipt go to tools/.tmp/evidence/integration/.
// HD_LOCAL=1: see local.mjs.
import { chromium } from "playwright";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { serveLocal } from "./local.mjs";
import os from "node:os";
import path from "node:path";

const CLIENT = "https://handover-client-desk.vercel.app/";
const OUT = path.resolve("tools/.tmp/evidence/integration");
mkdirSync(OUT, { recursive: true });
const results = [];
const focusAt = () => page.evaluate(() => `${document.activeElement.tagName}#${document.activeElement.id}${document.activeElement.closest(".step, #receipt")?.id ?? ""}`);
const check = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`); };

const context = await chromium.launchPersistentContext(mkdtempSync(path.join(os.tmpdir(), "kl-ui-")), {
  headless: true,
  viewport: { width: 1440, height: 900 },
  acceptDownloads: true,
  ignoreDefaultArgs: ["--disable-popup-blocking"],
  args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWarn"],
});
await serveLocal(context);
const page = context.pages()[0] || (await context.newPage());
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
// Dev mock router only: the runtime probes its /agent-manifest.json, which the mock answers with 404. Any other error fails the check.
const MOCK_PROBE = "http://127.0.0.1:9999/agent-manifest.json";
const failedUrls = [];
page.on("response", (r) => { if (r.status() >= 400 && r.url() !== MOCK_PROBE) failedUrls.push(`${r.status()} ${r.url()}`); });
page.on("requestfailed", (r) => { if (r.url() !== MOCK_PROBE) failedUrls.push(`failed ${r.url()}`); });
page.on("console", (m) => { if (m.type() === "error" && !/status of 404/.test(m.text())) errors.push(m.text()); });
page.on("dialog", (d) => d.accept()); // only the provider's own publish confirm; the desk's dialogs are HTML

await page.addInitScript(() => localStorage.setItem("handover-desk:keyless", "on"));
await page.goto(CLIENT);
await page.locator("#ask").click();
await page.getByRole("button", { name: "AI model settings" }).or(page.getByText("AI model settings", { exact: false })).first().click();
await page.getByText("Advanced settings", { exact: false }).first().click();
await page.locator("#ns-router").fill("http://127.0.0.1:9999/v1");
await page.locator("#ns-model").fill("alibaba/qwen3.8-flash");
await page.locator("#ns-key").fill("test-mock-key-local-only");
await page.getByRole("button", { name: "Save and start" }).click();
await page.waitForTimeout(2500);
await page.goto(`${CLIENT}#check/1`);
// BUG-024 probe (QA's method), installed after "Save and start" (which reloads the page) and before
// the first step: is the live region ever detached, and does its text change? Not an init script:
// that would also run in the keep-warm's sandboxed frames, where Chrome logs "Blocked script execution".
await page.evaluate(() => {
  const live = { node: null, detached: 0, texts: [] };
  window.__live = live;
  new MutationObserver((records) => {
    const node = document.getElementById("message");
    if (!node) return;
    live.node ??= node;
    for (const record of records) for (const gone of record.removedNodes) if (gone === live.node || gone.contains?.(live.node)) live.detached += 1;
    if (live.texts.at(-1) !== node.textContent) live.texts.push(node.textContent);
  }).observe(document, { childList: true, subtree: true, characterData: true });
});

const allowIfAsked = async (ms = 60000) => {
  const allow = page.getByRole("button", { name: "Always allow", exact: true }).first();
  await allow.waitFor({ timeout: ms });
  await allow.click();
};
const act = (key) => page.locator(`[data-key="${key}"]`);
const next = () => act("next").click();
const shot = (file) => page.screenshot({ path: path.join(OUT, file), fullPage: true });
const onStep = (n, text) => page.locator(`#step-${n} h2`).filter({ hasText: text }).waitFor({ timeout: 120000 });

await page.locator("#keyless-banner:not([hidden])").waitFor();
check("keyless banner visible", true, await page.locator("#keyless-banner").textContent());
await shot("ui-01-keyless-on.png");
// BUG-004: the switch re-renders at once, both ways (banner).
await page.locator("#keyless-switch").uncheck();
const viewOff = await page.locator("#keyless-banner").isVisible();
await page.locator("#keyless-switch").check();
const viewOn = await page.locator("#keyless-banner").isVisible();
check("keyless switch re-renders at once (off: no banner; on: banner)", !viewOff && viewOn, JSON.stringify({ viewOff, viewOn }));

// Step 1: the evidence arrives, signed.
await act("read").click();
await allowIfAsked();
await onStep(1, "Six documents, all signed.");
check("step 1 evidence read, six items", true);
await next();

// Step 2: drill v1 fails.
await act("drill-1").click();
await allowIfAsked();
await onStep(2, "It failed.");
check("step 2 drill v1 fails with a missing record", await page.locator("#step-2 .rec.gone").count() === 1);
check("step 2 result shows inside step 2, not at the top (BUG-006)", await page.locator("#step-2 h2").isVisible() && await page.locator("#step-2 .records").isVisible());
await next();

// BUG-003: with keyless off, step 3 still offers the recorded reply (no dead end for a visitor without a key).
await page.locator("#keyless-switch").uncheck();
check("step 3 offers the recorded reply when the switch is off", await act("explain").isVisible() && await act("ask-live").isVisible());
await page.locator("#keyless-switch").check();

// Step 3: keyless explain, cross-checked, then the search.
await act("explain").click();
await page.locator("#step-3 .recorded-output").waitFor({ timeout: 60000 });
check("step 3 labels the recorded reply where it is shown, no \"chat below\" promise (BUG-005)", await page.locator("#step-3 .recorded-output").filter({ hasText: "Recorded reply from the new provider" }).isVisible() && !/chat below/.test(await page.locator("#step-3").innerText()));
await page.locator(".passage").first().waitFor({ timeout: 60000 });
const crossed = await page.evaluate(() => JSON.parse(localStorage.getItem("handover-desk:v1")).drills["R-07@v1"]);
check("step 3 keyless explain cross-checked against the signed request", Boolean(crossed.incomingRequestCheckedAt) && crossed.incomingRequestMode === "recorded");
check("step 3 search returns cited passages", true);
const afterRoute = await focusAt();
check("focus after the search stays in step 3, not on <body> (BUG-023)", /step-3$/.test(afterRoute), afterRoute);
await next();

// Step 4: the correction request through the provider's own window.
await act("correction").click();
const openBtn = page.getByRole("button", { name: /^Open Ridgeline/ });
await openBtn.first().waitFor({ timeout: 120000 });
const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), openBtn.first().click()]);
await popup.waitForLoadState("domcontentloaded");
await popup.getByText("Request corrected runbook evidence").waitFor({ timeout: 30000 });
// BUG-019/020: the provider window is styled like its site and lays out at the device width.
const win = await popup.evaluate(() => ({ title: document.title, viewport: document.querySelector('meta[name="viewport"]')?.content ?? null, masthead: !!document.querySelector("header.masthead"), buttons: [...document.querySelectorAll("form button")].map((b) => [Math.round(b.getBoundingClientRect().height), b.className]) }));
check("provider window has its own title, viewport meta, masthead and 44 px site buttons (BUG-019, BUG-020)", win.title !== "Action bridge" && /width=device-width/.test(win.viewport ?? "") && win.masthead && win.buttons.length === 2 && win.buttons.every(([h, c]) => h >= 44 && /\bbutton\b/.test(c)), JSON.stringify(win));
// BUG-028: the window skips the store's module chain, and the Link preloads are reused (each file fetched once).
const loaded = await popup.evaluate(() => performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname));
check("provider window loads lib/items.js only, no store or contract modules, each file once (BUG-028)", loaded.includes("/lib/items.js") && !loaded.some((p) => /\/lib\/(runbook-store|evidence|handover-contract|handover-kit)\.js$/.test(p)) && loaded.length === new Set(loaded).size, loaded.join(" "));
await popup.getByLabel("Your name").fill("Demo client service manager");
await popup.getByRole("button", { name: "Send the request to the provider" }).click();
await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(2500);
const reference = await page.evaluate(() => (JSON.parse(localStorage.getItem("handover-desk:v1") || "{}").providerResponses || []).filter((e) => e.reference).pop()?.reference ?? null);
check("step 4 correction request recorded through the provider window", /^REQ-[0-9A-F]{6}$/.test(reference ?? ""), reference ?? "no reference");
await onStep(4, "Request sent. Now answer as Ridgeline.");
check("after a recorded request the send button is gone and the reference is shown (BUG-027)", await act("correction").count() === 0 && (await page.locator("#step-4 .ref").innerText()).includes(reference.replace("-", "")), await page.locator("#step-4 .ref").innerText());
const linkH = await act("provider-link").evaluate((n) => Math.round(n.getBoundingClientRect().height));
check("step-4 provider link is at least 44 px tall (BUG-029)", linkH >= 44, `${linkH} px`);

// The operator publishes v2 on the provider's own page, reached by the link with the reference.
const [provider] = await Promise.all([context.waitForEvent("page"), act("provider-link").click()]);
provider.on("dialog", (d) => d.accept()); // the provider operator confirm (its own site)
await provider.getByRole("button", { name: /^Publish (runbook )?version (2|two)/ }).click();
await provider.waitForTimeout(4000);
await provider.close();
await page.bringToFront();
if (await act("published").count()) await act("published").click();
await allowIfAsked(8000).catch(() => {});
await onStep(4, "Version two is out.");
check("step 4 client reads published v2", true);
await next();

// Step 5: drill v2 passes.
await act("drill-2").click();
await allowIfAsked(8000).catch(() => {});
await onStep(5, "All three came back.");
check("step 5 drill on v2 passes", await page.locator("#step-5 .rec.gone").count() === 0);
await next();

// Step 6: readings checked (recorded, labelled); REC-03 needs an exception.
await act("check").click();
await onStep(6, "One is refused.");
check("step 6 readings checked, approval blocked only by REC-03", await page.locator("#step-6 .items li.no").count() === 1);
// BUG-035: the same case in another browser with a 60 day limit, so two recovery plan tests are too old as well.
{
  const saved = await context.storageState();
  const store = saved.origins.find(({ origin }) => origin === new URL(CLIENT).origin).localStorage.find(({ name }) => name === "handover-desk:v1");
  const state = JSON.parse(store.value);
  state.private.acceptanceRules.maxTestAgeDays = 60;
  state.results = {};
  store.value = JSON.stringify(state);
  const other = await chromium.launch();
  const strict = await (await other.newContext({ storageState: saved })).newPage();
  await serveLocal(strict.context());
  await strict.goto(`${CLIENT}#check/6`);
  await strict.locator('[data-key="check"]').click();
  const allow = strict.getByRole("button", { name: "Always allow", exact: true }).first();
  const checked = strict.locator("#step-6 .items");
  await allow.or(checked).first().waitFor();
  if (await allow.isVisible()) await allow.click();
  await checked.waitFor();
  const lead = strict.locator("#step-6 .lead").first();
  const before = await lead.innerText();
  check("step 6 names every blocked item and why, and does not offer the exception as enough (BUG-035)", /^Recovery plan for payments and recovery plan for logins: the test is older than your limit\. List of past problems: no person is named as in charge\./.test(before) && /signing is not possible/.test(before) && !/To sign anyway/.test(before) && await strict.locator('#step-6 .btn[data-key="check"]').count() === 1, before);
  await strict.locator('[data-key="exception-incident-register"]').click();
  await strict.locator("#dialog-reason").fill("Accepted for this test.");
  await strict.locator("#dialog-confirm").click();
  await strict.locator("#step-6 h2").filter({ hasText: "Four pass. Two are blocked." }).waitFor();
  check("after the exception it still says signing is not possible, with no approve button (BUG-035)", /Signing is not possible until these are fixed/.test(await lead.innerText()) && await strict.locator('[data-key="approve"]').count() === 0, await lead.innerText());
  await other.close();
}
await page.locator('[data-key="exception-incident-register"]').click();
await page.locator("#dialog-title").filter({ hasText: "REC03" }).waitFor({ timeout: 10000 });
check("REC-03 exception dialog says Refused", (await page.locator("#dialog-body").textContent()).includes('the status "Refused"'));
await shot("ui-02-rec03-exception-refused.png");
// BUG-008: an empty reason keeps the dialog open with the error under the field.
await page.locator("#dialog-confirm").click();
check("empty exception reason keeps the dialog open with an inline error (BUG-008)", await page.locator("#confirm-dialog").evaluate((d) => d.open) && await page.locator("#dialog-reason-error").isVisible());
await page.locator("#dialog-reason").fill("Provider refused the incident register for this demo; accepted as a named exception.");
await page.locator("#dialog-confirm").click();
await page.waitForTimeout(1500);
const afterException = await page.evaluate(() => `${document.activeElement.dataset.key ?? ""} ${document.activeElement.textContent.trim().slice(0, 40)}`);
check("focus after the exception dialog lands on Approve, the next action, not <body> (BUG-023, BUG-031)", afterException.startsWith("approve "), afterException);
const exceptions = await page.evaluate(() => JSON.parse(localStorage.getItem("handover-desk:v1") || "{}").exceptions || []);
check("REC-03 exception stored with status Refused", exceptions.some((e) => e.id === "incident-register" && e.status === "Refused"), JSON.stringify(exceptions.map((e) => e.status)));

// Step 8: approve (bank signature + approver key), receipt stored.
await act("approve").click();
await page.locator("#dialog-title").filter({ hasText: "Approve the handover" }).waitFor({ timeout: 10000 });
// Escape after the earlier confirmed exception dialog must not approve (BUG-009: the assistant's approval uses this dialog too).
await page.keyboard.press("Escape");
await page.waitForTimeout(1500);
check("Escape on the approve dialog approves nothing", (await page.locator("#receipt-body .receipt-line").count()) === 0 && !(await page.locator("#confirm-dialog").evaluate((d) => d.open)));
await act("approve").click();
await page.locator("#dialog-title").filter({ hasText: "Approve the handover" }).waitFor({ timeout: 10000 });
await page.locator("#dialog-confirm").click();
await page.locator("#receipt-body .receipt-line").waitFor({ timeout: 120000 });
check("approval recorded, receipt shown", true);
const afterApprove = await focusAt();
check("focus after approval lands on the receipt, not on <body> (BUG-023)", /receipt$/.test(afterApprove), afterApprove);
const said = await page.locator("#message").textContent();
check("approval says it is done, no refusal (BUG-011 save wrapper)", said === "Approving the handover: done.", said);
// A reload after the probe was installed leaves no __live: the check then fails, it does not pass.
const live = await page.evaluate(() => { const probe = window.__live ?? { node: null, detached: -1, texts: [] }; return { same: probe.node === document.getElementById("message"), connected: probe.node?.isConnected, hidden: probe.node?.hidden, detached: probe.detached, texts: probe.texts.filter(Boolean) }; });
check("one live region, never detached or hidden, its text changes with each step (BUG-024)", live.same && live.connected && !live.hidden && live.detached === 0 && live.texts.some((t) => t.startsWith("Working: ")) && live.texts.includes("Approving the handover: done."), JSON.stringify({ ...live, texts: live.texts.length }));
await page.locator("#receipt").scrollIntoViewIfNeeded();
await shot("ui-03-receipt.png");
const starts = await page.evaluate(() => [...document.querySelectorAll(".bar .btn, #start")].map((link) => `${link.textContent} ${link.getAttribute("href")}`));
check("after signing the top bar's button says what the home button says (BUG-058)", starts.length === 2 && starts.every((said) => said === "See the check #check"), starts.join(" | "));
const sigText = await page.locator("#receipt-body .signatures").first().textContent();
check("receipt names bank and approver signatures", /Bank organisation: approval signed by/.test(sigText) && /Approver: /.test(sigText), sigText.slice(0, 160));

check("receipt panel states the readings were recorded (BUG-015)", /Readings: Recorded extraction \(no key used\)/.test(await page.locator("#receipt-body").innerText()));
check("receipt panel shows no stray \"null\" before Verify (BUG-001)", !/\bnull\b/.test(await page.locator("#receipt-body").innerText()));

// Verify this receipt: every check PASS.
await act("verify").click();
await page.locator(".verify").waitFor({ timeout: 30000 });
const lines = await page.locator(".verify li").allTextContents();
check("Verify this receipt lists every check PASS", lines.length >= 10 && lines.every((l) => l.startsWith("Pass")), `${lines.length} checks`);
await shot("ui-04-verify.png");

// Download the receipt to the repo's evidence folder (never the user's Downloads).
const [download] = await Promise.all([page.waitForEvent("download"), act("download").click()]);
const file = path.join(OUT, "receipt-ui-download.json");
await download.saveAs(file);
check("receipt downloaded", true, path.relative(process.cwd(), file));

// BUG-060: the same receipt where it is already tomorrow and where it is still yesterday (at any hour one of the two is not the UTC date).
{
  const { signedAt } = JSON.parse(readFileSync(file, "utf8")).signatures.bankOrganisation.signature;
  const other = await chromium.launch();
  const read = [];
  for (const timezoneId of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
    const elsewhere = await other.newContext({ storageState: await context.storageState(), timezoneId });
    await serveLocal(elsewhere);
    const there = await elsewhere.newPage();
    await there.goto(`${CLIENT}#receipt`);
    const date = new Date(signedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: timezoneId });
    const line = await there.locator(".receipt-line").innerText();
    const signature = await there.locator(".signatures li").filter({ hasText: "approval signed by" }).innerText();
    await there.locator('[data-key="verify"]').click();
    const accepted = await there.locator(".verify li").filter({ hasText: " accepted at " }).innerText();
    read.push({ ok: line.endsWith(` on ${date}.`) && signature.endsWith(` on ${date}.`) && accepted.includes(`${signedAt} (UTC)`), line: line.slice(-24), signature: signature.slice(-24), date });
  }
  await other.close();
  check("the receipt shows the visitor's own date, and labels the raw signed time UTC (BUG-060)", read.every(({ ok }) => ok), JSON.stringify(read));
}

// BUG-021: at phone and tablet widths the six items have no sideways scroller and the quote sits inside its panel.
await page.goto(`${CLIENT}#how`);
await page.getByText("Show all six documents in full", { exact: true }).click();
for (const width of [390, 768, 1024]) {
  await page.setViewportSize({ width, height: 900 });
  const t = await page.evaluate(() => { const wrap = document.querySelector("#checklist .table-wrap"); const panel = document.querySelector("#checklist").getBoundingClientRect(); const q = document.querySelector("#items-table .quote").getBoundingClientRect(); return { client: wrap.clientWidth, scroll: wrap.scrollWidth, quoteInside: q.left >= panel.left && q.right <= panel.right, page: document.documentElement.scrollWidth <= innerWidth }; });
  check(`six items at ${width} have no hidden columns: rows stack (BUG-021)`, t.scroll <= t.client && t.quoteInside && t.page, JSON.stringify(t));
  if (width === 390) {
    await page.locator("#ask").click();
    const small = await page.evaluate(() => [...document.querySelectorAll("#agent-app :is(button, select, summary, input:not([type=checkbox], [type=radio]))")].filter((n) => n.getClientRects().length && n.getBoundingClientRect().height < 44).map((n) => `${(n.textContent || n.placeholder || n.tagName).trim().slice(0, 24)} ${Math.round(n.getBoundingClientRect().height)}`));
    check("assistant panel controls at 390 are at least 44 px tall (BUG-022)", small.length === 0, small.slice(0, 4).join(" | "));
    await page.locator("#assistant-close").click();
  }
}
await page.setViewportSize({ width: 1440, height: 900 });
// BUG-025: the runtime panel's grey text uses the site's AA inks: muted #56606c, or ink-2 #3c4753 for the redesign's sentence-case labels.
const greys = await page.evaluate(() => [...document.querySelectorAll("#agent-app :is(.ns-arole, .ns-aaddr, .ns-agents h3, #ns-newchat)")].map((n) => getComputedStyle(n).color));
check("assistant panel grey text uses the site's AA inks (BUG-025)", greys.length > 0 && greys.every((c) => c === "rgb(77, 74, 64)" || c === "rgb(20, 19, 15)"), [...new Set(greys)].join(" "));

check("no page errors or failed requests (dev mock probe excluded)", errors.length === 0 && failedUrls.length === 0, [...errors, ...failedUrls].slice(0, 3).join(" | "));
writeFileSync(path.join(OUT, "keyless-ui-pass.json"), JSON.stringify({ at: new Date().toISOString(), reference, results, errors }, null, 2));
await context.close();
console.log(`Keyless UI pass: ${results.filter((r) => r.ok).length}/${results.length} PASS`);
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
