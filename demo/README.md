# demo/: Handover Desk video, screenshots and live-demo kit

What is here (text and scripts are committed; videos, recordings and screenshots are gitignored):

| Path | What it is |
|---|---|
| `script.md` | The narration script, timed to the cut, with the swap point, the claims table and the known gaps |
| `run-sheet.md` | Live demo run sheet: pre-demo checklist (keep-warm check), click path with budget, rehearsal log, fallbacks |
| `critique.md` | Three critique rounds: what was checked, what was ranked, what changed |
| `record.mjs` | One command: resets the public demo state, records the keyless core flow at 1920x1080 (Playwright videos), downloads the receipt, saves the offline verify output |
| `edit.mjs` | Builds the cut from the recording: segments, a verify text card, the removable captions file, a silent AAC placeholder track, ffprobe-ready H.264 |
| `screenshots.mjs` | Deck screenshots of each core-flow step at 1920 and 390 px (run once per width) |
| `title-cards/` | HyperFrames project for the intro card (`index.html`, 6 s) and the end card (`compositions/endcard.html`, 6 s) |

Outputs (gitignored):
- `demo/out/final/handover-desk-screen-cut.mp4`: the screen cut, 1920x1080, 30 fps, H.264 High, yuv420p, AAC, faststart, 104.5 s. The audio track is silent; the user's narration replaces it.
- `demo/out/final/captions.srt`: captions, removable (not burned in).
- `demo/out/final/edit-plan.json`: each segment, its start, length and caption.
- `demo/out/raw/`: the recording (page videos, receipt.json, verify-output.txt, beats.json).
- `demo/out/titles/`: HyperFrames intro.mp4 and endcard.mp4.
- `demo/screenshots/1920/` and `demo/screenshots/390/`: 14 deck screenshots per width.

## Voice-first run (18 Dec, current)

The narrator reads `narration-script.md` (14 lines, 2 s pause after each) into `demo/narration/voice.(m4a|mp3|wav)`. The edit fits the scenes to that voice.

1. `node demo/record.mjs` (demo reset, recording, demo reset; production Blob state).
2. `cd demo/title-cards && HYPERFRAMES_NO_TELEMETRY=1 npx hyperframes@0.9.52 render -o ../out/titles/intro.mp4` and `... render -c compositions/endcard.html -o ../out/titles/endcard.mp4`.
3. `node demo/screenshots.mjs 1920`, then `node demo/screenshots.mjs 390`, then `npm run -s demo:reset`.
4. `node demo/fit-voice.mjs` once `demo/narration/voice.*` exists. Output: `demo/out/final/handover-desk-final.mp4`, `captions.srt`, `captions.ass`, `fit-plan.json`.
   - Exits 2 and writes nothing if the take does not split into 14 lines (it prints each segment; fix the take, or add `demo/narration/takes.json` with `{"segments":[[start,end] x 14]}`), or if the total is 2:00 or more (it names the longest lines to trim).
   - `node demo/fit-voice.mjs --provisional` renders the estimate-timed silent cut, labelled PROVISIONAL, as `handover-desk-provisional.mp4`.
   - `--tag TEST-ONLY- --out <dir>` keeps a test run out of the final folder.

Audio: the voice is loudness-normalised to -14 LUFS with a true peak at -1.5 dBTP, plus a quiet pad made in code (no third-party music). Captions are the script's own sentences, timed to the detected voice segments; no speech-to-text runs.

`edit.mjs` is the older silent cut (pre-voice) and is superseded by `fit-voice.mjs`.

## Order to rebuild (older, silent cut)

1. `FFMPEG=<path to ffmpeg.exe> node demo/record.mjs` (writes production Blob state; starts and ends clean with a reset).
2. `cd demo/title-cards && npx hyperframes@0.9.52 render -o ../out/titles/intro.mp4` and `... render -c compositions/endcard.html -o ../out/titles/endcard.mp4` (FFmpeg must be on PATH; set `HYPERFRAMES_NO_TELEMETRY=1`).
3. `FFMPEG=<path> node demo/edit.mjs`.
4. `node demo/screenshots.mjs 1920`, then `node demo/screenshots.mjs 390`.
5. `npm run demo:reset` (must print the PASS lines).

## Limits (say these when you show the cut)

- Keyless path only. Live BYOK footage is not recorded (the user's real-key run, around 23 Dec). Step 3 is the swap point.
- The provider's native publish confirm is not on camera (Playwright cannot record native dialogs; a window grab came out black).
- All providers are fictional and all data is synthetic demo data (C23).
- The receipt verifies with `tools/verify-receipt.mjs`: an evidence check, not an audit.
