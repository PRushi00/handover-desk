// Edit: cut the recorded clips into the 1080p screen cut, the captions file and a verify card.
//
//   node demo/edit.mjs        (after demo/record.mjs; needs FFMPEG, default "ffmpeg" on PATH)
//
// Inputs: demo/out/raw/beats.json (from record.mjs), the page videos, verify-output.txt, and the
// HyperFrames title cards in demo/out/titles/ (intro.mp4, endcard.mp4; see demo/README.md).
// Outputs in demo/out/final/:
//   screen-cut.mp4        silent screen cut with the title cards, 1920x1080, 30 fps, H.264, yuv420p,
//                         faststart, and a SILENT AAC placeholder track (the narration replaces it)
//   captions.srt          removable captions file (not burned in)
//   edit-plan.json        every segment: source, start, length and the caption shown
// The segment list below is the cut. Each segment is anchored on a beat name, so a re-record only
// needs this script re-run. Segment times are seconds; "beat" means the beat's time on the source page.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const FFPROBE = process.env.FFPROBE ?? "ffprobe";
const RAW = path.join(ROOT, "demo/out/raw");
const TITLES = path.join(ROOT, "demo/out/titles");
const OUT = path.join(ROOT, "demo/out/final");
const SEG = path.join(ROOT, "demo/out/segments");
rmSync(OUT, { recursive: true, force: true });
rmSync(SEG, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
mkdirSync(SEG, { recursive: true });

const beats = JSON.parse(readFileSync(path.join(RAW, "beats.json"), "utf8"));
const at = (name, pad = 0) => {
  const b = beats.beats.find((x) => x.name.startsWith(name));
  if (!b) throw new Error(`beat not found: ${name}`);
  return { t: b.t, page: b.page, pad };
};
// Source time of a beat on the page that recorded it.
const srcTime = (name, offset = 0) => {
  const b = at(name);
  const pageStart = beats.pageStarts[b.page === "popup" ? "popup" : b.page === "operator" ? "operator" : "client"] ?? 0;
  return +(b.t - pageStart + offset).toFixed(2);
};
const pageFile = (page) => path.join(ROOT, beats.videos[page]);

// The cut. Each entry: a title card, or a page clip from one beat to the next (both shifted by "lead").
const LEAD = -0.4; // start a little before the click that the beat names
const cut = [
  { kind: "still", src: path.join(TITLES, "intro.mp4"), len: 6, caption: null, label: "title: hook and name" },
  { kind: "clip", label: "client: the case and steps", page: "client", from: srcTime("intro:"), len: 3.5,
    caption: "Changing IT providers means handing over a live service." },
  { kind: "clip", label: "step 1: outgoing evidence (consent card)", page: "client", from: srcTime("step 1: read", LEAD), len: srcTime("step 2: drill", LEAD) - srcTime("step 1: read", LEAD),
    caption: "Step 1. The desk asks before it contacts the outgoing provider's site." },
  { kind: "clip", label: "step 2: incoming drill fails", page: "client", from: srcTime("step 2: drill", LEAD), len: srcTime("step 3:", LEAD) - srcTime("step 2: drill", LEAD),
    caption: "Step 2. The incoming provider's own drill on version 1 fails. Synthetic demo data." },
  { kind: "clip", label: "step 3: keyless explanation (recorded)", page: "client", from: srcTime("step 3:", LEAD), len: srcTime("step 4: route", LEAD) - srcTime("step 3:", LEAD),
    caption: "Step 3. Recorded explanation: no AI key used." },
  { kind: "clip", label: "step 4: search, consent window", page: "client", from: srcTime("step 4: route", LEAD), len: srcTime("step 4: provider write window opens", LEAD) - srcTime("step 4: route", LEAD),
    caption: "Step 4. The desk searches the outgoing evidence and asks for the correction." },
  { kind: "clip", label: "step 4: provider write window asks", page: "popup", from: 0.6, len: 9,
    caption: "The provider's own window asks the visitor to confirm before anything is sent." },
  { kind: "clip", label: "provider operator publishes version 2", page: "operator", from: 0.5, len: 8,
    caption: "The provider's operator publishes version 2 on its own site." },
  { kind: "clip", label: "step 5 and 6: read v2, drill passes", page: "client", from: srcTime("step 5:", LEAD), len: srcTime("step 7:", LEAD) - srcTime("step 5:", LEAD),
    caption: "Step 5 and 6. The desk reads version 2. The same drill on version 2 passes." },
  { kind: "clip", label: "step 7: exception dialog (REC-03)", page: "client", from: srcTime("step 7:", LEAD), len: srcTime("step 8:", LEAD) - srcTime("step 7:", LEAD),
    caption: "Step 7. One item is still refused. The bank records a named exception, not a silent pass." },
  { kind: "clip", label: "step 8: approval dialog and receipt", page: "client", from: srcTime("step 8:", LEAD), len: srcTime("receipt verified in the page") - srcTime("step 8:", LEAD),
    caption: "Step 8. Approval is irreversible and has its own confirm. The receipt names the exact versions." },
  { kind: "card", label: "offline verify: real CLI output", len: 8,
    caption: "Verified offline with tools/verify-receipt.mjs: no network, 15 checks." },
  { kind: "still", src: path.join(TITLES, "endcard.mp4"), len: 6, caption: "Handover Desk. Try the live demo." },
];

// Make the verify card: the real stdout, rendered as text on a plain page (labelled in the card).
const verifyText = readFileSync(path.join(RAW, "verify-output.txt"), "utf8").trimEnd();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.setContent(`<!doctype html><html><body style="margin:0;background:#16202b;color:#f5f4ef;font-family:Consolas,monospace;padding:70px 90px;width:1920px;height:1080px;box-sizing:border-box">
<div style="font-family:sans-serif;font-size:28px;color:#9fc7c3;margin-bottom:28px">node tools/verify-receipt.mjs receipt.json  (real output of the run, no network)</div>
<pre style="font-size:26px;line-height:1.5;white-space:pre-wrap;margin:0">${verifyText.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre></body></html>`);
await page.screenshot({ path: path.join(SEG, "verify-card.png") });
await browser.close();

// Turn each segment into a 1920x1080, 30 fps, silent H.264 piece, so the concat is clean.
const norm = "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#16202b,setsar=1,fps=30,format=yuv420p";
const run = (args) => { const r = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8" }); if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr}`); };
const plan = [];
let clock = 0;
cut.forEach((seg, i) => {
  const out = path.join(SEG, `seg-${String(i).padStart(2, "0")}.mp4`);
  if (seg.kind === "still") run(["-i", seg.src, "-t", String(seg.len), "-vf", norm, "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "18", out]);
  else if (seg.kind === "card") run(["-loop", "1", "-i", path.join(SEG, "verify-card.png"), "-t", String(seg.len), "-vf", norm, "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "18", out]);
  else {
    if (!(seg.len > 0)) throw new Error(`bad length for ${seg.label}: ${seg.len}`);
    run(["-ss", String(seg.from), "-i", pageFile(seg.page), "-t", String(seg.len), "-vf", norm, "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "18", out]);
  }
  plan.push({ index: i, label: seg.label, start: +clock.toFixed(2), len: +seg.len.toFixed(2), caption: seg.caption, file: path.relative(ROOT, out) });
  clock += seg.len;
});

// Concat (demuxer), then add a silent AAC placeholder track: the user's narration replaces it.
const list = path.join(SEG, "list.txt");
writeFileSync(list, plan.map((p) => `file '${path.join(SEG, `seg-${String(p.index).padStart(2, "0")}.mp4`).replace(/\\/g, "/")}'`).join("\n") + "\n");
const picture = path.join(SEG, "picture.mp4");
run(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", picture]);
const finalMp4 = path.join(OUT, "handover-desk-screen-cut.mp4");
run(["-i", picture, "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000", "-shortest", "-map", "0:v", "-map", "1:a",
  "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-profile:v", "high", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", finalMp4]);

// Captions file: one cue per segment that has a caption, timed to the segment on the output timeline.
const ts = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = (s % 60).toFixed(3).padStart(6, "0"); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${sec}`.replace(".", ","); };
const cues = plan.filter((p) => p.caption).map((p, n) => `${n + 1}\n${ts(p.start + 0.2)} --> ${ts(p.start + p.len - 0.2)}\n${p.caption}\n`);
writeFileSync(path.join(OUT, "captions.srt"), cues.join("\n"));
writeFileSync(path.join(OUT, "edit-plan.json"), JSON.stringify({ total: +clock.toFixed(2), segments: plan }, null, 2));
console.log(`cut: ${plan.length} segments, ${clock.toFixed(2)} s; captions: ${cues.length}`);
console.log(`wrote ${path.relative(ROOT, finalMp4)}`);
void existsSync; void at;
