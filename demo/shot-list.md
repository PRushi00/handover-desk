# Shot list: second narration (25 December)

Voice 112.0 s, video 111.2 s (the quiet at the end is cut; limit 1:55). Footage is recorded at 1536x749 and shown at 1920x936 above a yellow caption band. Exact cut times are in `fit-plan.json` next to each render.

## How to rebuild
1. Only if the voice must change: `python demo/voice-edit.py` edits `demo/narration/Recording (3).m4a` into `voice-2.wav` (both git-ignored) and writes the phrase times. Cuts and pauses are one table at its top.
2. `node demo/record.mjs` (dry run) or `node demo/record.mjs --live` (after the deploy; resets the public demo, then run `npm run demo:daily`).
3. `node demo/fit-voice.mjs` (rough) or `HD_RAW=demo/out/raw2 node demo/fit-voice.mjs --out demo/out/final2`.

`demo/edit.mjs` is the old first-cut editor and is not used.

## Voice cuts (times in the original recording)
| Cut | What |
|---|---|
| 0.00 to 11.50 | false start and the spoken heading "The problem" |
| 58.46 to 60.92 | first try at "and we find the missing" |
| 66.29 to 70.70 | "so you can try it with an AI key" (should have been "without") |
| between lines | silence reset to 0.35 to 3.6 s |

## Shots
| Words | Picture |
|---|---|
| When a company changes its IT provider | title card, 103 out of its place |
| the old one leaves a backup plan | old provider site, "We're leaving. Here's our plan." |
| But does it work? | title card again |
| If a step is missing... | home: the company that looks after the data, leaving with 103 |
| Handover Desk finds the problem... | home headline and the three accounts |
| It's three websites... Each has its own AI agent | desk, old provider site, new provider site |
| and they only contact each other after you say yes | How it works; Allow is pressed on "yes" |
| Here's how to use it. Press start... | home, Start pressed, documents asked, Allow, all signed |
| Run the test... One of the three customer accounts is missing | Run the test pressed, Allow, 103 missing |
| Find out why... missing step in the old provider's files | button pressed, Allow, reply, found line |
| The reply is recorded. | the reply, with the note "Recorded reply. No AI key needed." |
| Ask for the fix. The old provider publishes version two. | ask, the provider's window, Send, Publish version two, Publish it |
| Test again. All three accounts come back. | Test again, Allow, 101, 102, 103 |
| Now fixed rules... write down why you accept it | check, five pass and one refused, the reason typed |
| Only you can sign... anyone can check it | approve, sign, receipt, what was accepted, 15 of 15 checks |
| What is real?... made up | "What is real here", with the GitLab MIT credit on screen |
| Handover Desk. Test the plan before you sign. | end card: 101, 102, 103 all back |
