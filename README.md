# Handover Desk

**They said the backup plan works. Test it.**

A company changes its IT provider. The old one leaves a backup plan: written steps for getting lost data back. Handover Desk makes the new provider try that plan on a practice copy before the customer signs.

It works for any company that changes IT provider. The example is a bank. It is an evidence check, not an audit and not a compliance statement.

## The three websites

| Website | Role | URL |
|---|---|---|
| Customer's desk (start here) | Consent, checks, signing, receipt | https://handover-client-desk.vercel.app/ |
| Ridgeline, the old provider | The backup plan, its documents, publishing a fix | https://handover-outgoing-provider.vercel.app/ |
| Keystone, the new provider | The test of the plan, past tests | https://handover-incoming-provider.vercel.app/ |

Each publishes its public keys at `/.well-known/handover-keys.json`.

## Try it (about 2 minutes, no login, no AI key)

1. Open the desk and press **Start the check**.
2. **Ask for the documents**, then **Always allow** on the card. Do the same whenever a card asks.
3. **Next: test the plan**, **Run the test**. Account 103 is missing.
4. **Next: see what went wrong**, **Find out why**.
5. **Next: get the plan corrected**, **Ask for the fix**. In Ridgeline's window type a name and press **Send the request to the provider**.
6. **Open Ridgeline's website**, **Publish version two**, **Publish it**. Go back (press **Read version two** if it shows).
7. **Next: try the new plan**, **Test again**. All three accounts come back.
8. **Next: check before you sign**, **Check the documents**. One document is refused.
9. **Say why you accept it**, write a reason, **Accept exception**.
10. **Sign the handover**, **Sign it**, **See the receipt**, **Check this receipt**.

## What is real and what is made up

The test and the signatures are real. The recovery steps in the backup plan (R-07) are adapted from GitLab's public runbook ["PostgreSQL Backups: WAL-G"](https://gitlab.com/gitlab-com/runbooks/-/blob/master/docs/patroni/postgresql-backups-wale-walg.md) (MIT licence, Copyright GitLab, Inc.).

The companies (Northgate Savings Bank, Ridgeline IT Services, Keystone Managed Ops), their documents and the three customer accounts are made up. The test results for the payments and logins plans are stored, unsigned demo results. Only the backup plan is tested live.

Without an AI key no model is called. AI replies and document readings are recorded and labelled. The consent cards, test, search, signatures and checks run live.

With your own key (Ask our AI), the key stays in your browser and goes straight to the AI service you choose. The default router is Otari (`https://api.otari.ai/api/v1`), a third-party service. This path was tried once on 17 Dec with a free OpenRouter model, on an earlier design. It has not been tried with a real key on the current design.

## How it works

Each website is a static site with a few Vercel Functions, and its own agent network (Neuro SAN) run in the browser by the agentify runtime.

- **Desk** (`sites/client-desk`). Two agents. It contacts a provider only after a consent card. It holds the customer's private terms, which are compared in code and never sent. `api/sign-approval.js` signs the bank's approval; a second approver key is made in the browser.
- **Old provider** (`sites/outgoing-provider`). Serves the signed backup plan and documents, takes correction requests, and publishes version two after a confirm. State is one private Vercel Blob object.
- **New provider** (`sites/incoming-provider`). Runs the test on a fresh in-memory SQLite database (`node:sqlite`) per request. Allow-listed operations only, no raw SQL. It runs a plan only if the old provider's signature verifies.

The providers never call each other. Signatures are Ed25519. The keys are demo trust anchors; private keys are Vercel environment variables.

Trust labels: **Claim** (the provider says it), **Evidence** (a signed, dated document that contains the quoted words), **Verified** (a second source agrees).

## Verify a receipt offline

```bash
node tools/verify-receipt.mjs receipt.json
```

It ends with `VALID: <handover id>, 15 checks passed.` A changed byte makes it fail. No network is used.

## Run locally

Node 22 or later.

```bash
git clone https://github.com/PRushi00/handover-desk.git
git clone https://github.com/cognizant-ai-labs/agentic-web.git _vendor/agentic-web
cd handover-desk
npm install
npm run check
```

Each server in its own terminal:

```bash
node tools/dev-router.mjs sites/client-desk --port 8080
npm run serve:outgoing    # localhost:8081
npm run serve:incoming    # localhost:8082
```

Open the desk at `http://127.0.0.1:8080/` (not `localhost`; the providers accept only that local origin). Signing keys exist only on the deployed sites, so the signed test and approval are checked there.

## Tests

| Check | Last result (25 Dec) |
|---|---|
| `npm test` | 71/71 |
| `tools/e2e/open-steps.mjs` | 44/44 |
| `tools/e2e/keyless-ui-pass.mjs` | 42/42 |
| Gate 1 (`gate1-c43.mjs`, local pages for the failure cases) | 7/7 |
| Gate 2 (`gate2-flow.mjs`) | 11/11 |
| Gate 3 (`gate3-receipt.mjs`) | 7/7 |
| Layout shift checks | 25/25 |
| Official Stage 1 checker | PASS on all three sites |

The end-to-end AI turns use a stand-in mock router, not a real model.

## Limits

- A practice test on a small database, not a production recovery. Only the backup plan is tested.
- Two example providers. You can type your own names and dates, not add your own documents or providers.
- Signatures show who signed, not that the signer can be trusted.
- Not tried: a real AI key on the current design, a real phone, Safari, a screen reader.

## Licence

MIT (`LICENSE`). The runtime in `sites/*/runtime/` and `sites/client-desk/bridge/action-bridge.html` is copied unchanged from `cognizant-ai-labs/agentic-web` and stays under Apache 2.0 (`LICENSE-APACHE-2.0`). The GitLab notice is in `THIRD_PARTY_NOTICES.md`.
