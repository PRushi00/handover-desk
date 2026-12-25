// Voice-first edit: fits the recorded scenes to the narrator's voice, one scene per line of narration.
//
//   node demo/fit-voice.mjs                     (voice file: demo/narration/voice.(m4a|mp3|wav))
//   node demo/fit-voice.mjs --provisional       (no voice yet: estimated timing, silent, labelled PROVISIONAL)
//   options: --voice <file>  --out <dir>  --tag <prefix>  (tests use --tag TEST-ONLY- --out <scratch dir>)
//
// Needs: demo/out/raw (from demo/record.mjs --live; HD_RAW for another folder, such as a dry run),
// demo/narration-script.md (the 14 lines), FFmpeg/ffprobe on PATH (or FFMPEG / FFPROBE env vars).
// Cards and captions are drawn by demo/cards.mjs; the shots are listed in demo/shot-list.md.
// If demo/out/final-v1/handover-desk-final.mp4 (the approved cut) is there, its audio is copied
// unchanged; otherwise the same chain that made it runs on the voice file.
// Outputs in --out (default demo/out/final):
//   handover-desk-final.mp4 | handover-desk-provisional.mp4   1920x1080, 30 fps, H.264 High, yuv420p, AAC, faststart
//   <prefix>captions.srt     captions (also burned in), one cue per sentence, timed to the voice
//   <prefix>fit-plan.json    segments found, every scene's slot, source, mode, caption and the ffprobe check
// Stops (exit 2, nothing written) when the take does not split into 14 lines, or when the total is 2:00 or more.
// No speech-to-text runs: caption text is the script's own line text, timed to the detected voice segments.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { COLOURS, caption, end, painter, title, verify } from "./cards.mjs";

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const PROVISIONAL = args.includes("--provisional");
const TAG = opt("--tag") ?? "";
const ROOT = process.cwd();
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const FFPROBE = process.env.FFPROBE ?? "ffprobe";
const RAW = path.resolve(ROOT, process.env.HD_RAW ?? "demo/out/raw");
const APPROVED = path.join(ROOT, "demo/out/final-v1/handover-desk-final.mp4");
const OUT = path.resolve(ROOT, opt("--out") ?? "demo/out/final");
const SEG = path.join(OUT, `${TAG}seg`);
const FPS = 30;
const LIMIT = 120; // the event: under 2 minutes
const TAIL = 2.0; // the script's 2-second pause after the last line
const WORDS_PER_SEC = 2.5; // estimate, provisional mode only
const LABEL = TAG ? "TEST ONLY, not the final" : PROVISIONAL ? "PROVISIONAL: silent, script captions" : "";
const NORM = "scale=1920:1080,setsar=1,fps=30,format=yuv420p";
// Page footage sits in a 1664x936 area at the top; the bottom 144 px is the yellow caption band, so captions never cover UI.
const NORM_AREA = `scale=1664:936:force_original_aspect_ratio=decrease:flags=lanczos,pad=1664:936:(ow-iw)/2:(oh-ih)/2:color=${COLOURS.yellow},pad=1920:1080:128:0:color=${COLOURS.ink},drawbox=x=0:y=936:w=1920:h=144:color=${COLOURS.yellow}:t=fill,setsar=1,fps=30,format=yuv420p`;
const q = (n) => n.toFixed(3);

// ---- inputs ----
const LINES = (() => {
  const md = readFileSync(path.join(ROOT, "demo/narration-script.md"), "utf8");
  const block = md.split("## The lines")[1]?.split("## Notes for the editor")[0] ?? "";
  return [...block.matchAll(/^(\d+)\.\s+(.+)$/gm)].map((m) => m[2].trim());
})();
if (LINES.length !== 14) throw new Error(`expected 14 narration lines, found ${LINES.length}`);

const beats = JSON.parse(readFileSync(path.join(RAW, "beats.json"), "utf8"));
// Where in its scene (seconds) the recorded moment `hit` lands, so the result is seen as the words are
// said. Measured from the voice's own pauses; see demo/shot-list.md.
const LAND = { 2: 3.2, 3: 9.0, 4: 4.1, 5: 1.2, 6: 1.3, 8: 2.4, 9: 1.7, 10: 2.3, 11: 4.4, 13: 2.5 };
const CARDS = { 1: title, 12: verify(readFileSync(path.join(RAW, "verify-output.txt"), "utf8")), 14: end };
const IDS = ["title card", "three websites", "step 1: consent and documents", "step 2: the drill fails", "step 3: recorded reply",
  "step 3: the passage found", "provider's own window", "provider publishes version two", "step 5: all three come back",
  "step 6: named exception", "approval and receipt", "offline check (CLI output)", "how it works: yes first, then the key", "end card"];
const SCENES = IDS.map((id, i) => {
  const n = i + 1;
  if (CARDS[n]) return { n, id, kind: "card", html: CARDS[n] };
  const l = beats.lines[n];
  if (!l) throw new Error(`no clip for line ${n} in beats.json`);
  return { n, id, kind: "video", src: path.join(ROOT, beats.videos[l.page]), at: l.from - beats.pageStarts[l.page],
    hit: l.hit ? l.hit - beats.pageStarts[l.page] : null, crop: l.page === "popup" ? `crop=${beats.popupSize.join(":")}:0:0,` : "" };
});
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

// ---- 3. one clip per scene, exactly its slot long ----
const plan = [];
const parts = [];
const paint = await painter();
for (const [k, sc] of SCENES.entries()) {
  const slot = slots[k];
  const out = path.join(SEG, `scene-${String(sc.n).padStart(2, "0")}.mp4`);
  const enc = ["-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-r", "30", out];
  let mode = "still";
  let from = null;
  if (sc.kind === "card") {
    const png = path.join(SEG, `card-${sc.n}.png`);
    await paint.draw(sc.html, png);
    run(["-loop", "1", "-framerate", "30", "-i", png, "-t", q(slot), "-vf", NORM, ...enc]);
  } else {
    from = Math.max(0, sc.hit != null && LAND[sc.n] != null ? sc.hit - LAND[sc.n] : sc.at);
    const avail = dur(sc.src) - from;
    let chain = sc.crop + NORM_AREA;
    mode = avail >= slot ? "trim" : "hold";
    if (mode === "hold") chain += `,tpad=stop_mode=clone:stop_duration=${q(slot - avail + 1)}`;
    else if (SPEED_UP_ALLOWED.has(sc.n) && avail > slot * 1.05) { // only waiting screens, labelled
      chain = `${sc.crop}setpts=${q(slot / avail)}*PTS,${NORM_AREA}`; mode = "sped up";
    }
    run(["-ss", q(from), "-t", q(avail), "-i", sc.src, "-t", q(slot), "-vf", chain, ...enc]);
  }
  parts.push(out);
  // Scene n is narration line n (the line-to-scene map in demo/narration-script.md).
  plan.push({ scene: sc.n, line: sc.n, id: sc.id, mode, slot: +slot.toFixed(3), start: +B[k].toFixed(3), from: from == null ? null : +from.toFixed(2),
    source: sc.src ? path.relative(ROOT, sc.src) : "drawn card", speedUp: mode === "sped up" });
}

// Concat the scene clips (stream copy: all clips share the same codec settings).
const list = path.join(SEG, "list.txt");
writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n") + "\n");
const picture = path.join(SEG, "picture.mp4");
run(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", picture]);

// ---- 4. captions, timed to the voice segments (one cue per sentence) ----
const cues = [];
// Where one sentence ends and the next begins: the longest real pause near the estimate, if there is one.
const pauses = voiceFile ? [...spawnSync(FFMPEG, ["-hide_banner", "-i", voiceFile, "-af", "silencedetect=noise=-35dB:d=0.25", "-f", "null", "-"], { encoding: "utf8" }).stderr
  .matchAll(/silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)].map((m) => ({ end: +m[1], len: +m[2] })) : [];
LINES.forEach((line, i) => {
  const sentences = line.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
  const chars = sentences.reduce((a, x) => a + x.length, 0);
  let done = 0;
  const starts = sentences.map((x) => {
    const guess = segs[i].s + (segs[i].e - segs[i].s) * (done / chars);
    const near = done && pauses.filter((p) => Math.abs(p.end - guess) < 1.5 && p.end > segs[i].s && p.end < segs[i].e).sort((a, b) => b.len - a.len)[0];
    done += x.length;
    return near ? near.end : guess;
  });
  sentences.forEach((x, k) => cues.push({ start: starts[k], end: Math.max((starts[k + 1] ?? segs[i].e) - 0.08, starts[k] + 0.8), text: x, line: i + 1 }));
});
const srt = cues.map((c, n) => `${n + 1}\n${ts(c.start).replace(".", ",")} --> ${ts(c.end).replace(".", ",")}\n${c.text}\n`).join("\n");
writeFileSync(path.join(OUT, `${TAG}captions.srt`), srt);
// Captions are pictures (the site's own font); each is laid over the picture for its cue.
const marks = [
  ...cues.map((c) => ({ ...c, note: false })),
  ...plan.filter((p) => p.speedUp).map((p) => ({ start: p.start, end: p.start + p.slot, text: "sped up", note: true })),
  ...(LABEL || total >= LIMIT ? [{ start: 0, end: total, text: LABEL || "OVER 2:00: review render, trim before upload", note: true }] : []),
];
for (const [k, m] of marks.entries()) {
  m.png = path.join(SEG, `cue-${String(k).padStart(2, "0")}.png`);
  await paint.draw(caption(m.text, m.note), m.png);
}
await paint.close();
const captioned = path.join(SEG, "captioned.mp4");
run(["-reinit_filter", "0", "-i", picture, ...marks.flatMap((m) => ["-i", m.png]), "-filter_complex",
  marks.map((m, k) => `[${k ? `v${k}` : "0:v"}][${k + 1}:v]overlay=enable='between(t,${q(m.start)},${q(m.end)})'[v${k + 1}]`).join(";"),
  "-map", `[v${marks.length}]`, "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", captioned]);

// ---- 5. audio: the voice only (or a silent track when provisional); no music or pad (owner, 19 Dec) ----
const name = `${TAG}handover-desk-${PROVISIONAL ? "provisional" : "final"}.mp4`;
const finalMp4 = path.join(OUT, name);
const video = ["-c:v", "copy", "-t", q(total), "-movflags", "+faststart"];
const encode = ["-map", "0:v", "-map", "[a]", ...video, "-c:a", "aac", "-b:a", "192k", "-ar", "48000"];
if (PROVISIONAL) {
  run(["-i", captioned, "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000", "-filter_complex", "[1:a]anull[a]", ...encode, finalMp4]);
} else if (existsSync(APPROVED)) {
  run(["-i", captioned, "-i", APPROVED, "-map", "0:v", "-map", "1:a", ...video, "-c:a", "copy", finalMp4]);
} else {
  // Two-pass loudness: measure the mix, then apply the measured gain linearly (no dynamic squashing).
  const mixWav = path.join(SEG, "mix.wav");
  const mixFc = `[0:a]aresample=48000,pan=stereo|c0=c0|c1=c0,atrim=0:${q(total)},apad=whole_dur=${q(total)}[v];` +
    `[v]acompressor=threshold=0.02:ratio=6:attack=5:release=120:makeup=4,alimiter=limit=0.84:attack=3:release=60:level=disabled[a]`;
  run(["-i", voiceFile, "-filter_complex", mixFc, "-map", "[a]", "-c:a", "pcm_s24le", "-ar", "48000", mixWav]);
  const measureRun = spawnSync(FFMPEG, ["-hide_banner", "-i", mixWav, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf8" });
  const jm = measureRun.stderr.slice(measureRun.stderr.lastIndexOf("{"), measureRun.stderr.lastIndexOf("}") + 1);
  const m = JSON.parse(jm);
  const loud = `loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  const fc = `[1:a]${loud},alimiter=limit=0.84:level=disabled[a]`; // 0.84 linear = -1.5 dBFS ceiling
  run(["-i", captioned, "-i", mixWav, "-filter_complex", fc, ...encode, finalMp4]);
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
