// One-command recording of the keyless core flow on the public origins, 1920x1080, popup blocking ON.
//
//   node demo/record.mjs            (from the project root; ~3 min, includes the demo reset)
//
// Outputs (gitignored, demo/out/raw/):
//   video/<page>.webm  Playwright page videos: client (desk), popup (provider write window), operator (provider site)
//   receipt.json       the receipt this run produced (downloaded from the page)
//   verify-output.txt  the real stdout of tools/verify-receipt.mjs on that receipt
//   beats.json         wall-clock beat log per page; the edit (demo/edit.mjs) cuts from it
//
// No desktop capture: window and desktop grabs were tried and rejected (black frames; other windows visible).
// Native confirm() dialogs are NOT on camera. The publish beat shows the operator page; see demo/README.md.
// Starts with the demo reset (writes production Blob state). Never types credentials. No AI key is used.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const CLIENT = "https://handover-client-desk.vercel.app/";
const PROVIDER = "https://handover-outgoing-provider.vercel.app/";
const RAW = path.join(ROOT, "demo/out/raw");
const VID = path.join(RAW, "video");
rmSync(RAW, { recursive: true, force: true });
mkdirSync(VID, { recursive: true });

const T0 = Date.now();
const now = () => +((Date.now() - T0) / 1000).toFixed(2);
const beats = [];
const pageStarts = {};
const beat = (name, page = "client") => { beats.push({ name, page, t: now() }); console.log(`[beat ${now()}s] ${name}`); };
const hold = (s) => new Promise((r) => setTimeout(r, s * 1000));
const log = (m) => console.log(m);

// Demo reset first: a clean start (no requests, R-07 v1 only). The reset script checks the public state itself.
const reset = spawnSync(process.execPath, ["--env-file-if-exists=sites/outgoing-provider/.env.local", "tools/demo-reset.mjs"], { cwd: ROOT, encoding: "utf8" });
log(reset.stdout.split("\n").filter((l) => /PASS|FAIL|Reset done|Requests/.test(l)).join("\n"));
if (reset.status !== 0) throw new Error("Demo reset failed; not recording.");

const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--disable-popup-blocking"] });
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  acceptDownloads: true,
  recordVideo: { dir: VID, size: { width: 1920, height: 1080 } },
});
// Keyless mode on the client desk only (the flag the page reads); no key, no router.
await context.addInitScript(() => { if (location.hostname === "handover-client-desk.vercel.app") localStorage.setItem("handover-desk:keyless", "on"); });

const client = await context.newPage();
pageStarts.client = now();
const videos = { client };
const pageErrors = [];
client.on("pageerror", (e) => pageErrors.push(`client: ${e.message}`));
client.on("dialog", (d) => d.accept()); // no native dialog is expected on the desk

// The runtime's consent cards: hold so a reader can see the question, then the presenter clicks Always allow.
const allowCard = async (label) => {
  const allow = client.getByRole("button", { name: "Always allow", exact: true }).first();
  await allow.waitFor({ timeout: 60000 });
  beat(`consent card visible: ${label}`);
  await hold(4);
  await allow.click();
  beat(`consent card answered (Always allow): ${label}`);
};
const step = (name) => client.getByRole("button", { name, exact: true });

await client.goto(CLIENT, { waitUntil: "load" });
await client.locator("#keyless-banner:not([hidden])").waitFor({ timeout: 60000 });
beat("intro: the handover case and the seven steps");
await hold(4);

// Step 1: the outgoing provider's evidence, after consent.
beat("step 1: read the outgoing provider's evidence");
await step("Read the outgoing provider's evidence").click();
await allowCard("outgoing provider (step 1)");
await client.getByText("Done", { exact: true }).first().waitFor({ timeout: 120000 });
beat("step 1 done: six items with claim, evidence and verified labels");
await hold(4);

// Step 2: the incoming provider's own drill on version 1 fails.
beat("step 2: drill on R-07 version 1");
await step("Run the drill on R07 version 1").click();
await allowCard("incoming provider drill (step 2)");
await client.getByText("Drill failed at step").waitFor({ timeout: 120000 });
beat("step 2 result: the drill fails at step 103 (missing record)");
await hold(5);

// Step 3: keyless explanation (recorded label on screen). SWAP POINT for live BYOK footage (see demo/script.md).
beat("step 3: keyless explanation, recorded (SWAP POINT)");
await step("Explain the failure (keyless, recorded)").click();
await client.getByText("Cross-checked", { exact: true }).first().waitFor({ timeout: 60000 });
beat("step 3 result: cross-checked against the signed request");
await hold(4);

// Step 4: ranked search of the outgoing evidence, then the correction request in the provider's own window.
beat("step 4: route the need to the outgoing provider (search)");
await step("Route the need to the outgoing provider").click();
await client.locator(".passage").first().waitFor({ timeout: 60000 });
beat("step 4 result: the WAL-replay hotfix passage ranks first");
await hold(4);
await step("Send the correction request (keyless)").click();
const openBtn = client.getByRole("button", { name: /^Open Ridgeline/ }).first();
await openBtn.waitFor({ timeout: 120000 });
await hold(2);
beat("step 4: provider write window opens (popup) from the click");
const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 60000 }), openBtn.click()]);
videos.popup = popup;
pageStarts.popup = now();
popup.on("dialog", (d) => d.accept());
await popup.waitForLoadState("domcontentloaded");
await popup.getByText("Request corrected runbook evidence").waitFor({ timeout: 30000 });
await hold(4);
await popup.getByLabel("Your name").fill("Demo client service manager");
await hold(2);
beat("step 4: provider window asks; the visitor confirms the request", "popup");
await hold(3);
await popup.getByRole("button", { name: "Send the request to the provider" }).click();
await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
await hold(2);
const reference = await client.evaluate(() => (JSON.parse(localStorage.getItem("handover-desk:v1") || "{}").providerResponses || []).filter((e) => e.reference).pop()?.reference ?? null);
if (!/^REQ-[0-9A-F]{6}$/.test(reference ?? "")) throw new Error(`No reference recorded: ${reference}`);
log(`reference: ${reference}`);

// Operator publish on the provider's own site (headless page, its own video file).
// Its native confirm() is accepted after a short hold; the dialog itself is not on camera.
beat("provider operator: publish version 2 on the provider's site", "operator");
const operator = await context.newPage();
videos.operator = operator;
pageStarts.operator = now();
operator.on("dialog", async (d) => { await hold(2); await d.accept(); });
await operator.goto(PROVIDER, { waitUntil: "load" });
await operator.getByRole("button", { name: new RegExp(`^Publish runbook version 2 for ${String(reference).replace("-", "-?")}`) }).waitFor({ timeout: 60000 });
await hold(3);
await operator.getByRole("button", { name: new RegExp(`^Publish runbook version 2 for ${String(reference).replace("-", "-?")}`) }).click();
await operator.getByText(new RegExp(`Published version 2 for ${String(reference).replace("-", "-?")}`)).waitFor({ timeout: 60000 }).catch(() => {});
await hold(4);
await operator.close();

// Step 5: the client reads the published version 2.
beat("step 5: client reads the published version 2");
await client.locator("#reference").fill(reference);
await step("Read the published version 2").click();
await client.getByText("Version 2 read").first().waitFor({ timeout: 120000 });
await hold(4);

// Step 6: the same drill passes on version 2.
beat("step 6: drill on R-07 version 2 passes");
await step("Run the drill on R07 version 2").click();
await client.locator("#step-6").getByText("Incoming drill on R07 version 2: the drill passed.").waitFor({ timeout: 120000 });
await hold(4);

// Step 7: the readings check; REC-03 blocks approval until a named exception.
beat("step 7: readings checked (recorded, no key used); REC-03 blocks approval");
await step("Check the readings (recorded, no key used)").click();
await client.getByText("Blocking approval: REC03").waitFor({ timeout: 60000 });
await hold(3);
await client.locator('[data-key="exception-incident-register"]').click();
await client.locator("#dialog-title").filter({ hasText: "Accept REC03" }).waitFor({ timeout: 10000 });
beat("exception dialog: REC-03 is marked Refused; the visitor names a reason");
await hold(4);
await client.locator("#dialog-reason").fill("Provider refused the incident register for this demo; accepted as a named exception.");
await hold(2);
await client.locator("#dialog-confirm").click();
await hold(2);

// Step 8: approval (bank organisation key plus the approver's browser key), then the receipt.
beat("step 8: approval dialog (irreversible) and the signed receipt");
await step("Approve the versioned handover").click();
await client.locator("#dialog-title").filter({ hasText: "Approve the versioned handover" }).waitFor({ timeout: 10000 });
await hold(5);
await client.locator("#dialog-confirm").click();
await client.locator("#receipt-body .receipt-line").first().waitFor({ timeout: 120000 });
await client.locator("#receipt").scrollIntoViewIfNeeded();
beat("receipt: version hashes, exception, signatures, limits line");
await hold(6);
await client.getByRole("button", { name: "Verify this receipt", exact: true }).click();
await client.locator(".verify").waitFor({ timeout: 30000 });
beat("receipt verified in the page (all checks)");
await hold(4);
const [download] = await Promise.all([client.waitForEvent("download"), client.getByRole("button", { name: "Download the receipt (JSON)" }).click()]);
await download.saveAs(path.join(RAW, "receipt.json"));
await hold(2);

// Offline check: the real CLI on the downloaded receipt. Its stdout is saved as text (no screen capture).
beat("offline: tools/verify-receipt.mjs on the downloaded receipt (no network)", "verify");
const verify = spawnSync(process.execPath, ["tools/verify-receipt.mjs", path.join(RAW, "receipt.json")], { cwd: ROOT, encoding: "utf8" });
writeFileSync(path.join(RAW, "verify-output.txt"), verify.stdout + verify.stderr);
log(verify.stdout.trim().split("\n").slice(-1)[0]);
if (verify.status !== 0) throw new Error("Offline verify did not pass");

await client.close();
await popup.close().catch(() => {});
await context.close();
await browser.close();

const videoFiles = {};
for (const [name, p] of Object.entries(videos)) {
  const src = await p.video()?.path();
  if (src && existsSync(src)) { const dst = path.join(VID, `${name}.webm`); copyFileSync(src, dst); videoFiles[name] = path.relative(ROOT, dst); }
}
writeFileSync(path.join(RAW, "beats.json"), JSON.stringify({ reference, pageStarts, beats, videos: videoFiles, pageErrors, recordedAt: new Date().toISOString() }, null, 2));
log(`done. beats: ${beats.length}, reference ${reference}, page errors: ${pageErrors.length}`);
