# Handover Desk: handoff

Written 19 Dec 2026 for continuing in a Claude Code cloud session. The laptop's notes (`~/.claude/agents/hackathon-team/`, `.10x/`) are not in this repo; everything needed is summarised here.

## 1. What the project is

**Handover Desk** is an entry for the **Open Agentic Web Challenge** (Devpost: https://cognizant-agenticweb.devpost.com/). It checks an IT service-provider transition across three independent websites, each with its own agent network (Neuro SAN, run in the browser by the official agentify runtime):

- **Client desk** (Northgate Savings Bank, fictional): the bank's desk. Seven steps: read the outgoing provider's signed evidence, have the incoming provider run a real recovery drill, route the gap back, re-drill the corrected version, accept a named exception, approve, and get a signed receipt that verifies offline (15 checks).
- **Outgoing provider** (Ridgeline IT Services, fictional): publishes signed runbook evidence; its operator publishes corrections in its own window.
- **Incoming provider** (Keystone Managed Ops, fictional): runs a signed drill on a disposable in-memory database (node:sqlite).

All data is synthetic and labelled. Every cross-origin contact asks for consent first. The bank's private terms never leave the browser. AI runs on the visitor's own key (BYOK), sent from the browser straight to the AI provider; a keyless mode replays labelled recorded AI turns while the checks run live.

## 2. Live sites and hosting

| Site | URL | Vercel project |
|---|---|---|
| Client desk (submit this URL) | https://handover-client-desk.vercel.app/ | `handover-client-desk` |
| Outgoing provider | https://handover-outgoing-provider.vercel.app/ | `handover-outgoing-provider` |
| Incoming provider | https://handover-incoming-provider.vercel.app/ | `handover-incoming-provider` |

- Vercel team scope: **`sussy3`** (Hobby). Deployed with the Vercel CLI (projects are **not** Git-connected; pushing does not deploy).
- Current production (21 Dec): client `handover-client-desk-92ej4419d` (commit 6a1ddb6, gate1 test pages excluded; previous a19xumi0h); outgoing `handover-outgoing-provider-hqehhcde8` (21 Dec, R-07 steps adapted from GitLab's real MIT runbook + daily reset cron; previous 6oakkvs9a) and incoming `handover-incoming-provider-m24bkacka` (commit da03689). `master` (f14c9c7) = production code + demo tooling.
- Storage: a private **Vercel Blob** store holds the outgoing provider's correction requests (demo state). The incoming provider is stateless. The client desk keeps each visitor's case in `localStorage`.
- Secrets live only in Vercel env vars: `CLIENT_SIGNING_KEY` (client desk, signs approvals in `api/sign-approval.js`), the Blob store credentials (outgoing), provider signing keys. Never print or commit them.
- Repo: https://github.com/PRushi00/handover-desk, **PUBLIC** since 21 Dec (MIT).

## 3. What's done (verified 18 Dec on production)

- Build, verify and a front-end redesign are all live. The redesign (by the sitecraft team) uses Sanzo Wada palettes per site (client #151, Ridgeline #296, Keystone #126), serif or brand-face status "stamps", no hyphenated ids, ISO dates, underscores or code words in visible text, a first screen showing the real case and its six-item register, and Day/Month/Year date selects. See `DESIGN.md` (top sections).
- Tests on production: keyless UI suite 39/39, gate1 48/48, gate2 11/11 (approval bound to the exact v2 hash), gate3 7/7, day1 7/7; `npm run check` 61 unit tests.
- **Official Stage 1 checker** (`conformance/check_site.mjs` from the organisers' repo, updated 16-18 Dec): **PASS on all three sites**, no FAIL/WARN.
- Lighthouse: **100 in every category**, all three sites, mobile and desktop; CLS 0.
- Real-AI path verified end to end on a free OpenRouter key (`z-ai/glm-5.3:free`).
- Demo: new-design footage recorded, screenshots retaken (1920 and 390), and a voice-first editor built (`demo/fit-voice.mjs`). Pitch materials drafted: `submission/submission.md`, `submission/deck/index.html`, `submission/architecture.svg`, deck artifact (private) https://claude.ai/artifact/VacvrxJrJM7rdx7mhAimLt.

## 4. What's left before the deadline

**Deadlines:** official **Mon 11 Jan 2027, 21:30 IST (16:00 UTC)**. Internal target **Sat 9 Jan 2027, 14:30 IST**.

1. **Narration (owner).** Read `demo/narration-script.md` (14 lines, 182 words, about 1:40 with 2-second pauses) and save it as `demo/narration/voice.m4a` (or .mp3/.wav). The voice file is gitignored on purpose; see Gotchas for getting it into a cloud session.
2. **Final video.** Once `voice.*` exists: re-record raw footage if `demo/out/raw/` is missing (`node demo/record.mjs`, headless, on production), then `node demo/fit-voice.mjs` renders `demo/out/final/handover-desk-final.mp4` (< 2:00, captions, voice at -14 LUFS). Review it, then run 3 critique rounds before upload. Rules: under 2:00, the owner's own voice, no third-party music, label any sped-up screen "sped up".
3. **YouTube upload: DONE.** Public at https://youtu.be/uYBiDMuaCl8 (published 19 Dec; link already in submission/submission.md).
4. **Refresh deck and README images** with the new screenshots (`demo/screenshots/`, regenerate with `node demo/screenshots.mjs`).
5. **Devpost: SUBMITTED 21 Dec 2026** (project 1357800, https://devpost.com/software/1602288). Editable until 11 Jan 2027 21:30 IST. Owner answers:
   - Legal adult age (office hour FAQ 17 Dec: entrants must be of legal adult age in their country, otherwise a parent/guardian enters).
   - "Employee of Cognizant/Mozilla/AWS" checkbox: the form has no "No" option (CLR-007). Answer truthfully.
   - Licence: MIT proposed (not required for judging).
   - Licence: MIT added 21 Dec (runtime stays Apache 2.0, THIRD_PARTY_NOTICES.md). Age 18+ and not an employee: owner confirmed 21 Dec.
   - Use keywords in the form (judges search entries); highlight the security approach (consent cards, private terms in the browser, key straight to the provider, signed receipts).
6. **Freeze: DONE 21 Dec.** `gate1-fixtures` is in `.vercelignore` (prod returns 404); run gate1 against a local client for the failure cases. Before judging week, still run (gate1 then serves them locally), run the Stage 1 checker and the suites once more, `npm run demo:reset`.
7. **Judging 11-18 Jan; keep live until at least 25 Jan 2027.** Daily reset is AUTOMATIC: Vercel Cron calls `/api/demo-reset` on the outgoing provider at 03:30 UTC (09:00 IST), guarded by the `CRON_SECRET` env var (production, sensitive). Manual fallback: `npm run demo:daily`. Check runs in the Vercel dashboard (project handover-outgoing-provider, Settings, Cron Jobs; or its logs). (office hour item 9: "one week after judging ends", possibly longer for winners). Judges' checker runs write to the demo store: run `npm run demo:reset` daily while judging runs.

## 5. Key decisions and why

- **Idea: Handover Desk** (IT service transitions), chosen 10 Dec after checking the gap is real (no product does cross-provider handover evidence checks). The client is a bank because of the DORA regulatory hook (exit plans tested).
- **Three independent origins** with partner networks and consent cards: shows the agentic web's core (agents calling agents across sites) safely.
- **BYOK, keyless mode as a labelled fallback**: judges bring their own keys (office hour); no publisher-funded model, no paid usage. Keyless outputs are labelled "recorded" and make zero model calls.
- **Code decides every status**: models read and explain; checks, drills, signatures and approval are code (no model can approve anything).
- **Vendored runtime stays byte-identical** to the official upstream runtime so Stage 1 and future runtime fixes apply cleanly. All UI theming of the runtime is done from our own CSS (`#agent-app` overrides, some `!important` to beat its inline theme).
- **Redesign (18 Dec)**: the owner found the old UI "too AI-generated". Display-only formatting: stored ids, dates and the signed receipt are unchanged; tests accept references with or without the hyphen.
- **Verify-receipt scene in the video keeps the real CLI output** (it shows hyphenated ids): authentic proof beats cosmetic consistency.
- **Free AI only**: OpenRouter free (`z-ai/glm-5.3:free`) works but is slow; Groq `openai/gpt-oss-120b` returned empty replies (unusable); Gemini avoided (billing risk).

## 6. How to run it locally

Prerequisites: Node 22+, Git; Playwright Chromium for tests (`npx playwright install chromium`); ffmpeg for the video; Chrome or Chromium for the Stage 1 checker and Lighthouse.

```shell
git clone https://github.com/PRushi00/handover-desk.git
git clone https://github.com/cognizant-ai-labs/agentic-web.git _vendor/agentic-web   # must sit BESIDE the repo: ../_vendor/agentic-web
cd handover-desk && npm install
npm run check                                     # 61 unit tests + site and demo checks
node tools/dev-router.mjs sites/client-desk --port 8080   # client WITH its api/ function
npm run serve:outgoing                            # localhost:8081
npm run serve:incoming                            # localhost:8082
```

Open the client at **http://127.0.0.1:8080/** (not `localhost`: the providers only accept the production client origin or `http://127.0.0.1:8080`). Approval fails locally because `CLIENT_SIGNING_KEY` exists only in Vercel; test approval on production.

## 7. Tests

- Unit: `npm run check`.
- End to end, against production (they write to the shared Blob store; reset after): `node tools/e2e/keyless-ui-pass.mjs` (needs `npm run mock-router` running on port 9999), `gate1-c43.mjs`, `gate2-flow.mjs`, `gate3-receipt.mjs`, `day1-proof.mjs`. Run them one at a time.
- Stage 1: `node ../_vendor/agentic-web/conformance/check_site.mjs https://handover-client-desk.vercel.app/` (add `--chrome <path>` if needed). Then `npm run demo:reset`.
- Reset the demo: `npm run demo:reset` (see Gotchas for the token).

## 8. How to deploy and roll back

Deploying is a production change: do it only with the owner's go-ahead for that change.

```shell
# once per site folder, after the owner has logged in to the Vercel CLI (never type their credentials)
cd sites/client-desk && vercel link --project handover-client-desk --scope sussy3 --yes
# deploy from a clean LF checkout (Windows: git -c core.autocrlf=false worktree add ...), client first
cd sites/client-desk && vercel deploy --prod --yes --scope sussy3
cd sites/outgoing-provider && vercel deploy --prod --yes --scope sussy3
cd sites/incoming-provider && vercel deploy --prod --yes --scope sussy3
# roll back one site
vercel promote https://<previous-deployment>.vercel.app --scope sussy3
```

After a deploy: confirm the three URLs return 200, run the Stage 1 checker, Lighthouse, the e2e suites, then `npm run demo:reset`.

## 9. Gotchas

- **`../_vendor/agentic-web` is outside the repo.** `serve:client`, `tools/dev-router.mjs`, `tools/e2e/gate1-c43.mjs` and the Stage 1 checker expect it beside the repo folder.
- **Blob token is short-lived.** `npm run demo:reset` fails with "No blob credentials found" when it expires. Fix: `cd sites/outgoing-provider && vercel env pull .env.local --yes --scope sussy3` (needs CLI login; never print the file). A stale token can also make provider reads fail mid-test (that was the likely trigger of the rare BUG-R20 readiness stall).
- **The voice file and all video media are gitignored** (`demo/narration/voice.*`, `demo/out/`, `demo/screenshots/`). In a cloud session, upload the voice file into `demo/narration/` directly. Do not commit it: once the repo goes public, history would expose it.
- **Native dialogs**: the Claude browser pane can't answer `confirm()` (publish, start over); use Playwright for those flows.
- **Runtime limits**: one message has a 90-second deadline in the vendored runtime; slow free models can run out before a cross-site handoff (it happens on the next message). Don't edit `sites/*/runtime/`.
- **Test text**: visible references show without the hyphen ("REQ8A6FD8"); scripts match `REQ-?…`. Keep any new test matching both.
- **Layout-shift reservations**: provider pages reserve space for late content (`#runbook`, `#runs`, `#keys` min-heights measured on production). Re-measure if their content changes.
- **Repo rules**: never commit secrets (key-scan before commits); no attribution lines in commits or PRs; demo data stays labelled synthetic; the bank's private context (cutover date, acceptance rules, exit terms, access log) never goes into prompts, URLs or peer requests.
- **Known open items**: BUG-R20 (rare step 7 readiness stall, pre-existing in `lib/desk.js` save path, deferred); BUG-R1 (two unlinked toolkit template files, won't fix).

## 10. Stops that always need the owner

Destructive changes to real data; anything that costs money; making anything public (repo, video); sign-ins and credentials; messages to organisers (draft only, the owner sends); the final Submit (the owner presses it).
