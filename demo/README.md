# demo/: Handover Desk video, screenshots and live-demo kit

What is here (text and scripts are committed; videos, recordings and screenshots are gitignored):

| Path | What it is |
|---|---|
| `shot-list.md` | Current: every spoken sentence, its time, the screen, the action, and whether the screen bears it out |
| `record.mjs` | Records the line clips. Dry (offline) by default; `--live` for the real take |
| `fit-voice.mjs` | Cuts the clips to the voice, draws cards and captions, muxes the edited voice |
| `cards.mjs` | Title card, end card, captions (the sites' font and colours) |
| `local-api.mjs` | Offline stand-in for the three sites, for dry runs |
| `screenshots.mjs` | Deck screenshots, run once per width; dry by default, `--live` for the public sites |
| `voice-edit.py` | Cuts, pauses and loudness for the recorded narration (`voice-script-2.md`); no voice file is committed |
| `script.md`, `run-sheet.md`, `critique.md` | Written for the old screens; not yet redone |
| `edit.mjs`, `title-cards/` | Superseded by `fit-voice.mjs` and `cards.mjs`; they do not work with the new recording |

## Make the video (after the deploy)

1. `python demo/voice-edit.py`, then `node demo/record.mjs` (dry run) and `node demo/fit-voice.mjs` for a rough cut.
2. `node demo/record.mjs --live`, then `npm run demo:daily`.
3. `HD_RAW=demo/out/raw2 node demo/fit-voice.mjs --out demo/out/final2`. Output: `handover-desk-final.mp4`, `captions.srt`, `fit-plan.json`.

Screenshots: `node demo/screenshots.mjs 1920 --live`, then `390 --live`.

## Limits (say these when you show the cut)

- Keyless path only; every recorded AI reply is labelled on screen.
- The provider's native publish confirm is not on camera (Playwright cannot record native dialogs; a window grab came out black).
- The companies and the three records are made up; the recovery steps come from the plan GitLab publishes (MIT licence).
- The receipt verifies with `tools/verify-receipt.mjs`: an evidence check, not an audit.
