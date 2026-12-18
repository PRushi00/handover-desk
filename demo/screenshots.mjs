// Deck screenshots of each core-flow step, from the demo reset, headless, popup blocking ON.
//
//   node demo/screenshots.mjs 1920     (then)   node demo/screenshots.mjs 390
//
// Writes demo/screenshots/<width>/NN-<step>.png. Each run resets the public demo state first and
// the keyless flow runs on the public origins (it writes the same production Blob state as record.mjs).
// Run `npm run demo:reset` after the last width.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const width = Number(process.argv[2] ?? 1920);
if (![1920, 390].includes(width)) throw new Error("width must be 1920 or 390");
const height = width === 1920 ? 1080 : 844;
const ROOT = process.cwd();
const OUT = path.join(ROOT, "demo/screenshots", String(width));
const CLIENT = "https://handover-client-desk.vercel.app/";
const PROVIDER = "https://handover-outgoing-provider.vercel.app/";
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const reset = spawnSync(process.execPath, ["--env-file-if-exists=sites/outgoing-provider/.env.local", "tools/demo-reset.mjs"], { cwd: ROOT, encoding: "utf8" });
if (reset.status !== 0) throw new Error("Demo reset failed; not capturing.");
console.log(reset.stdout.split("\n").filter((l) => /PASS|FAIL/.test(l)).join("\n"));

const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--disable-popup-blocking"] });
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
await context.addInitScript(() => { if (location.hostname === "handover-client-desk.vercel.app") localStorage.setItem("handover-desk:keyless", "on"); });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = async (name, target = page) => { await target.screenshot({ path: path.join(OUT, `${name}.png`) }); console.log(`saved ${name}`); };
const allowCard = async () => { const b = page.getByRole("button", { name: "Always allow", exact: true }).first(); await b.waitFor({ timeout: 60000 }); await b.click(); };
const step = (name) => page.getByRole("button", { name, exact: true });

await page.goto(CLIENT, { waitUntil: "load" });
await page.locator("#keyless-banner:not([hidden])").waitFor({ timeout: 60000 });
await shot("01-client-start");
await step("Read the outgoing provider's evidence").click();
await allowCard();
await page.getByText("Done", { exact: true }).first().waitFor({ timeout: 120000 });
await shot("02-step1-evidence-read");
await step("Run the drill on R07 version 1").click();
await allowCard();
await page.getByText("Drill failed at step").waitFor({ timeout: 120000 });
await shot("03-step2-drill-fails-v1");
await step("Explain the failure (keyless, recorded)").click();
await page.getByText("Cross-checked", { exact: true }).first().waitFor({ timeout: 60000 });
await shot("04-step3-explained-recorded");
await step("Route the need to the outgoing provider").click();
await page.locator(".passage").first().waitFor({ timeout: 60000 });
await shot("05-step4-search-passages");
await step("Send the correction request (keyless)").click();
const openBtn = page.getByRole("button", { name: /^Open Ridgeline/ }).first();
await openBtn.waitFor({ timeout: 120000 });
const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), openBtn.click()]);
popup.on("dialog", (d) => d.accept());
await popup.waitForLoadState("domcontentloaded");
await popup.getByText("Request corrected runbook evidence").waitFor({ timeout: 30000 });
await popup.getByLabel("Your name").fill("Demo client service manager");
await shot("06-step4-provider-window", popup);
await popup.getByRole("button", { name: "Send the request to the provider" }).click();
await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(1500);
const reference = await page.evaluate(() => (JSON.parse(localStorage.getItem("handover-desk:v1") || "{}").providerResponses || []).filter((e) => e.reference).pop()?.reference ?? null);
if (!/^REQ-[0-9A-F]{6}$/.test(reference ?? "")) throw new Error(`no reference: ${reference}`);

// Operator publish on the provider's own site (headless; its native confirm is accepted, not captured).
const operator = await context.newPage();
operator.on("dialog", (d) => d.accept());
await operator.goto(PROVIDER, { waitUntil: "load" });
await operator.getByRole("button", { name: new RegExp(`^Publish runbook version 2 for ${String(reference).replace("-", "-?")}`) }).waitFor({ timeout: 60000 });
await shot("07-provider-operator-before-publish", operator);
await operator.getByRole("button", { name: new RegExp(`^Publish runbook version 2 for ${String(reference).replace("-", "-?")}`) }).click();
await operator.getByText(new RegExp(`Published version 2 for ${String(reference).replace("-", "-?")}`)).waitFor({ timeout: 60000 }).catch(() => {});
await shot("08-provider-operator-published", operator);
await operator.close();

await page.locator("#reference").fill(reference);
await step("Read the published version 2").click();
await page.getByText("Version 2 read").first().waitFor({ timeout: 120000 });
await shot("09-step5-version2-read");
await step("Run the drill on R07 version 2").click();
await page.locator("#step-6").getByText("Incoming drill on R07 version 2: the drill passed.").waitFor({ timeout: 120000 });
await shot("10-step6-drill-passes-v2");
await step("Check the readings (recorded, no key used)").click();
await page.getByText("Blocking approval: REC03").waitFor({ timeout: 60000 });
await shot("11-step7-readings-blocked-rec03");
await page.locator('[data-key="exception-incident-register"]').click();
await page.locator("#dialog-title").filter({ hasText: "Accept REC03" }).waitFor({ timeout: 10000 });
await shot("12-step7-exception-dialog");
await page.locator("#dialog-reason").fill("Provider refused the incident register for this demo; accepted as a named exception.");
await page.locator("#dialog-confirm").click();
await step("Approve the versioned handover").click();
await page.locator("#dialog-title").filter({ hasText: "Approve the versioned handover" }).waitFor({ timeout: 10000 });
await shot("13-step8-approval-dialog");
await page.locator("#dialog-confirm").click();
await page.locator("#receipt-body .receipt-line").first().waitFor({ timeout: 120000 });
await page.locator("#receipt").scrollIntoViewIfNeeded();
await shot("14-receipt");

await browser.close();
console.log(`screenshots at ${width}px: ${OUT}; page errors: ${errors.length}`);
