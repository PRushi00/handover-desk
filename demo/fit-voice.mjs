// Voice-first edit: fits the recorded scenes to the narrator's voice, one scene per line of narration.
//
//   node demo/fit-voice.mjs                     (voice file: demo/narration/voice.(m4a|mp3|wav))
//   node demo/fit-voice.mjs --provisional       (no voice yet: estimated timing, silent, labelled PROVISIONAL)
//   options: --voice <file>  --out <dir>  --tag <prefix>  (tests use --tag TEST-ONLY- --out <scratch dir>)
//
// Needs: demo/out/raw (from demo/record.mjs), demo/out/titles/intro.mp4 and endcard.mp4 (HyperFrames),
// demo/narration-script.md (the 14 lines), FFmpeg/ffprobe on PATH (or FFMPEG / FFPROBE env vars).
// Outputs in --out (default demo/out/final):
//   handover-desk-final.mp4 | handover-desk-provisional.mp4   1920x1080, 30 fps, H.264 High, yuv420p, AAC, faststart
//   <prefix>captions.srt     captions (also burned in), one cue per sentence, timed to the voice
//   <prefix>fit-plan.json    segments found, every scene's slot, source, mode, caption and the ffprobe check
// Stops (exit 2, nothing written) when the take does not split into 14 lines, or when the total is 2:00 or more.
// No speech-to-text runs: caption text is the script's own line text, timed to the detected voice segments.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const PROVISIONAL = args.includes("--provisional");
const TAG = opt("--tag") ?? "";
const ROOT = process.cwd();
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const FFPROBE = process.env.FFPROBE ?? "ffprobe";
const RAW = path.join(ROOT, "demo/out/raw");
const TITLES = path.join(ROOT, "demo/out/titles");
const OUT = path.resolve(ROOT, opt("--out") ?? "demo/out/final");
const SEG = path.join(OUT, `${TAG}seg`);
const FPS = 30;
const LIMIT = 120; // the event: under 2 minutes
const TAIL = 2.0; // the script's 2-second pause after the last line
const WORDS_PER_SEC = 2.5; // estimate, provisional mode only
const LABEL = TAG ? "TEST ONLY, not the final" : PROVISIONAL ? "PROVISIONAL: silent, script captions" : "";
const NORM = "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0xf8f2dc,setsar=1,fps=30,format=yuv420p";
// Page footage sits in a 1664x936 area at the top; the bottom 144 px is a dark caption band, so captions never cover UI.
const NORM_AREA = "scale=1664:936:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:0:color=0x16202b,setsar=1,fps=30,format=yuv420p";
const POPUP_CROP = "crop=740:670:0:0,";
const q = (n) => n.toFixed(3);

// ---- inputs ----
const LINES = (() => {
  const md = readFileSync(path.join(ROOT, "demo/narration-script.md"), "utf8");
  const block = md.split("## The lines")[1]?.split("## Notes for the editor")[0] ?? "";
  return [...block.matchAll(/^(\d+)\.\s+(.+)$/gm)].map((m) => m[2].trim());
})();
if (LINES.length !== 14) throw new Error(`expected 14 narration lines, found ${LINES.length}`);

const beats = JSON.parse(readFileSync(path.join(RAW, "beats.json"), "utf8"));
const beatT = (prefix) => {
  const b = beats.beats.find((x) => x.name.startsWith(prefix));
  if (!b) throw new Error(`beat not found: ${prefix}`);
  return b;
};
const srcFrom = (prefix, lead = -0.4) => { const b = beatT(prefix); return +(b.t - beats.pageStarts[b.page] + lead).toFixed(2); };
const pageSrc = (page) => path.join(ROOT, beats.videos[page]);

// Opening card (owner, 19 Dec): a still built from the end card's last frame with the live-URL line covered,
// so the opening shows only the name, the tagline and the synthetic-data note while line 1 is read.
function introStill() {
  const out = path.join(TITLES, "intro-still.mp4");
  if (!existsSync(out)) {
    const png = path.join(TITLES, "intro-still.png");
    run(["-sseof", "-0.5", "-i", path.join(TITLES, "endcard.mp4"), "-frames:v", "1", "-vf", "drawbox=x=0:y=596:w=1920:h=88:color=0xf9f1dc@1:t=fill", png]);
    run(["-loop", "1", "-framerate", "30", "-i", png, "-t", "8", "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", out]);
  }
  return out;
}

const SCENES = [
  { n: 1, id: "title", kind: "still", src: path.join(TITLES, "intro-still.mp4") }, // a still card (built by introStill below): one calm frame while line 1 is read (owner, 19 Dec)
  { n: 2, id: "first screen", kind: "video", src: pageSrc("client"), from: srcFrom("intro:", -0.3), to: srcFrom("step 1: read", -1.0) },
  { n: 3, id: "step 1 evidence", kind: "video", src: pageSrc("client"), from: srcFrom("step 1: read") },
  { n: 4, id: "step 2 drill fails", kind: "video", src: pageSrc("client"), from: srcFrom("step 2: drill") },
  { n: 5, id: "step 3 explained", kind: "video", src: pageSrc("client"), from: srcFrom("step 3:") },
  { n: 6, id: "step 4 search", kind: "video", src: pageSrc("client"), from: srcFrom("step 4: route") },
  { n: 7, id: "provider window", kind: "video", src: pageSrc("popup"), from: 0.6, crop: true },
  { n: 8, id: "provider publishes", kind: "video", src: pageSrc("operator"), from: 0.5 },
  { n: 9, id: "step 6 drill passes on version 2", kind: "video", src: pageSrc("client"), from: srcFrom("step 6:") },
  { n: 10, id: "exception", kind: "video", src: pageSrc("client"), from: srcFrom("step 7:") },
  { n: 11, id: "approval and receipt", kind: "video", src: pageSrc("client"), from: srcFrom("step 8:", 0.6) }, // dialog already open, receipt lands while the line names it
  { n: 12, id: "verify card (CLI output)", kind: "card" },
  { n: 13, id: "consent card (reused from scene 3)", kind: "video", src: pageSrc("client"), from: srcFrom("consent card visible: outgoing") },
  { n: 14, id: "end card", kind: "still", src: path.join(TITLES, "endcard.mp4") },
];
// Speed-up is allowed only on waiting screens, and only when a scene is flagged here. None is flagged yet.
const SPEED_UP_ALLOWED = new Set();

// ---- helpers ----
const run = (a) => {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...a], { encoding: "utf8", cwd: OUT, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${(r.stderr || "").split("\n").slice(-6).join("\n")}`);
};
const probe = (f, entries) => spawnSync(FFPROBE, ["-v", "error", "-show_entries", entries, "-of", "csv=p=0", f], { encoding: "utf8" }).stdout.trim();
const dur = (f) => +probe(f, "format=duration");
const ts = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${sec.toFixed(3).padStart(6, "0")}`; };
const assTs = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return `${h}:${String(m).padStart(2, "0")}:${sec.toFixed(2).padStart(5, "0")}`; };

introStill(); // build the opening card now that run() exists

// ---- 1. the speech segments (one per line) ----
rmSync(SEG, { recursive: true, force: true });
mkdirSync(SEG, { recursive: true });
let segs; // [{s,e}] seconds on the timeline, one per line
let voiceFile = null;
if (!PROVISIONAL) {
  voiceFile = opt("--voice") ?? ["m4a", "mp3", "wav"].map((x) => path.join(ROOT, `demo/narration/voice.${x}`)).find((f) => existsSync(f));
  if (!voiceFile) { console.error("No voice file: save demo/narration/voice.(m4a|mp3|wav), or run with --provisional."); process.exit(2); }
  const takes = path.join(ROOT, "demo/narration/takes.json");
  if (existsSync(takes)) {
    segs = JSON.parse(readFileSync(takes, "utf8")).segments.map(([s, e]) => ({ s, e }));
    console.log(`using takes.json: ${segs.length} segments`);
  } else {
    const an = path.join(SEG, "analysis.wav");
    run(["-i", voiceFile, "-ac", "1", "-ar", "16000", an]);
    const total = dur(an);
    const r = spawnSync(FFMPEG, ["-hide_banner", "-i", an, "-af", "silencedetect=noise=-35dB:d=1.2", "-f", "null", "-"], { encoding: "utf8" });
    const sil = [...r.stderr.matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)].map((m) => [+m[1], +m[2]]);
    segs = []; let cur = 0;
    for (const [ss, se] of sil) { if (ss - cur > 0.3) segs.push({ s: cur, e: ss }); cur = se; }
    if (total - cur > 0.3) segs.push({ s: cur, e: total });
    if (segs.length !== 14) {
      console.error(`The take splits into ${segs.length} segments, not 14. Found:`);
      segs.forEach((x, i) => console.error(`  ${i + 1}: ${x.s.toFixed(2)} to ${x.e.toFixed(2)} (${(x.e - x.s).toFixed(2)} s)`));
      console.error("Fix the take (re-read a line after a 2 s pause), or write demo/narration/takes.json with {\"segments\":[[start,end] x 14]}.");
      process.exit(2);
    }
  }
} else {
  let cur = 0.3;
  segs = LINES.map((l) => { const d = l.split(/\s+/).length / WORDS_PER_SEC + 0.3; const s = { s: cur, e: cur + d }; cur += d + TAIL; return s; });
}

// Scene boundaries (owner, 19 Dec): each scene starts just before its line begins (LEAD) and stays on screen
// through the pause after the line, so the picture never changes ahead of the words.
const LEAD = 0.2;
const B = [0, ...segs.slice(1).map((x) => Math.max(0, x.s - LEAD)), segs[13].e + TAIL];
const frames = B.map((b) => Math.round(b * FPS));
const slots = SCENES.map((_, k) => (frames[k + 1] - frames[k]) / FPS);
const total = frames[14] / FPS;

// Over the limit: name the longest lines and stop (nothing is written).
const IGNORE_LIMIT = args.includes("--ignore-limit"); // review renders only; labelled on screen
if (total >= LIMIT && !IGNORE_LIMIT) {
  const byLen = segs.map((x, i) => ({ line: i + 1, len: x.e - x.s, words: LINES[i].split(/\s+/).length })).sort((a, b) => b.len - a.len).slice(0, 3);
  console.error(`Total ${total.toFixed(2)} s is at or over the ${LIMIT} s limit. Trim the wording of these lines first:`);
  byLen.forEach((x) => console.error(`  line ${x.line}: ${x.len.toFixed(2)} s, ${x.words} words: "${LINES[x.line - 1]}"`));
  process.exit(2);
}

// ---- 2. the verify card (the real CLI output, in the new palette) ----
const verifyText = readFileSync(path.join(RAW, "verify-output.txt"), "utf8").trimEnd();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.setContent(`<!doctype html><html><body style="margin:0;background:#f8f2dc;color:#16202b;font-family:Consolas,monospace;padding:70px 90px;width:1920px;height:1080px;box-sizing:border-box">
<div style="font-family:sans-serif;font-size:30px;color:#064f6e;margin-bottom:28px">node tools/verify-receipt.mjs receipt.json (real output of the run, no network)</div>
<pre style="font-size:26px;line-height:1.5;white-space:pre-wrap;margin:0">${verifyText.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre></body></html>`);
const cardPng = path.join(SEG, "verify-card.png");
await page.screenshot({ path: cardPng });
await browser.close();

// ---- 3. one clip per scene, exactly its slot long ----
const plan = [];
const parts = [];
SCENES.forEach((sc, k) => {
  const slot = slots[k];
  const out = path.join(SEG, `scene-${String(sc.n).padStart(2, "0")}.mp4`);
  const enc = ["-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-r", "30", out];
  let mode = "trim";
  if (sc.kind === "card") {
    run(["-loop", "1", "-framerate", "30", "-i", cardPng, "-t", q(slot), "-vf", NORM, ...enc]);
    mode = "still";
  } else if (sc.kind === "still") {
    const d = dur(sc.src);
    const chain = d < slot ? `${NORM},tpad=stop_mode=clone:stop_duration=${q(slot - d + 1)}` : NORM;
    run(["-i", sc.src, "-t", q(slot), "-vf", chain, ...enc]);
    mode = d < slot ? "hold" : "trim";
  } else {
    const avail = Math.min(dur(sc.src), sc.to ?? Infinity) - sc.from;
    const pre = sc.crop ? POPUP_CROP : "";
    let chain = pre + NORM_AREA;
    if (avail >= slot) {
      mode = "trim";
      if (SPEED_UP_ALLOWED.has(sc.n) && avail > slot * 1.05) { // only waiting screens, labelled
        chain = `${pre}setpts=${q(slot / avail)}*PTS,${NORM_AREA}`; mode = "sped up";
      }
    } else {
      mode = "hold";
      chain += `,tpad=stop_mode=clone:stop_duration=${q(slot - avail + 1)}`;
    }
    run(["-ss", String(sc.from), "-t", q(avail), "-i", sc.src, "-t", q(slot), "-vf", chain, ...enc]);
  }
  parts.push(out);
  // Scene n is narration line n (the line-to-scene map in demo/narration-script.md).
  plan.push({ scene: sc.n, line: sc.n, id: sc.id, mode, slot: +slot.toFixed(3), start: +B[k].toFixed(3), from: sc.from ?? null,
    source: sc.src ? path.relative(ROOT, sc.src) : "verify card", speedUp: mode === "sped up" });
});

// Concat the scene clips (stream copy: all clips share the same codec settings).
const list = path.join(SEG, "list.txt");
writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n") + "\n");
const picture = path.join(SEG, "picture.mp4");
run(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", picture]);

// ---- 4. captions, timed to the voice segments (one cue per sentence) ----
const cues = [];
LINES.forEach((line, i) => {
  const sentences = line.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
  const chars = sentences.reduce((a, x) => a + x.length, 0);
  let t = segs[i].s;
  sentences.forEach((x) => {
    const d = (segs[i].e - segs[i].s) * (x.length / chars);
    cues.push({ start: t, end: t + Math.max(d - 0.08, 0.8), text: x, line: i + 1 });
    t += d;
  });
});
const srt = cues.map((c, n) => `${n + 1}\n${ts(c.start).replace(".", ",")} --> ${ts(c.end).replace(".", ",")}\n${c.text}\n`).join("\n");
writeFileSync(path.join(OUT, `${TAG}captions.srt`), srt);
const ass = [
  "[Script Info]", "ScriptType: v4.00+", "PlayResX: 1920", "PlayResY: 1080", "WrapStyle: 0", "",
  "[V4+ Styles]",
  "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
  "Style: Cap,Arial,46,&H00FFFFFF,&H000000FF,&H00000000,&HB0201620,-1,0,0,0,100,100,0,0,3,10,0,2,120,120,22,1",
  "Style: Label,Arial,36,&H00FFFFFF,&H000000FF,&H00000000,&HD06E4F06,-1,0,0,0,100,100,0,0,3,6,0,9,40,40,40,1",
  "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ...cues.map((c) => `Dialogue: 0,${assTs(c.start)},${assTs(c.end)},Cap,,0,0,0,,${c.text}`),
  ...plan.filter((p) => p.speedUp).map((p) => `Dialogue: 1,${assTs(p.start)},${assTs(p.start + p.slot)},Label,,0,0,0,,sped up`),
  ...(LABEL ? [`Dialogue: 2,0:00:00.00,${assTs(total)},Label,,0,0,0,,${LABEL}`] : []),
  ...(total >= LIMIT ? [`Dialogue: 3,0:00:00.00,${assTs(total)},Label,,0,0,0,,OVER 2:00: review render, trim before upload`] : []),
  "",
].join("\n");
writeFileSync(path.join(OUT, `${TAG}captions.ass`), ass);

// ---- 5. audio: the voice only (or a silent track when provisional); no music or pad (owner, 19 Dec) ----
const name = `${TAG}handover-desk-${PROVISIONAL ? "provisional" : "final"}.mp4`;
const finalMp4 = path.join(OUT, name);
const encode = ["-map", "[vv]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-profile:v", "high", "-r", "30",
  "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", q(total), "-movflags", "+faststart"];
const burn = `[0:v]subtitles=${TAG}captions.ass[vv]`; // cwd is OUT, so the filter needs no path
if (PROVISIONAL) {
  run(["-i", picture, "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000", "-filter_complex", `${burn};[1:a]anull[a]`, ...encode, finalMp4]);
} else {  // Two-pass loudness: measure the mix, then apply the measured gain linearly (no dynamic squashing).
  const mixWav = path.join(SEG, "mix.wav");
  const mixFc = `[0:a]aresample=48000,pan=stereo|c0=c0|c1=c0,atrim=0:${q(total)},apad=whole_dur=${q(total)}[v];` +    `[v]acompressor=threshold=0.02:ratio=6:attack=5:release=120:makeup=4,alimiter=limit=0.84:attack=3:release=60:level=disabled[a]`;
  run(["-i", voiceFile, "-filter_complex", mixFc, "-map", "[a]", "-c:a", "pcm_s24le", "-ar", "48000", mixWav]);
  const measureRun = spawnSync(FFMPEG, ["-hide_banner", "-i", mixWav, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf8" });
  const jm = measureRun.stderr.slice(measureRun.stderr.lastIndexOf("{"), measureRun.stderr.lastIndexOf("}") + 1);
  const m = JSON.parse(jm);
  const loud = `loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  const fc = `${burn};[1:a]${loud},alimiter=limit=0.84:level=disabled[a]`; // 0.84 linear = -1.5 dBFS ceiling
  run(["-i", picture, "-i", mixWav, "-filter_complex", fc, ...encode, finalMp4]);
}

// ---- 6. verify: ffprobe fields and loudness ----
const checks = {
  duration: +probe(finalMp4, "format=duration"),
  video: probe(finalMp4, "stream=codec_name,width,height,r_frame_rate,pix_fmt:stream=codec_name"),
  streams: probe(finalMp4, "stream=codec_type,codec_name").split("\n"),
};
const lufs = spawnSync(FFMPEG, ["-hide_banner", "-i", finalMp4, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" }).stderr;
const integrated = [...lufs.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].map((m) => +m[1]).pop();
const truePeak = [...lufs.matchAll(/Peak:\s+(-?[\d.]+) dBFS/g)].map((m) => +m[1]).pop();
checks.integratedLufs = integrated ?? null;
checks.truePeakDb = truePeak ?? null;
writeFileSync(path.join(OUT, `${TAG}fit-plan.json`), JSON.stringify({
  mode: PROVISIONAL ? "provisional (estimated timing, silent)" : "voice",
  voice: voiceFile ? path.relative(ROOT, voiceFile) : null,
  total: +total.toFixed(3), limit: LIMIT,
  lines: LINES.map((t, i) => ({ line: i + 1, start: +segs[i].s.toFixed(3), end: +segs[i].e.toFixed(3), text: t })),
  scenes: plan, cues: cues.length, check: checks,
}, null, 2));
console.log(`${name}: ${total.toFixed(2)} s, ${checks.video}`);
console.log(`streams: ${checks.streams.join(" | ")}; integrated ${integrated} LUFS, true peak ${truePeak} dBFS`);
console.log(`captions: ${cues.length} cues; scenes: ${plan.map((p) => `${p.scene}:${p.mode}`).join(" ")}`);
