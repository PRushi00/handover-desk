# Shot list: same voice, new pictures

Total 104.83 s (limit 120). Times are positions in the video, from the voice's own pauses. Each scene starts 0.2 s before its line and stays through the pause after it. Footage is 1440x810, shown at 1664x936 above a yellow caption band. Built by `record.mjs` (clips and the moment that must land on the words) and `fit-voice.mjs` (cut, cards, captions, the approved audio copied unchanged).

"Camera" is what moves: a still card, a page scroll, a change of website, or a cut into the provider's own window. There are no added zooms.

| # | Scene (s) | Spoken (s) | Screen, action, camera | Claim against the screen |
|---|---|---|---|---|
| 1 | 0.00 to 8.10 | 1.38 to 4.07 "A service is moving to a new provider." 4.15 to 5.89 "Was its recovery plan ever tested?" | Title card, still: "They said the backup plan works. Test it.", 101 and 102, 103 already out of its place. | Holds. Card says the companies and records are made up. |
| 2 | 8.10 to 15.67 | 8.30 to 13.63 "Handover Desk checks it across three websites: the bank and both providers." | Desk home (yellow), at about 11.8 s the strip's "Leaving provider" (103 falls out, drops in on blue), then "New provider" (green) at about 13.5 s. | Three websites: shown. "The bank": the strip calls the desk "The customer". The bank is named on the check page ("The example customer is a made-up bank") and on the receipt. |
| 3 | 15.67 to 26.60 | 15.87 to 22.54 "The desk asks before contacting anyone, then reads the leaving provider's signed evidence." 22.62 to 24.45 "Private terms stay in this browser." | Step 1. "Ask for the documents", the permission card is up from about 17 s, "Allow", "Six documents, all signed." at 20.7 s, on screen through the second sentence. | Holds. "Private terms" is written on the opening screen and the card says "No client data is sent"; during the second sentence itself the screen shows the signed documents. |
| 4 | 26.60 to 34.56 | 26.80 to 30.64 "The new provider runs its own drill on the plan." 30.72 to 32.27 "It fails: a record is missing." | Step 2. "Test the plan", permission card, "Allow", then 101, 102 and 103 missing at 30.7 s. | Holds: "It failed. One record is missing." |
| 5 | 34.56 to 42.84 | 34.76 to 37.20 "Its assistant explains why." 37.28 to 40.58 "Here it's a recorded reply, so no AI key is needed." | Step 3. "Find the missing step"; the reply, labelled "Recorded reply from the new provider's assistant (no key, no model call)", with "In plain words". The card asking to search the leaving provider waits at the side. | Holds. |
| 6 | 42.84 to 49.70 | 43.04 to 47.60 "The desk searches the old provider's evidence and finds the right passage." | "Allow"; "Found the missing step." and the highlighted passage at 44.1 s, no scroll. | Holds. The screen mostly says "leaving provider", the voice says "old provider". |
| 7 | 49.70 to 57.14 | 49.90 to 54.95 "The provider's own window asks for a confirmation before anything is sent." | Ridgeline's own window (cut in): destination and effect, scroll to the form, a demo name is typed. "Send" is not yet pressed. | Holds. |
| 8 | 57.14 to 63.21 | 57.34 to 61.04 "The provider publishes version two on its own site." | Ridgeline's site, "Publish version two" at 59.5 s, 103 drops into the gap, the plan shows the new step. The browser's own confirm is not on camera. | Holds. |
| 9 | 63.21 to 69.99 | 63.41 to 67.70 "The same drill now passes, signed and tied to the exact version." | Step 5. "Allow", "All three came back." at 64.9 s; 103 is back beside 101 and 102. | Holds: "signed and tied to version two". |
| 10 | 69.99 to 76.61 | 70.19 to 74.66 "One item is still refused, so the bank must record a named exception." | Step 6. "Five pass. One is refused.", "Record a named exception" at 72.3 s, a reason is typed, "Ready to sign." | Holds. The screen says "Our check refused" it (no named owner). |
| 11 | 76.61 to 85.13 | 76.81 to 80.98 "Approval can't be undone, so it asks once more." 81.06 to 82.87 "The receipt names every version." | "Approve the handover?" dialog with versions and hashes, confirm, the receipt at 81.0 s, scroll to "Accepted versions". | Holds. |
| 12 | 85.13 to 91.47 | 85.33 to 87.93 "Anyone can verify the receipt offline." 88.01 to 89.29 "Fifteen checks pass." | Card with the real output of `tools/verify-receipt.mjs` from the live run; the headline takes its count from that output. | Offline holds for the command line check, not for the page's own button. Needs the live recording. |
| 13 | 91.47 to 98.79 | 91.67 to 96.52 "Every contact asks first, and your AI key goes straight to your AI provider." | How it works, "You say yes first": "Allow it" lifts the barrier; scroll to "Your AI key never touches our servers" at 94.0 s. | Holds with the page's own wording: the visitor can choose "Always allow", and after that this page reloads the provider's public key file every 20 s. |
| 14 | 98.79 to 104.83 | 98.99 to 102.82 "Handover Desk. Try the live demo. All data here is made up." | End card: name, one line, live address, GitLab credit and licence, limits. | "All data here is made up" is too broad: the recovery steps come from the plan GitLab publishes. The card says the companies and the three records are made up. |

## Where the old plan no longer fits

- Old scene 2 (one desk screen) is now a visit to all three websites.
- Steps are now six, not eight. Explaining and searching are one button with a permission card between them, so lines 5 and 6 are one click and one "Allow".
- "Allow" is pressed each time (the old cut pressed "Always allow"), so every contact is seen asking.
- Lines 9 and 10 are steps 5 and 6 (were 6 and 7).
- The receipt is its own view, reached by approving.
- The HyperFrames intro and end card and `edit.mjs` are gone; the cards are drawn by `cards.mjs`.
