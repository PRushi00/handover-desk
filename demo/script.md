# Handover Desk: demo script (narration, timed)

Target: under 2:00 (C11). Aim: 1:50. Current cut: 104.5 s (ffprobe). The narration is read aloud by the user, in their own voice (C12). No AI voice, no TTS, no third-party music. The cut is silent: the user's narration goes on the audio track when it is recorded.

All data on screen is synthetic demo data. Ridgeline IT Services, Keystone Managed Ops and Northgate Savings Bank are fictional (C23).

**Recording status (read first).** This cut is the KEYLESS path, recorded on 14 Dec 2026. Every AI step says "recorded" on screen. The live BYOK footage is not recorded yet (the user's real-key run, around 23 Dec).

**SWAP POINT.** Segment 5 (step 3, "Recorded explanation: no AI key used.", 28.8 s to 32.9 s in the cut) is the one place to replace with live-key footage. Keep the live clip's label on screen ("live model call, key supplied by the user" or similar, true at that time). If the live clip is longer than 4.1 s, re-time the cut from segment 6 onward with `node demo/edit.mjs` and re-read the narration lines from "Step four" onward.

## Timed script

Time = position in the cut. The "Screen" column is what is on screen; the "Say" column is what the user reads. Captions (demo/out/final/captions.srt, removable) follow the screen, not the narration.

| Time | Screen | Say (user, aloud) | Words |
|---|---|---|---|
| 0:00 to 0:06 | Title card: "A service changed hands. Was the runbook ever tested?" | "A service changed hands. Was the runbook ever tested?" | 9 |
| 0:06 to 0:09.5 | Client desk, the case and the seven steps | "Three independent sites, a real drill, signed receipts." | 8 |
| 0:09.5 to 0:18.9 | Step 1: consent card, then six evidence items | "After your consent, the desk reads the outgoing provider's evidence. The bank's private terms never leave this browser." | 20 |
| 0:18.9 to 0:28.8 | Step 2: consent card, then the drill fails (step 4, row count: record 103 missing) | "The incoming provider runs its own drill on version one. It fails: a record is missing. A controlled test, not a production recovery." | 22 |
| 0:28.8 to 0:32.9 | Step 3: recorded explanation, cross-checked. **SWAP POINT** | "Step three: a recorded explanation. No AI key used." | 9 |
| 0:32.9 to 0:39.8 | Step 4: ranked search, the hotfix passage first | "Step four: the desk searches the outgoing evidence and ranks the right passage first." | 14 |
| 0:39.8 to 0:48.8 | Provider write window (popup) asks; the visitor confirms | "The provider's own window asks the visitor to confirm before anything is sent." | 14 |
| 0:48.8 to 0:56.8 | Provider operator page: publish version 2 | "The provider publishes version two on its own site, after its operator confirms." | 14 |
| 0:56.8 to 1:06.5 | Steps 5 and 6: version 2 read, the same drill passes | "The desk reads version two. The same drill now passes, and the result is tied to that exact version." | 19 |
| 1:06.5 to 1:18.4 | Step 7: REC-03 refused, exception dialog | "One item is still refused: the incident register. Approval waits until the bank records a named exception, not a silent pass." | 22 |
| 1:18.4 to 1:30.8 | Step 8: approval dialog (irreversible), then the receipt | "Approval is irreversible, so it has its own confirm. The receipt names the exact versions, hashes and signatures." | 18 |
| 1:30.8 to 1:38.8 | Real output of tools/verify-receipt.mjs (text card) | "Anyone can check that receipt offline, with one command. No network. Fifteen checks pass." | 15 |
| 1:38.8 to 1:44.8 | End card: name, tagline, live URL, limits line | "Handover Desk. Try the live demo. An evidence check, not an audit. All data is synthetic." | 16 |

Total narration: about 190 words, about 1:35 at a calm reading pace, so the cut's 1:44.8 leaves room for pauses at each card. Stop at 1:50.

## Claims in the script, and where each one is verified

| Claim | Source (Pitch notes, DESIGN.md or gate log) |
|---|---|
| Three independent sites | Approved direction; sites/client-desk, outgoing-provider, incoming-provider on Vercel |
| A real drill | Gate 2 step 2 and 7: the drill runs on the incoming provider's function, in memory, with node:sqlite. Labelled "controlled recovery drill on a disposable test database, not a production recovery" |
| Signed receipts | Gate 3 R1: the offline verify reports VALID with 15 checks (the text card in the cut) |
| The bank's private terms never leave the browser | Gate 1 check 6: private context absent from 65 outbound requests; Gate 2 S3: 200 requests, 0 leaks. Stated in the approved direction as "client data never leaves the client" |
| Step 3 is recorded, no AI key | Gate 3 part A: 0 model requests, 0 router URLs in keyless mode |
| Search ranks the hotfix first | Gate 2 step 5: the INC-2026-041 WAL-replay hotfix ranks first |
| Operator publishes after its own confirm | sites/outgoing-provider/script.js publishRequest: a window on the page before publishing |
| REC-03 refused, named exception | Keyless UI pass: the exception is stored with status Refused |
| Fifteen checks | `node tools/verify-receipt.mjs` run on the downloaded receipt: VALID, 15 checks (demo/out/raw/verify-output.txt) |

Not in the script on purpose: any statistic, any compliance claim, the DORA article (it is a regulatory hook for the write-up, after EUR-Lex verification by pitch-submission-agent), any claim about a real provider, and any claim about live model behaviour.

## Known gaps in the cut (say nothing that hides them)

1. **The provider's native confirm() for publishing is not on camera.** Playwright cannot record a native dialog. A desktop grab of the window was tried and came out black; it was discarded. The publish beat (0:48.8 to 0:56.8) shows the operator page only. The caption does not claim the dialog is shown. Fix later: a headed recording on a machine where the window grab works, or a sign-off from the user that the gap stays.
2. **Dense page at 1080p.** The desk is a long page. Text is small at phone size; the captions carry the story (C-rule, phone-readable captions). A tighter zoomed cut is a possible next round.
3. **Popup is letterboxed.** The provider's write window is a smaller window; it sits on a dark-grey band. Acceptable, not a fault.
4. **No music.** None is needed; no code-made track was added.
