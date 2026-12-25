// Screenshots of every screen of the keyless flow, from the demo reset, headless, popup blocking ON.
//
//   node demo/screenshots.mjs 1920     (then)   node demo/screenshots.mjs 390
//
// Without --live this is a DRY RUN: offline (demo/local-api.mjs), nothing reaches the live API, and the
// pictures go to tools/.tmp/video/shots/ unless SHOTS_DIR says otherwise. --live: the public sites.
//
// Writes demo/screenshots/<width>/NN-<step>.png. SHOTS_DIR=<dir> writes <dir>/<width>-NN-<step>.png
// instead (the design record's shots). HD_LOCAL=1 takes the pages from sites/ before a deploy
// (tools/e2e/local.mjs). Each --live run resets the public demo state first and writes the same production
// Blob state as record.mjs: run `npm run demo:daily` after the last width.
// Every desk and provider screen is also checked: no sideways scroll, and the step's main button on screen.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { publishVersionTwo, serveLocal } from "../tools/e2e/local.mjs";

const width = Number(process.argv[2] ?? 1920);
const height = { 1920: 1080, 1440: 900, 768: 1024, 390: 844 }[width];
if (!height) throw new Error("width must be 1920, 1440, 768 or 390");
const ROOT = process.cwd();
const LIVE = process.argv.includes("--live");
const flat = process.env.SHOTS_DIR;
const OUT = flat ? path.resolve(ROOT, flat) : path.join(ROOT, LIVE ? "demo/screenshots" : "tools/.tmp/video/shots", String(width));
const CLIENT = "https://handover-client-desk.vercel.app/";
const PROVIDER = "https://handover-outgoing-provider.vercel.app/";
const INCOMING = "https://handover-incoming-provider.vercel.app/";
if (!flat) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

if (LIVE) {
  const reset = spawnSync(process.execPath, ["--env-file-if-exists=sites/outgoing-provider/.env.local", "tools/demo-reset.mjs"], { cwd: ROOT, encoding: "utf8" });
  if (reset.status !== 0) throw new Error("Demo reset failed; not capturing.");
  console.log(reset.stdout.split("\n").filter((l) => /PASS|FAIL/.test(l)).join("\n"));
}

const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--disable-popup-blocking"] });
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
if (LIVE) await serveLocal(context);
else await (await import("./local-api.mjs")).offline(context);
await context.addInitScript(() => {
  if (location.hostname !== "handover-client-desk.vercel.app") return;
  if (!localStorage.getItem("handover-desk:keyless")) localStorage.setItem("handover-desk:keyless", "on");
  window.__cls = 0;
  window.__shifts = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__shifts.push(`${e.value.toFixed(3)} on ${document.documentElement.dataset.view}: ${document.querySelector(".step h2")?.textContent ?? ""} ${e.sources.map((s) => s.node?.className || s.node?.nodeName).join("|")}`); }
  }).observe({ type: "layout-shift", buffered: true });
});
const page = await context.newPage();
const errors = [];
const problems = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());

const shot = async (name, { target = page, full = false } = {}) => {
  await target.waitForTimeout(900);
  const found = await target.evaluate(() => {
    const out = [];
    if (document.documentElement.scrollWidth > innerWidth || (document.querySelector("#assistant:not([hidden])")?.scrollWidth ?? 0) > innerWidth) out.push("sideways scroll");
    const open = document.querySelector("#assistant:not([hidden]), dialog[open]");
    const main = document.querySelector(".step .go .btn");
    if (!open && main?.getClientRects().length && main.getBoundingClientRect().bottom > innerHeight) out.push(`main button below the fold (${Math.round(main.getBoundingClientRect().bottom)})`);
    // A consent card that stands alone: all its buttons on screen.
    for (const b of document.querySelectorAll(".chat.question .ns-consent-actions button")) if (b.getBoundingClientRect().bottom > innerHeight) out.push(`card button below the fold: ${b.textContent}`);
    return out;
  });
  problems.push(...found.map((p) => `${name}: ${p}`));
  await target.screenshot({ path: path.join(OUT, `${flat ? `${width}-` : ""}${name}.png`), fullPage: full });
  console.log(`saved ${name}`);
};
const act = (key) => page.locator(`[data-key="${key}"]`);
const onStep = (n, text) => page.locator(`#step-${n} h2`).filter({ hasText: text }).waitFor({ timeout: 120000 });
const card = () => page.getByRole("button", { name: "Allow", exact: true }).first();
const allowCard = async () => { await card().waitFor({ timeout: 60000 }); await card().click(); };
const allowIfAsked = async () => { if (await card().waitFor({ timeout: 3000 }).then(() => true, () => false)) await card().click(); };

await page.goto(CLIENT, { waitUntil: "load" });
await page.locator("#steps-wait").waitFor({ state: "hidden", timeout: 60000 });
await shot("01-home", { full: true });
await page.goto(`${CLIENT}#check/1`);
await act("read").waitFor();
await shot("02-step1");
await act("read").click();
await card().waitFor({ timeout: 60000 });
await shot("03-step1-consent");
await allowCard();
await onStep(1, "Six documents, all signed");
await shot("04-step1-done");
await act("next").click();
await shot("05-step2");
await act("drill-1").click();
await allowCard();
await onStep(2, "It failed");
await shot("06-step2-failed");
await act("next").click();
await shot("07-step3");
await page.locator("#keyless-switch").uncheck();
await shot("28-step3-live-assistant");
await page.locator("#keyless-switch").check();
await act("explain").click();
await page.locator("#step-3 .recorded-output").waitFor({ timeout: 60000 });
await card().waitFor({ timeout: 60000 }); // one button: the reply, then the card for the search
await shot("08-step3-reply");
await card().click();
await page.locator(".passage").first().waitFor({ timeout: 60000 });
await shot("09-step3-found");
await act("next").click();
await shot("10-step4-ask");
await act("correction").click();
await allowIfAsked();
const openBtn = page.getByRole("button", { name: /^Open Ridgeline/ }).first();
await openBtn.waitFor({ timeout: 120000 });
// A blocked window: the card stays, says why, and can be clicked again.
await page.evaluate(() => { const real = window.open; window.open = () => { window.open = real; return null; }; });
await openBtn.click();
await shot("11-step4-popup-blocked");
const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), openBtn.click()]);
await popup.waitForLoadState("domcontentloaded");
await popup.getByText("Request corrected runbook evidence").waitFor({ timeout: 30000 });
await popup.getByLabel("Your name").fill("Demo client service manager");
await shot("12-provider-window", { target: popup });
await popup.getByRole("button", { name: "Send the request to the provider" }).click();
await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
await onStep(4, "Request sent. Now answer as Ridgeline.");
await shot("13-step4-play");
const reference = await page.evaluate(() => (JSON.parse(localStorage.getItem("handover-desk:v1") || "{}").providerResponses || []).filter((e) => e.reference).pop()?.reference ?? null);
if (!/^REQ-[0-9A-F]{6}$/.test(reference ?? "")) throw new Error(`no reference: ${reference}`);

// The leaving provider's own site: its home, an unknown request, the request, the publish.
const operator = await context.newPage();
operator.on("dialog", (d) => d.accept());
operator.on("pageerror", (e) => errors.push(e.message));
await operator.goto(PROVIDER, { waitUntil: "load" });
await operator.getByRole("heading", { name: /^We.re leaving/ }).waitFor({ timeout: 60000 });
await shot("29-leaving-first-screen", { target: operator });
await shot("25-leaving-home", { target: operator, full: true });
await operator.getByRole("button", { name: /Put the backup back/ }).click();
await shot("30-leaving-step-open", { target: operator });
await operator.goto(`${PROVIDER}?request=REQ-000000`);
await operator.getByRole("heading", { name: /^We have no request/ }).waitFor();
await shot("26-leaving-unknown", { target: operator, full: true });
await operator.goto(`${PROVIDER}?request=${reference}`);
await operator.getByRole("button", { name: "Publish version two" }).waitFor();
await shot("20-leaving-request", { target: operator });
await publishVersionTwo(operator, PROVIDER, reference);
await shot("21-leaving-published", { target: operator });
await operator.goto(INCOMING, { waitUntil: "load" });
await shot("31-new-first-screen", { target: operator });
await shot("27-new-home", { target: operator, full: true });
// Keystone's test rig: the first plan loses 103, the fixed plan brings it back.
for (const [version, name] of [["1", "33-rig-first-plan"], ["2", "34-rig-fixed-plan"]]) {
  await operator.locator(`[data-v="${version}"]`).click();
  await operator.locator("#run").click();
  await operator.locator("#v", { hasText: version === "1" ? "Two of three" : "Three of three" }).waitFor({ timeout: 30000 });
  await operator.locator("#v").scrollIntoViewIfNeeded();
  await shot(name, { target: operator });
}
await operator.close();

await page.bringToFront();
if (await act("published").count()) await act("published").click().catch(() => {});
await allowIfAsked();
await onStep(4, "Version two is out");
await shot("14-step4-read");
await act("next").click();
await shot("15-step5");
await act("drill-2").click();
await allowIfAsked();
await onStep(5, "All three came back");
await shot("16-step5-passed");
await act("next").click();
await shot("17-step6");
await act("check").click();
await allowIfAsked();
await allowIfAsked();
await onStep(6, "One is refused");
await shot("18-step6-refused");
await act("exception-incident-register").click();
await page.locator("#dialog-title").filter({ hasText: "REC03" }).waitFor({ timeout: 10000 });
await shot("19-step6-exception-dialog");
await page.locator("#dialog-reason").fill("The list has no named owner. We accept it for now.");
await page.locator("#dialog-confirm").click();
await onStep(6, "Ready to sign");
await shot("19b-step6-ready");
await act("approve").click();
await page.locator("#dialog-title").filter({ hasText: "Approve the handover" }).waitFor({ timeout: 10000 });
await shot("19c-approve-dialog");
await page.locator("#dialog-confirm").click();
await page.locator("#receipt-body .receipt-line").first().waitFor({ timeout: 120000 });
await shot("22-receipt", { full: true });
await act("verify").click();
await page.locator(".verify").waitFor({ timeout: 30000 });
await shot("23-receipt-verified", { full: true });
await page.goto(`${CLIENT}#check/6`);
await onStep(6, "Signed");
await shot("19d-step6-signed");
await page.goto(`${CLIENT}#how`);
await shot("24-how", { full: true });

const layout = await page.evaluate(() => ({ cls: +window.__cls.toFixed(3), shifts: window.__shifts.slice(0, 5) }));
await browser.close();
console.log(`screenshots at ${width}px: ${OUT}; page errors: ${errors.length} ${errors.slice(0, 3).join(" | ")}`);
console.log(`desk layout shift over the flow (without input): ${layout.cls} ${JSON.stringify(layout.shifts)}`);
console.log(problems.length ? `PROBLEMS\n${problems.join("\n")}` : "layout checks: none failed");
process.exitCode = errors.length || problems.length ? 1 : 0;
