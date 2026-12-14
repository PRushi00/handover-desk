# Critique rounds: demo cut and script (14 Dec 2026)

Each round checks the cut (demo/out/final/handover-desk-screen-cut.mp4), its captions (captions.srt) and the script (script.md). Frames are read at full size or as contact sheets. Each round ranks the defects, fixes a small set, and records what changed.

## Round 1: contact sheet at 1 fps, whole cut

Checked: the whole cut (104.8 s), 105 frames.

| Rank | Defect | Fix |
|---|---|---|
| 1 | Caption for step 3 said "SWAP POINT: live key footage goes here." That is a production note, and it would show to viewers. | Caption now reads "Step 3. Recorded explanation: no AI key used." The swap point stays in script.md. Changed: demo/edit.mjs. |
| 2 | Native confirm() on the provider's publish is not on camera. Desktop grabs were tried and came out black; one grab also caught unrelated windows, so it was discarded. | Not faked. Caption for the publish beat no longer mentions the dialog. Gap recorded in script.md and the report. |
| 3 | Caption for the publish beat read "Its confirm is not on camera." That is meta, not for viewers. | Reworded to "The provider's operator publishes version 2 on its own site." Changed: demo/edit.mjs. |
| 4 | The desk is dense at 1080p. Text is small on a phone. | Not fixed this round: the captions carry the story. Logged as a known limit in script.md (a zoomed cut is a possible next round). |
| 5 | The popup write window sits on a grey band (it is a smaller window). | Accepted. Not a fault. |

Changed this round: segment lengths (popup 9 s, operator 8 s, verify card 8 s); total 111.3 s, then 104.8 s.

## Round 2: 0.5 s contact sheet, first 20 s

Checked: the hook, the title card, the first client frames and the consent card, against the narration timings.

| Rank | Defect | Fix |
|---|---|---|
| 1 | The hook text is on screen from the first frame: good, the hook lands inside 2 s. | None needed. |
| 2 | During the "three sites" line (6 to 9.5 s), the desk's top of page shows the assistant panel and not the three sites. | Accepted for this cut. Next round: start the client segment on the steps list, or add a caption that names the three origins. |
| 3 | Consent card visible from about 10 s, with the answer at about 14.5 s; the hold reads fine. | None needed. |
| 4 | The title card (Handover Desk) shows at 2.3 s, the tagline at 3.0 s; the hold on the end card is 1.2 s after the last line. | None needed. |

Changed this round: nothing in the cut. Round 2 confirmed the timing of the first 20 s against script.md.

## Round 3: claims and labels, full-size frames

Checked: each on-screen claim against the Pitch notes and the gate logs; every "recorded" label; the offline output.

| Rank | Defect | Fix |
|---|---|---|
| 1 | The script table said "the drill fails at step 103". The screen says "Drill failed at step 4 (ASSERT_ROW_COUNT): missing_record. Expected 3 account records, found 2: record 103 is missing." The table misdescribed the screen. | Script table now says "fails (step 4, row count: record 103 missing)". Changed: demo/script.md. |
| 2 | Step 3 frame: "Recorded reply from the incoming assistant (keyless, no model call)" and "Explaining the failure (keyless, recorded): done." The label is on screen where the output appears. | None needed. Matches the recorded-label rule. |
| 3 | Verify card (real stdout): 15 checks pass; the approver key line is long but labelled as the browser's demo key. | None needed. The card header says it is the real output, not a live terminal. |
| 4 | The narration line "Three independent sites, a real drill, signed receipts" is true of the build (Gate 2 steps 2 and 7, Gate 3 R1). | None needed. |

Changed this round: script.md (one line). No change to the cut.

## Stop rule

The stop rule is a full pass that finds nothing material. Round 3 found one script wording issue (now fixed) and no cut-level defects. The open items (native confirm not on camera; dense UI at 1080p) are recorded as known gaps, not as passes. Round 4 is not needed for the current gate; a zoomed cut would be a new round after the user's narration is recorded.
