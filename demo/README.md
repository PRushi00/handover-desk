# demo/: Handover Desk video, screenshots and live-demo kit

What is here (text and scripts are committed; videos, recordings and screenshots are gitignored):

| Path | What it is |
|---|---|
| `shot-list.md` | Current: every spoken sentence, its time, the screen, the action, and whether the screen bears it out |
| `record.mjs` | Records the line clips. Dry (offline) by default; `--live` for the real take |
| `fit-voice.mjs` | Cuts the clips to the voice, draws cards and captions, copies the approved audio |
| `cards.mjs` | Title card, end card, offline-check card, captions (the sites' font and colours) |
| `local-api.mjs` | Offline stand-in for the three sites, for dry runs |
| `screenshots.mjs` | Deck screenshots, run once per width; dry by default, `--live` for the public sites |
| `narration-script.md` | The 14 spoken lines (read by `fit-voice.mjs`) |
| `script.md`, `run-sheet.md`, `critique.md` | Written for the old screens; not yet redone |
| `edit.mjs`, `title-cards/` | Superseded by `fit-voice.mjs` and `cards.mjs`; they do not work with the new recording |

## Make the video (after the deploy)

1. `node demo/record.mjs` (dry run: every selector, nothing reaches the live API).
2. `node demo/record.mjs --live`, then `npm run demo:daily`.
3. `node demo/fit-voice.mjs`. Output: `demo/out/final/handover-desk-final.mp4`, `captions.srt`, `fit-plan.json`. Exits 2 and writes nothing if the voice does not split into 14 lines or the total is 2:00 or more.

The approved cut's audio is kept in `demo/out/final-v1/` (not committed) and copied unchanged. A test render from a dry run: `HD_RAW=tools/.tmp/video/raw node demo/fit-voice.mjs --tag DRYRUN- --out tools/.tmp/video/render`.

Screenshots: `node demo/screenshots.mjs 1920 --live`, then `390 --live`.

## Limits (say these when you show the cut)

- Keyless path only; every recorded AI reply is labelled on screen.
- The provider's native publish confirm is not on camera (Playwright cannot record native dialogs; a window grab came out black).
- The companies and the three records are made up; the recovery steps come from the plan GitLab publishes (MIT licence).
- The receipt verifies with `tools/verify-receipt.mjs`: an evidence check, not an audit.
