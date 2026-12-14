# Live demo run sheet (Handover Desk, keyless path)

Limit: under 2:00 (C11). Budget: 120 s, with at least 10% spare, so the run must end by 108 s. Narration is the user's own voice.

## Pre-demo checklist (do all of these before the presenter starts)

1. Run `npm run demo:reset`. It must print the four PASS lines: requests empty, R-07 v1 served, R-07 v1 without a reference, R-07 v2 refused without a reference. If it prints FAIL, do not present.
2. **Keep-warm check.** On the presenter's network, run `curl -sS -o /dev/null -w "%{time_total}\n" https://handover-outgoing-provider.vercel.app/.well-known/handover-keys.json` and the same for `https://handover-incoming-provider.vercel.app/.well-known/handover-keys.json`. Each should answer in under 1 s. Repeat after 60 s idle: the answer may take 5 s or more (measured on the dev machine, 11 Dec). That is the stall that shows "Action bridge unavailable". The product keep-warm runs after each consent click. It is proven only on the dev machine, not on every network.
3. Open `https://handover-client-desk.vercel.app/` in a fresh browser window with popup blocking ON. Keyless mode must be on (the banner says "recorded"). Do not paste any key.
4. Have the recorded backup video open in a second window: `demo/out/final/handover-desk-screen-cut.mp4`.
5. Close other tabs that could take focus. Turn off notifications.
6. Ask `lead-agent` for a dev-loop run and a demo reset immediately before a live demo (ROSTER F4).

## Click path with timings

Budget column = seconds of the 120 s limit for that step. The cut's timing (demo/out/final/edit-plan.json) is in brackets for comparison.

| # | Click | Say (short form) | Budget | Cut |
|---|---|---|---|---|
| 0 | Show the case (no click) | "A service changed hands. Was the runbook ever tested?" | 8 | [0 to 9.5] |
| 1 | "Read the outgoing provider's evidence" → **Always allow** on the consent card (not "Allow": a plain Allow gives a second card) | "Three independent sites. After consent, the desk reads the provider's evidence." | 10 | [9.5 to 18.9] |
| 2 | "Run the drill on R-07 version 1" → **Always allow** | "The incoming provider's own drill fails: record 103 is missing." | 10 | [18.9 to 28.8] |
| 3 | "Explain the failure (keyless, recorded)" | "Recorded explanation, no AI key used." | 5 | [28.8 to 32.9] |
| 4 | "Route the need to the outgoing provider", then "Send the correction request (keyless)", then the provider's window: confirm | "The provider's own window asks before anything is sent." | 18 | [32.9 to 48.8] |
| 5 | Provider's operator: "Publish runbook version 2" (its own confirm) | "The provider publishes version two." | 9 | [48.8 to 56.8] |
| 6 | "Read the published version 2", "Run the drill on R-07 version 2" | "The same drill passes on version two." | 10 | [56.8 to 66.5] |
| 7 | "Check the readings", the REC-03 exception (named reason, Confirm) | "One item is refused, so the bank records a named exception." | 12 | [66.5 to 78.4] |
| 8 | "Approve the versioned handover" → Confirm | "Approval is irreversible, so it has its own confirm." | 10 | [78.4 to 90.8] |
| 9 | "Verify this receipt"; show the offline command output | "Anyone can check the receipt offline. Fifteen checks pass." | 9 | [90.8 to 98.8] |
| 10 | Close on the end card (or the live URL) | "An evidence check, not an audit. All data is synthetic." | 6 | [98.8 to 104.8] |

Total budget: 107 s, which is inside the 108 s target. The cut itself runs 104.5 s (ffprobe container; segment plan totals 104.8 s). If a live step runs long, cut in this order (never by talking faster):
- drop the step 9 offline check (about 8 s) and say the receipt is verifiable;
- shorten the step 7 dialog (no typing: pre-fill the reason, then confirm);
- skip the popup text read-out (keep the click).

## Rehearsal log (timed)

| Date | Run | Time to the last step | Against the 120 s limit | Result |
|---|---|---|---|---|
| 14 Dec 2026 | Scripted keyless run (`node demo/record.mjs`), beats from the first screen to the offline check, no narration | 107.7 s | 10.2% spare (passes, but only just: cut steps before the live run) | PASS, 0 page errors |
| 14 Dec 2026 | Edited cut (`demo/out/final/handover-desk-screen-cut.mp4`) | 104.5 s | 12.9% spare | Passes the 10% rule |
| Not yet | Live talk with the user's narration, timed with a stopwatch | — | — | Needs the user; do this before 23 Dec |

## Fallbacks

- **Network stall** ("Action bridge unavailable", or a pause longer than about 40 s): say "the connection stalled; here is the recorded run", and switch to the recorded cut from the same step.
- **A step fails on stage**: do not retry more than once. Switch to the recorded cut at that point and continue the narration on the cut.
- **Provider site down**: play the recorded cut from the start.
- **Live key step (later, around 23 Dec)**: the BYOK step is not recorded yet. Present the keyless step 3 and say so. Never present a recorded result as a live model call. Recorded outputs keep their "recorded" label on screen.
- **Native confirm()**: the provider's publish confirm is a browser dialog. It can be accepted by the presenter with Enter; it is not on the recorded cut.

## Do and do not

- Click "Always allow" on the consent card, never "Allow" (a plain Allow shows a second card, which costs time).
- Keep every idle gap under 40 s.
- Say "recorded" before any AI output.
- Do not show the terminal, the operator's native confirm, or any other window that is not the demo.
- Do not present a known bug: BUG list is clean (bug-log.md, 29 VERIFIED, 2 CLOSED as test artifacts).
