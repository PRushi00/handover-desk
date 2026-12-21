# Handover Desk

**Independent agents. Verifiable evidence. Accountable handovers.**

A service changed hands. Was the runbook ever tested?

Handover Desk is a three-origin agentic website for one IT service transition. A client moves a service from an outgoing provider to an incoming provider. The client's desk reads the outgoing provider's evidence after consent. The incoming provider runs its own recovery drill on each runbook version. When the drill fails on version 1 and passes on version 2, the client can accept a versioned handover and receive a signed receipt that names the exact versions.

The restore procedure in runbook R07 is real: its steps are adapted from GitLab's public runbook "PostgreSQL Backups: WAL-G" (https://gitlab.com/gitlab-com/runbooks/-/blob/master/docs/patroni/postgresql-backups-wale-walg.md, MIT licence, Copyright GitLab, Inc.), the procedure GitLab documents for restoring its own databases: restore the base backup, then replay the transaction log (WAL). The organisations are fictional: the client (Northgate Savings Bank), the outgoing provider (Ridgeline IT Services) and the incoming provider (Keystone Managed Ops). Their own records (test dates, incident and access records) and the account rows the drill restores are made up, because a real bank's handover records are confidential.

It is an evidence check, not an audit. It is not a compliance statement.

## Live sites

| Origin | Role | URL |
|---|---|---|
| Client desk | The bank's desk: consent, checks, approval, receipt | https://handover-client-desk.vercel.app/ |
| Outgoing provider | Ridgeline's runbooks, evidence search, publish | https://handover-outgoing-provider.vercel.app/ |
| Incoming provider | Keystone's recovery drill and test runs | https://handover-incoming-provider.vercel.app/ |

Each origin publishes its public keys at `/.well-known/handover-keys.json`.

## How to test (judges)

No login. No sign-up.

1. Open the client desk and keep "Keyless mode" ticked in step 2. The AI turns are labelled "recorded" and make no model call.
2. Step 1: click "Read the outgoing provider's evidence" and choose **Always allow** on the consent card.
3. Step 2: click "Run the drill on R-07 version 1". The drill fails: record 103 is missing.
4. Continue through steps 3 to 8. The provider's own window asks before anything is sent. Step 7 refuses one item, and the bank records a named exception. Step 8 approves the handover after a confirm.
5. Download the receipt and check it offline (see below).

**Own-key run (BYOK).** In the AI panel, enter your own key for an OpenAI-compatible router. The key is stored in your browser and sent to the router you select. The default router is Otari (`https://api.otari.ai/api/v1`), a third-party service. In the automated tests, none of the 47 peer requests carried a key. Without a key, the AI features show a setup error and the keyless path still works.

Status of the own-key path: **not yet tested with a real key.** Every model call in the automated tests used a dev-only mock router. A real-key run is planned before submission.

## Verify a receipt offline

The receipt is a JSON file. Verification needs only Node (tested on Node 22.23.5) and this repository. It makes no network calls. The pinned public keys are in the client desk's code.

```bash
node tools/verify-receipt.mjs path/to/receipt.json
```

Expected output ends with `VALID: <handover id>, 15 checks passed.` and exit code 0. A changed byte fails at least one check and exits with code 1.

## Run locally

Requires Node 22 or later.

```bash
git clone https://github.com/PRushi00/handover-desk.git
cd handover-desk
npm install
npm run check        # site checks, demo checks, 60 unit tests
```

Local servers (each in its own terminal):

```bash
npm run serve:outgoing    # http://localhost:8081
npm run serve:incoming    # http://localhost:8082
node tools/dev-router.mjs sites/client-desk --port 8080 --open-as localhost
```

Limits of the local setup:

- The local outgoing and incoming servers have **no signing keys**. The drill result and the signatures are produced only on the deployed origins.
- `npm run serve:client` points to an upstream helper folder (`../_vendor/agentic-web/...`) that is not in this repository. Use the `dev-router` command above for the client desk.
- The outgoing provider's state is one Vercel Blob object. The local servers use the live store only if `sites/outgoing-provider/.env.local` holds a Blob token (not committed; see `.env.example`).
- `npm run demo:reset` clears the public demo store and needs `BLOB_READ_WRITE_TOKEN` or `VERCEL_OIDC_TOKEN`. Do not run it against a store you want to keep.

## Architecture

Three origins, one scenario. Each origin is a static site with a small set of server functions (Vercel Functions, Node).

- **Client desk** (`sites/client-desk`). The page and its agent runtime run in the visitor's browser. It calls the two providers' networks only after the visitor agrees on a consent card, and it calls no other site. It holds the bank's private context (cutover date, exit terms, access log). That context is compared in code and never goes into a request, a prompt, a URL or a peer call. Its one function (`api/sign-approval.js`) signs the bank's organisational approval event. The approver's own key is generated in the browser (WebCrypto) and signs in that browser only.
- **Outgoing provider** (`sites/outgoing-provider`). Serves the runbooks and their versions, the signed evidence manifest, and an incoming request channel. Its evidence search ranks passages from the runbook and a separate incident record. Publishing a new version is a separate step behind a confirm. Its state is one private Vercel Blob object, because a static host keeps no visitor state between requests.
- **Incoming provider** (`sites/incoming-provider`). Runs the recovery drill on a fresh in-memory SQLite database (`node:sqlite`) for each request. Only allow-listed operations run; there is no raw SQL. The drill accepts only a plan for a runbook version whose evidence manifest carries a valid signature from the outgoing provider's registered key. The drill result is signed and bound to the version hash.

Call graph: the client starts every call. The providers never call each other, so there are no cycles.

Trust labels: **Claim** (the provider says it, no proof), **Evidence** (a dated provider record, with a quote checked verbatim in code) and **Verified** (confirmed by an independent second source). A claim alone never passes. Critical items must be Verified.

The receipt holds three separate signed claims: the outgoing provider submitted these versions; the incoming provider's drill passed on the accepted R-07 version in its test environment; the bank accepted the versions. Each item carries its hash and source origin.

Keys are Ed25519 through WebCrypto. They are demo trust anchors, labelled as such. Private keys live in Vercel environment variables and are never printed or placed in browser code.

### Vendored code

`sites/*/runtime/` and `sites/client-desk/bridge/action-bridge.html` are copied from `cognizant-ai-labs/agentic-web` (commit 0fcb116) and are not edited here. They are licensed under the Apache License 2.0 (see `LICENSE.txt` in each runtime folder).

## Limits (say these with any claim)

- An evidence check, not an audit. Not a compliance statement. Not a production-safety certificate.
- The drill is a controlled recovery drill on a disposable test database, not a production recovery. It runs for R-07 only. R-03 and R-11 use labelled, stored simulated test runs.
- The receipt's signatures show who signed, not that the signer is trustworthy. Keys are demo trust anchors.
- The organisations and their own records are fictional; the R07 restore procedure is adapted from GitLab's real public runbook (MIT).
- Not tested: a real-key own-key (BYOK) run, Safari and WebKit, a real screen reader, and a real key on the public site. The publish confirm in the outgoing provider's operator page is a native browser dialog, and it is not shown in the demo video.
- AI features are tested only with a dev-only mock router. Which model works well is not measured.
- Does not handle stressed or insolvency exits.

## Licence

Not chosen yet. A licence file will be added when the owner picks one. The vendored runtime folders keep their own Apache 2.0 licence.
