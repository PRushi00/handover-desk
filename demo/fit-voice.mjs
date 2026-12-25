// Voice-first edit: cuts the recorded footage from mark to mark so each press and result lands on its
// spoken word, adds captions and the two cards, and muxes the finished voice unchanged.
//
//   node demo/fit-voice.mjs                 dry run footage (tools/.tmp/video2/raw), labelled ROUGH CUT
//   HD_RAW=demo/out/raw2 node demo/fit-voice.mjs --out demo/out/final2      the real video
//
// Needs: marks.json and clips from demo/record.mjs; the voice (demo/narration/voice-2.wav, git-ignored)
// and its phrase times (tools/.tmp/video2/timeline.json), both written by demo/voice-edit.py.
// Shots and captions are written in ORIGINAL-recording times (demo/shot-list.md), so changing a pause
// in the voice edit moves everything with it.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import { COLOURS, caption, end, painter, title } from "./cards.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const ROOT = process.cwd();
const RAW = path.resolve(ROOT, process.env.HD_RAW ?? "tools/.tmp/video2/raw");
const OUT = path.resolve(ROOT, opt("--out", "tools/.tmp/video2/out"));
const SEG = path.join(OUT, "seg");
const VOICE = path.resolve(ROOT, opt("--voice", "demo/narration/voice-2.wav"));
const { total, phrases } = JSON.parse(readFileSync(path.resolve(ROOT, opt("--timeline", "tools/.tmp/video2/timeline.json")), "utf8"));
const { live, marks, sizes, pageColours, videos } = JSON.parse(readFileSync(path.join(RAW, "marks.json"), "utf8"));
const LIMIT = 115;
// The voice file has 2 s of quiet at its end: stop the video 1.2 s after the last word.
const length = Math.min(total, phrases.at(-1).end + 1.2);
if (total >= LIMIT) throw new Error(`voice is ${total} s, limit ${LIMIT}`);

// ---- original-recording time -> video time ----
const P = Object.fromEntries(phrases.map((p) => [p.id, p]));
const T = (src) => {
  const p = [...phrases].reverse().find((x) => src >= x.src[0] - 0.4) ?? phrases[0];
  return p.start + (src - p.src[0]);
};

// ---- shots: [video time it starts, mark, seconds of footage before the mark, most seconds to play] ----
// `on(mark, word)` cuts at `at` and lets the press land on the word.
const at = (t, mark, pre = 0.1, play = Infinity) => ({ t, mark, pre, play });
const on = (t, mark, word) => ({ t, mark, pre: word - t, play: Infinity });
const SHOTS = [
  { t: 0, card: title },
  at(T(14.08) - 0.1, "outgoing", 0.3),
  { t: P.p2.start - 0.2, card: title },
  { ...at(T(17.76) - 0.3, "doors", 0.3), push: true },
  { ...at(T(24.52) - 0.3, "home", 0.3, 5), push: true }, // capped before the recording scrolls on to the doors
  at(T(30.26) - 0.1, "outgoing"),
  at(T(31.46) - 0.1, "incoming"),
  on(T(34.38) - 0.1, "how.allow", T(36.64)),
  at(P.p6.start - 0.3, "start.ready", 0, 1.2),
  on(T(41.98) - 0.8, "start", T(41.98) + 0.2),
  on(T(43.24) - 0.6, "read", T(43.3)),
  on(T(43.7), "read.allow", T(44.45)),
  at(T(45.0) - 0.1, "read.done"),
  on(P.p8.start - 0.6, "to2", P.p8.start - 0.1),
  on(P.p8.start + 0.1, "drill1", T(47.1)),
  at(T(48.3) - 0.3, "drill1.card", 0, 1),
  on(T(50.9), "drill1.allow", T(51.5)),
  at(T(51.75), "drill1.done", 0.4),
  on(P.p11.start - 0.6, "to3", T(55.0)),
  on(T(55.45), "explain", T(55.95)),
  at(P.p12.start - 0.1, "explain.card", 0, 1), // the reply and the card to search the old files
  on(P.p13.start - 0.7, "explain.allow", P.p13.start + 0.1),
  at(P.p13.start + 0.75, "find", 0), // the found step lands on "we find the missing step"
  at(P.p14.start - 0.3, "reply.again", 0.1),
  on(P.p15.start - 0.6, "to4", P.p15.start - 0.15),
  on(P.p15.start, "ask", T(71.15)),
  on(T(71.9), "send", P.p15.end + 1.1),
  { ...on(P.p16.start - 0.35, "publish", T(73.36) - 0.4), zoom: 1.1 },
  { ...on(T(73.36) + 0.1, "publish.ok", T(73.36) + 1.3), zoom: 1.1 }, // "Publish it": the window and the pointer moving to it are seen
  { ...at(T(73.36) + 1.6, "published"), zoom: 1.07 },
  on(P.p16.end + 0.9, "to5", P.p16.end + 2.9), // "Version two is out" gets read
  on(P.p17.start - 0.4, "drill2", T(76.2)),
  on(T(76.35), "drill2.allow", P.p17.end + 0.4),
  at(T(76.9) - 0.1, "drill2.done"),
  on(P.p18.end + 0.5, "to6", P.p18.end + 1.0),
  on(P.p19.start - 0.15, "check", T(79.5)),
  at(T(79.9), "check.card", 0, 1),
  on(P.p20.start - 0.8, "check.allow", P.p20.start - 0.4),
  at(P.p20.start + 0.2, "check.done"),
  on(T(84.2), "except", T(85.0)),
  at(T(85.15), "reason", 0.1),
  on(T(87.3), "except.ok", T(88.0)),
  at(P.p20.end + 0.1, "ready", 0.1, 1),
  on(P.p20.end + 1.6, "approve", P.p20.end + 2.1),
  on(P.p21.start - 0.05, "sign", T(89.45)),
  at(T(90.15) - 0.3, "receipt"), // the signing line is not held
  at(T(91.0), "tiles", 0.1),
  at(T(92.1), "accepted", 0.8),
  on(P.p22.start - 0.4, "verify", T(93.9)),
  at(T(94.4), "verified"),
  { ...at(P.p23.start - 0.3, "real", 0.1), zoom: 1.09 },
  { t: P.p27.start - 0.35, card: end },
].filter((s) => s.card || marks[s.mark] || (console.log(`no mark "${s.mark}": shot skipped`), false));

// ---- captions, as spoken: [original time of the first word, text]; each stays until the next or its phrase ends ----
const CUES = [
  [11.6, "When a company changes its IT provider,"], [14.08, "the old one leaves a backup plan."],
  [16.14, "But does it work?"],
  [17.76, "If a step is missing,"], [19.16, "you might only find out after a crash,"], [21.34, "when the whole team is gone."],
  [24.52, "Handover Desk finds the problem before you sign."],
  [28.36, "It’s three websites: yours, the old provider’s, and the new provider’s."], [32.02, "Each has its own AI agent,"], [33.94, "and they only contact each other after you say yes."],
  [38.78, "Here’s how to use it."],
  [41.98, "Press start, and get the old provider’s documents, all digitally signed."],
  [46.76, "Run the test."],
  [48.28, "The new provider tries the plan on a practice copy."],
  [51.64, "One of the three customer accounts is missing."],
  [55.0, "Find out why."],
  [56.46, "Its agent says what it needs,"],
  [60.97, "and we find the missing step in the old provider’s files."],
  [64.94, "The reply is recorded."],
  [70.76, "Ask for the fix."],
  [72.52, "The old provider publishes version two."],
  [76.0, "Test again."],
  [76.9, "All three accounts come back."],
  [78.88, "Now fixed rules, not AI, check every document."],
  [83.1, "One is refused, so to go on,"], [85.34, "you must write down why you accept it."],
  [88.75, "Only you can sign, and your receipt shows"], [90.8, "what was tested and what you accepted,"],
  [93.82, "and anyone can check it."],
  [95.9, "What is real?"],
  [97.48, "The test and the signatures are real."],
  [99.58, "The recovery steps are adapted from GitLab’s public plan."],
  [102.96, "The companies and accounts are made up."],
  [105.18, "Handover Desk."],
  [106.32, "Test the plan before you sign."],
];
const CHIPS = [
  [P.p14.start, P.p14.end + 0.9, "Recorded reply. No AI key needed."],
  [P.p25.start, P.p26.end + 0.5, "Recovery steps: GitLab’s runbook. MIT licence, Copyright GitLab, Inc.", 850], // on the white strip under the green section
];
const cues = CUES.map(([src, text], i) => {
  const p = [...phrases].reverse().find((x) => src >= x.src[0] - 0.4);
  const next = CUES[i + 1] ? T(CUES[i + 1][0]) : total;
  return { start: Math.max(p.start, T(src)), end: Math.min(next - 0.04, p.end + 0.45), text };
});

// ---- render ----
const run = (a) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...a], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${(r.stderr || "").split("\n").slice(-6).join("\n")}`);
};
const probe = (f) => +spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }).stdout;
const hex = (rgb) => `0x${rgb.match(/\d+/g).slice(0, 3).map((n) => (+n).toString(16).padStart(2, "0")).join("")}`;
const band = `pad=1920:1080:0:0:color=${COLOURS.yellow},setsar=1,fps=30,format=yuv420p`;
rmSync(SEG, { recursive: true, force: true });
mkdirSync(SEG, { recursive: true });
const paint = await painter();
const parts = [];
const plan = [];
const frames = [...SHOTS.map((s) => Math.round(s.t * 30)), Math.round(length * 30)];
for (const [i, shot] of SHOTS.entries()) {
  const n = frames[i + 1] - frames[i];
  if (n <= 0) throw new Error(`shot ${i} (${shot.mark}) has no time: ${shot.t.toFixed(2)}`);
  const out = path.join(SEG, `shot-${String(i).padStart(2, "0")}.mp4`);
  const enc = ["-an", "-frames:v", String(n), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-r", "30", out];
  if (shot.card) {
    const png = path.join(SEG, `card-${i}.png`);
    await paint.draw(shot.card, png);
    run(["-loop", "1", "-framerate", "30", "-i", png, "-vf", "format=yuv420p", ...enc]);
  } else {
    const mark = marks[shot.mark];
    const src = path.join(ROOT, videos[mark.page]);
    const from = Math.max(0, mark.t - shot.pre);
    const popup = mark.page === "popup";
    const fit = popup
      ? `crop=${sizes.popup[0]}:${Math.round(sizes.popup[1] * 0.946)}:0:${Math.round(sizes.popup[1] * 0.054)},scale=1920:936:force_original_aspect_ratio=decrease:flags=lanczos,pad=1920:936:(ow-iw)/2:0:color=${hex(pageColours.popup)}`
      : "scale=1920:936:force_original_aspect_ratio=increase:flags=lanczos,crop=1920:936:0:0";
    // setpts then fps before the clone-pad: a slot longer than the footage holds the last frame.
    const length = Math.min(n / 30, shot.play, probe(src) - from);
    // A slow push-in (2%, anchored at the bottom) so a long still page is not a frozen picture.
    const push = shot.push ? `,scale=w='2*trunc(960*(1+0.02*t/${(n / 30).toFixed(2)}))':h=-2:eval=frame:flags=lanczos,crop=1920:936:(iw-1920)/2:ih-936` : "";
    // A still zoom from the top: keeps a line sliced by the page fold out of the picture.
    const zoom = shot.zoom ? `,scale=${2 * Math.round(960 * shot.zoom)}:-2:flags=lanczos,crop=1920:936:(iw-1920)/2:0` : "";
    run(["-ss", from.toFixed(3), "-t", length.toFixed(3), "-i", src, "-vf", `${fit},fps=30,tpad=stop=-1:stop_mode=clone${push}${zoom},${band}`, ...enc]);
  }
  parts.push(out);
  plan.push({ shot: i, start: +shot.t.toFixed(2), seconds: +(n / 30).toFixed(2), show: shot.card ? "card" : shot.mark });
}
const list = path.join(SEG, "list.txt");
writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n") + "\n");
const picture = path.join(SEG, "picture.mp4");
run(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", picture]);

const marksOnTop = [
  ...cues.map((c) => ({ ...c, html: caption(c.text) })),
  ...CHIPS.map(([start, end_, text, top]) => ({ start, end: end_, html: caption(text, "chip", top) })),
  ...(live ? [] : [{ start: 0, end: total, html: caption("ROUGH CUT: stand-in pictures", "note") }]),
];
for (const [k, m] of marksOnTop.entries()) {
  m.png = path.join(SEG, `cue-${String(k).padStart(2, "0")}.png`);
  await paint.draw(m.html, m.png);
}
await paint.close();
const graph = path.join(SEG, "overlay.txt");
writeFileSync(graph, marksOnTop.map((m, k) => `[${k ? `v${k}` : "0:v"}][${k + 1}:v]overlay=enable='between(t,${m.start.toFixed(3)},${m.end.toFixed(3)})'[v${k + 1}]`).join(";\n"));
const finalMp4 = path.join(OUT, live ? "handover-desk-final.mp4" : "handover-desk-rough.mp4");
run(["-reinit_filter", "0", "-i", picture, ...marksOnTop.flatMap((m) => ["-i", m.png]), "-i", VOICE, "-/filter_complex", graph,
  "-map", `[v${marksOnTop.length}]`, "-map", `${marksOnTop.length + 1}:a`, "-t", length.toFixed(3),
  "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", finalMp4]);

const ts = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace(".", ",");
writeFileSync(path.join(OUT, "captions.srt"), cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join("\n"));
writeFileSync(path.join(OUT, "fit-plan.json"), JSON.stringify({ live, total: length, shots: plan }, null, 2));
const lufs = spawnSync("ffmpeg", ["-hide_banner", "-i", finalMp4, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" }).stderr;
console.log(`${finalMp4}\n${probe(finalMp4)} s, ${plan.length} shots, ${cues.length} cues, ${[...lufs.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop()?.[1]} LUFS, true peak ${[...lufs.matchAll(/Peak:\s+(-?[\d.]+) dBFS/g)].pop()?.[1]} dBFS`);
