# Handover Desk: handoff

Updated 25 Dec 2026. `README.md` says what the project is, how to run it and the last test results. `DESIGN.md` records the look.

## State

- Entry for the Open Agentic Web Challenge (https://cognizant-agenticweb.devpost.com/). Submitted on Devpost, project 1357800 (https://devpost.com/software/1602288). Editable until **11 Jan 2027, 21:30 IST**.
- New front end ("safety sign": yellow desk, blue old provider, green new provider, three customer accounts with 103 missing; separate views, six steps) is live at commit 48b7bed. `master` on GitHub is at that commit. Later document commits are only on the local branch `restart-ui`.
- Public repo: https://github.com/PRushi00/handover-desk (MIT).

## Left to do

1. Record and render the new video (`demo/README.md`), upload it (`submission/youtube.md`).
2. Point the home page's "Watch the video" link (`sites/client-desk/index.html`) at the new video and deploy the desk. It still points at the old one.
3. Retake screenshots and update Devpost (`submission/devpost-steps.md`).
4. `submission/deck/` was made for the old design and has not been updated.

## Hosting

| Site | Vercel project | Deployment (25 Dec) | Previous |
|---|---|---|---|
| Desk | `handover-client-desk` | 3j9vvo4gj | frzdhe4pp |
| Old provider | `handover-outgoing-provider` | yf9aqqds1 | dbb83ry1a |
| New provider | `handover-incoming-provider` | b2zdrpi8r | m7guduh71 |

- Team scope `sussy3` (Hobby). CLI deploys; projects are not Git-connected, so pushing does not deploy.
- Secrets are only in Vercel env vars (signing keys, Blob credentials, `CRON_SECRET`). Never print or commit them.
- The old provider keeps correction requests in one private Vercel Blob object. The desk keeps each visitor's case in `localStorage`.

Deploy (only with the owner's yes), from a clean LF worktree, in the order incoming, outgoing, client:

```shell
cd sites/<site> && vercel link --project handover-<site> --scope sussy3 --yes
vercel deploy --prod --yes --scope sussy3
# roll back
vercel promote https://<previous-deployment>.vercel.app --scope sussy3
```

After a deploy: the three URLs answer, `.env.local` and `.vercel` give 404, run the suites and the Stage 1 checker, then `npm run demo:daily`.

## Judging time

- Judging 11 to 18 Jan. Keep the sites live until at least 25 Jan 2027.
- A Vercel Cron calls `/api/demo-reset` on the old provider at 03:30 UTC (09:00 IST) daily. By hand: `npm run demo:daily`.

## Tests

- `npm run check`.
- End to end (`tools/e2e/`): `keyless-ui-pass`, `open-steps`, `gate1-c43`, `gate2-flow`, `gate3-receipt`, `day1-proof`, `provider-cls`. `keyless-ui-pass` needs `npm run mock-router`. `HD_LOCAL=1` serves the pages from `sites/` (see `local.mjs`). Against the live sites some write to the shared store: run one at a time, then reset.
- `gate1-fixtures` and `gate2-fixtures` are not deployed; run the failure cases with local pages.
- Stage 1: `node ../_vendor/agentic-web/conformance/check_site.mjs <url>`, then reset the demo.

## Decisions that still hold

- Three origins, partner networks, consent cards. The providers never call each other.
- Code decides every status. No model can sign or approve.
- Visitors bring their own AI key; with none, recorded and labelled replies.
- The vendored runtime stays identical to upstream. Do not edit `sites/*/runtime/`.

## Gotchas

- `../_vendor/agentic-web` sits beside the repo; `tools/dev-router.mjs`, gate 1 and the Stage 1 checker expect it.
- The Blob token is short-lived. If `demo:reset` says no credentials, use `npm run demo:daily` (needs CLI login).
- Voice files and video output are gitignored. Never commit them.
- Runtime messages have a 90 second limit; slow free models can run out before a handoff to another site.
- Visible references have no hyphen (`REQ8A6FD8`); tests match `REQ-?`.
- Provider pages reserve height for late content. Re-measure if their content changes.
- Never commit secrets. No attribution lines in commits. The customer's private terms never go into prompts, URLs or partner calls.

## Always the owner's decision

Money, making anything public, sign-ins, messages to people, destructive changes to real data, the final Submit.
