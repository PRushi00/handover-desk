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

## Order to rebuild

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
