// One-command recording of the keyless core flow on the public origins, 1920x1080, popup blocking ON.
//
//   node demo/record.mjs            (from the project root; ~3 min, includes the demo reset)
//
// Outputs (gitignored, demo/out/raw/):
//   clips/line-NN.mp4  one 1920x1080 clip per narration line (needs ffmpeg on PATH, or FFMPEG)
//   video/<page>.webm  Playwright page videos: client (desk), popup (provider write window), operator (provider site)
//   receipt.json       the receipt this run produced (downloaded from the page)
//   verify-output.txt  the real stdout of tools/verify-receipt.mjs on that receipt
//   beats.json         wall-clock beat log per page; the edit (demo/edit.mjs) cuts from it
//
// No desktop capture: window and desktop grabs were tried and rejected (black frames; other windows visible).
// Native confirm() dialogs are NOT on camera. The publish beat shows the operator page; see demo/README.md.
// Starts with the demo reset (writes production Blob state): run `npm run demo:daily` afterwards.
// HD_LOCAL=1 takes the pages from sites/ before a deploy (tools/e2e/local.mjs).
// Never types credentials. No AI key is used.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import path from "node:path";
import { serveLocal } from "../tools/e2e/local.mjs";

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
await serveLocal(context);
// Keyless mode on the client desk only (the flag the page reads); no key, no router.
await context.addInitScript(() => { if (location.hostname === "handover-client-desk.vercel.app") localStorage.setItem("handover-desk:keyless", "on"); });

const client = await context.newPage();
pageStarts.client = now();
const videos = { client };
const pageErrors = [];
client.on("pageerror", (e) => pageErrors.push(`client: ${e.message}`));
client.on("dialog", (d) => d.accept()); // no native dialog is expected on the desk

// One clip per narration line (demo/narration-script.md): "line N" to "line N end" on the page that
// shows it. The older beat names stay as well: demo/fit-voice.mjs and demo/edit.mjs cut on them.
const lines = {};
const line = (n, page = "client") => { lines[n] = { page, from: now() }; beat(`line ${n}`, page); };
const lineEnd = async (n, s = 0) => { await hold(s); lines[n].to = now(); beat(`line ${n} end`, lines[n].page); };
const act = (key) => client.locator(`[data-key="${key}"]`);
const onStep = (n, text) => client.locator(`#step-${n} h2`).filter({ hasText: text }).waitFor({ timeout: 120000 });
const smoothTo = (selector) => client.locator(selector).first().evaluate((node) => node.scrollIntoView({ behavior: "smooth", block: "start" }));
// The runtime's consent cards: hold so a reader can see the question, then the presenter clicks Always allow.
const allowCard = async (label) => {
  const allow = client.getByRole("button", { name: "Always allow", exact: true }).first();
  await allow.waitFor({ timeout: 60000 });
  beat(`consent card visible: ${label}`);
  await hold(4);
  await allow.click();
  beat(`consent card answered (Always allow): ${label}`);
};

await client.goto(CLIENT, { waitUntil: "load" });
await client.locator("#steps-wait").waitFor({ state: "hidden", timeout: 60000 });
beat("intro: the home page");
line(1);
await lineEnd(1, 6);
line(2);
await smoothTo("#band-heading");
await lineEnd(2, 6);
await client.evaluate(() => window.scrollTo(0, 0));

// Line 3: step 1, consent, six signed documents.
await client.locator("#start").click();
await onStep(1, "Collect the evidence.");
line(3);
beat("step 1: read the leaving provider's evidence");
await hold(2);
await act("read").click();
await allowCard("outgoing provider (step 1)");
await onStep(1, "Six documents arrived, signed.");
await lineEnd(3, 4);

// Line 4: the new provider's drill fails.
await act("next").click();
line(4);
beat("step 2: drill on version 1");
await hold(2);
await act("drill-1").click();
await allowCard("incoming provider drill (step 2)");
await onStep(2, "The plan failed.");
await lineEnd(4, 5);

// Line 5: the recorded reply. SWAP POINT for live BYOK footage (see demo/script.md).
await act("next").click();
line(5);
beat("step 3: recorded explanation (SWAP POINT)");
await hold(2);
await act("explain").click();
await client.locator("#step-3 .recorded-output").waitFor({ timeout: 60000 });
await lineEnd(5, 6);

// Line 6: the passage in the leaving provider's evidence.
line(6);
beat("step 4: route the need to the leaving provider (search)");
await hold(1);
await act("passage").click();
await client.locator(".passage").first().waitFor({ timeout: 60000 });
await lineEnd(6, 6);

// Line 7: the provider's own window asks before anything is sent.
await act("next").click();
await hold(3);
await act("correction").click();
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
line(7, "popup");
await hold(3);
await popup.getByLabel("Your name").fill("Demo client service manager");
beat("step 4: provider window asks; the visitor confirms the request", "popup");
await lineEnd(7, 4);
await popup.getByRole("button", { name: "Send the request to the provider" }).click();
await popup.waitForEvent("close", { timeout: 30000 }).catch(() => {});
await onStep(4, "Now you play the leaving provider.");
await hold(3);
const reference = await client.evaluate(() => (JSON.parse(localStorage.getItem("handover-desk:v1") || "{}").providerResponses || []).filter((e) => e.reference).pop()?.reference ?? null);
if (!/^REQ-[0-9A-F]{6}$/.test(reference ?? "")) throw new Error(`No reference recorded: ${reference}`);
log(`reference: ${reference}`);

// Line 8: the operator publishes on the provider's own site (its own video file). Its native
// confirm() is accepted after a short hold; the dialog itself is not on camera.
const operator = await context.newPage();
videos.operator = operator;
pageStarts.operator = now();
operator.on("dialog", async (d) => { await hold(2); await d.accept(); });
await operator.goto(`${PROVIDER}?request=${reference}`, { waitUntil: "load" });
await operator.getByRole("button", { name: "Publish version two" }).waitFor({ timeout: 60000 });
line(8, "operator");
beat("provider operator: publish version two on the provider's site", "operator");
await hold(3);
await operator.getByRole("button", { name: "Publish version two" }).click();
await operator.getByRole("heading", { name: "Version two is published." }).waitFor({ timeout: 60000 });
await lineEnd(8, 4);
await operator.close();

// Line 9: version two is read, and the same drill passes.
await client.bringToFront();
if (await act("published").count()) await act("published").click().catch(() => {});
await onStep(4, "Version two is here.");
beat("step 5: client reads the published version two");
await hold(3);
await act("next").click();
line(9);
beat("step 6: drill on version 2 passes");
await hold(1);
await act("drill-2").click();
await onStep(5, "All three came back.");
await lineEnd(9, 5);

// Line 10: one item is refused; the bank records a named exception.
await act("next").click();
line(10);
beat("step 7: six items checked (recorded, no key used); the list of past problems is refused");
await hold(1);
await act("check").click();
await onStep(6, "One is refused.");
await hold(3);
await act("exception-incident-register").click();
await client.locator("#dialog-title").filter({ hasText: "REC03" }).waitFor({ timeout: 10000 });
beat("exception dialog: refused, the visitor names a reason");
await hold(3);
await client.locator("#dialog-reason").fill("The list has no named owner. We accept it for now.");
await hold(2);
await client.locator("#dialog-confirm").click();
await onStep(6, "Ready to sign.");
await lineEnd(10, 2);

// Line 11: approval (bank key plus the approver's browser key), then the receipt.
line(11);
beat("step 8: approval dialog (irreversible) and the signed receipt");
await act("approve").click();
await client.locator("#dialog-title").filter({ hasText: "Approve the handover" }).waitFor({ timeout: 10000 });
await hold(5);
await client.locator("#dialog-confirm").click();
await client.locator("#receipt-body .receipt-line").first().waitFor({ timeout: 120000 });
beat("receipt: versions, exception, signatures, limits line");
await lineEnd(11, 5);

// Line 12: the receipt verifies; the download is what the offline CLI checks below.
line(12);
await act("verify").click();
await client.locator(".verify").waitFor({ timeout: 30000 });
await client.locator(".verify").evaluate((node) => node.scrollIntoView({ behavior: "smooth", block: "start" }));
beat("receipt verified in the page (all checks)");
await lineEnd(12, 6);
const [download] = await Promise.all([client.waitForEvent("download"), act("download").click()]);
await download.saveAs(path.join(RAW, "receipt.json"));

// Line 13: How it works, the lines on asking first and on the key.
await client.locator('.bar nav a[href="#how"]').click();
await client.locator("#how-heading").waitFor();
line(13);
beat("how it works: you say yes first, keys and AI");
await client.getByRole("heading", { name: "You say yes first" }).evaluate((node) => node.scrollIntoView({ behavior: "smooth", block: "start" }));
await lineEnd(13, 8);

// Line 14: home, to end on the name and the three records.
await client.locator(".logo").click();
await client.locator("#home-heading").waitFor();
line(14);
await lineEnd(14, 6);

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
writeFileSync(path.join(RAW, "beats.json"), JSON.stringify({ reference, pageStarts, beats, lines, videos: videoFiles, pageErrors, recordedAt: new Date().toISOString() }, null, 2));

// Cut one clip per line. Missing ffmpeg is said, not hidden: the page videos and beats are still there.
const CLIPS = path.join(RAW, "clips");
mkdirSync(CLIPS, { recursive: true });
let cut = 0;
for (const [n, { page: name, from, to }] of Object.entries(lines)) {
  const out = path.join(CLIPS, `line-${String(n).padStart(2, "0")}.mp4`);
  const made = spawnSync(process.env.FFMPEG ?? "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", (from - pageStarts[name]).toFixed(2), "-i", path.join(VID, `${name}.webm`), "-t", (to - from).toFixed(2), "-vf", `${name === "popup" ? "crop=700:650:0:0," : ""}scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p`, "-an", "-c:v", "libx264", "-crf", "18", out], { encoding: "utf8" });
  if (made.status === 0) cut++;
  else log(`line ${n}: no clip (${made.error?.message ?? made.stderr.trim()})`);
}
log(`clips: ${cut} of 14 in ${path.relative(ROOT, CLIPS)}`);
log(`done. beats: ${beats.length}, reference ${reference}, page errors: ${pageErrors.length}`);
