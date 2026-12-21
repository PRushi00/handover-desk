# Handover Desk: submission (paste-ready)

Fields in the order the form asks them. Filled in the Devpost draft on 21 Dec; the owner submits.

---

## Project name
Handover Desk

## Tagline
Check an IT provider handover before the bank signs.

## Public URLs
- Client desk (start here): https://handover-client-desk.vercel.app/
- Outgoing provider (Ridgeline IT Services, fictional): https://handover-outgoing-provider.vercel.app/
- Incoming provider (Keystone Managed Ops, fictional): https://handover-incoming-provider.vercel.app/
- Repository (public, MIT): https://github.com/PRushi00/handover-desk

No login is needed to try any of the three sites.

## Video
https://youtu.be/uYBiDMuaCl8 (public, 1:45, the entrant's own voice, no music)

## Description (short)
A service changed hands. Was the runbook ever tested?

Handover Desk makes an IT service handover checkable before the client accepts it. A bank moves a backup service from one IT provider to another. The client's desk reads the outgoing provider's runbook evidence after the bank consents. The incoming provider then runs its own recovery drill on each runbook version. In the demo, the drill fails on version 1 because a record is missing, and passes on version 2 after the outgoing provider publishes it. The bank approves the handover after a confirm. Any item it accepts without a passing test is recorded as a named exception. The receipt names the exact versions, their hashes and their signatures.

Three independent sites, each on its own origin, do the work. The bank's private terms (cutover date, exit terms, access log) stay in the bank's browser and never go into a request, a prompt or a peer call. The AI reads provider text into structured fields. Code checks every quote verbatim, and code decides what passes. A person gives the final approval.

The restore procedure in runbook R07 is real: its steps are adapted from GitLab's public runbook "PostgreSQL Backups: WAL-G" (https://gitlab.com/gitlab-com/runbooks/-/blob/master/docs/patroni/postgresql-backups-wale-walg.md, MIT licence, Copyright GitLab, Inc.), the procedure GitLab documents for restoring its own databases: restore the base backup, then replay the transaction log (WAL). The three organisations and their own records are fictional, because a real bank's handover records are confidential.

## Description (long)

### Problem
When a service moves between IT providers, the exit usually runs on documents: runbooks, access records and credential-rotation records arrive as PDFs and emails. The client checks dates by hand. A document that says a runbook is tested is still only a claim, and the incoming provider does not test it.

The regulation points the same way. DORA Article 28(8) asks financial entities to put exit strategies in place for ICT services that support critical or important functions (EUR-Lex, Regulation (EU) 2022/2554). Article 30(3)(f) asks for "exit strategies, in particular the establishment of a mandatory adequate transition period" (same source). Handover Desk is built around that transition: a test of the transfer, not a document about it.

A 2024 UK High Court judgment, Tata Consultancy Services Ltd v Disclosure and Barring Service [2024] EWHC 1185 (TCC), is a real dispute over an IT modernisation contract. Its contents include an "Exit/Service Transfer" part with a "Knowledge Transfer" section. (DBS is a public body, the Disclosure and Barring Service, not a bank.) The judgment is cited for the problem's context only; the demo does not model that case.

### Who it is for
An IT service or vendor manager at a client, such as a bank, who runs the exit. The desk gives that person one checklist, the providers' evidence after consent, and a receipt to approve against.

### How it works
1. The outgoing provider's evidence arrives from its own site, after the bank's consent. Each document is hashed.
2. The incoming provider's drill runs on runbook R07 version 1. It fails at step 4 (row count): record 103 is missing.
3. The incoming provider's assistant names the evidence it needs. The bank cross-checks that request against the signed copy. A mismatch is refused.
4. The desk routes the request to the outgoing provider, which searches its evidence. The incident record 2026/041 ranks first.
5. The outgoing provider publishes version 2 on its own site, after its operator confirms.
6. The same drill runs on version 2 and passes. The result is signed and bound to version 2's hash.
7. One item (the incident register) is refused. The bank can accept only with a named exception, which the receipt lists.
8. The bank approves the versioned handover after a confirm. The receipt names the exact versions and hashes, and carries three separate signed claims.

Anyone can check the receipt offline with `node tools/verify-receipt.mjs receipt.json`. It reports 15 checks.

### What is technically interesting
- **A real drill in code.** The incoming provider's drill runs on a fresh in-memory SQLite database (node:sqlite) for each request. Only allow-listed operations run. There is no raw SQL.
- **Authorisation, not CORS.** The drill accepts a plan only for a runbook version whose evidence manifest carries a valid signature from the outgoing provider's registered key. Every plan step cites an exact source span.
- **Hub-and-spoke calls.** The client starts every call, and the providers never call each other. There are no cycles.
- **Private context by design.** Bank fields are compared in code and never sent. In the automated tests, none of 65 outbound requests carried them.
- **Keys.** Each origin signs server-side with Ed25519 through WebCrypto. Private keys are in Vercel environment variables, never in browser code. The approver's own key is generated in that browser and signs only that browser's approval. The public keys are published at /.well-known/handover-keys.json. All keys are demo trust anchors.
- **Injection tested.** An injected-runbook fixture is tested. Model output cannot set a Verified status, change a rule or trigger a tool.

### How it follows the open agentic web specifications
- **Three agentified websites, three origins.** Each site serves its own `/agent-manifest.json` with one agent network (HOCON plus its JSON form), a front-man agent, an LLM router and a peer policy, and runs the toolkit's nsDeploy runtime unchanged.
- **Closed peer policy.** The client desk lists only the two provider origins in `allowed_peers`; the providers allow no peers, so they never call each other or anyone else.
- **Consent before any partner contact.** Every cross-site call shows a consent card first (Allow once, Always allow, or Deny).
- **Bring your own key.** The visitor's AI key stays in their browser and goes only to the model router they choose, never to our servers. Keyless mode works without one and is labelled "recorded".
- **Checked with the official tool.** The toolkit's Stage 1 checker (`conformance/check_site.mjs`) reports PASS, with no failures or warnings, on all three live URLs (re-run 21 Dec 2026). It skips the real model request when no key is set.
- `agent-mcp.json` is published on each site and says honestly that a public MCP facade is not available, because these are static bundles.

### Measured results (automated, on the deployed origins unless stated)
- Seven interoperability behaviours (Gate 1): 7 of 7 pass.
- Call-graph steps 1 to 8, injection, tampering and privacy (Gate 2): 11 of 11 pass. Privacy test: 200 requests, 0 leaks.
- Outbound requests carrying the private fields (Gate 1): 0 of 65.
- Peer requests carrying a key (Gate 1): 0 of 47.
- Offline receipt verification: 15 of 15 checks pass.
- Keyless UI pass with popup blocking on: 39 of 39.
- Repository unit tests: 60 of 60 pass.

### Limits
- An evidence check, not an audit. Not a compliance statement. Not a production-safety certificate.
- The drill is a controlled recovery drill on a disposable test database, not a production recovery. It runs for R07 only. R03 and R11 keep labelled, stored simulated test runs.
- The receipt's signatures show who signed. The keys are demo trust anchors.
- The organisations and their own records are fictional; the R07 restore procedure is adapted from GitLab's real public runbook (MIT).
- Not yet tested: Safari and WebKit; a real screen reader. The publish confirm in the outgoing provider's operator page is a native browser dialog and is not shown in the demo video.
- The own-key path was tested once (17 Dec, a free OpenRouter model, z-ai/glm-5.3:free). No model has been measured for quality.
- Does not handle stressed or insolvency exits.

## Judging criteria

### Technological Implementation
Three origins on Vercel (static sites plus Functions), each signing its own outputs. A recovery drill on node:sqlite with an allow-list. Ed25519 signatures through WebCrypto, verified offline with the same kit the client uses. A hub-and-spoke call graph enforced by tests (Gate 2), and a privacy test over 200 requests.

### Design
A calm, paper-style record for an audit trail rather than a product landing page. The steps are the page: each one is a visible action with its evidence beside it. Every status word is shown, not only its colour. The receipt prints as a document. Targets are at least 44 px on touch widths, and the page works at 390 px. Lighthouse runs by QA (a single headless run per preset and site) scored 100 in all five categories; these are QA's own measurements, not the judges' scores.

### Potential Impact
Who benefits: an IT service or vendor manager at a regulated client who runs a transfer. What changes: the incoming provider's own test gates acceptance, and the receipt names the versions tested. Handover Desk does not make a bank compliant, and it does not replace the bank's audit. It makes the evidence checkable before acceptance.

### Quality of the Idea
A transfer is tested before it is accepted, not only described. The desk separates three labels: Claim (the provider says it), Evidence (a dated record with a verbatim quote) and Verified (an independent second source). A claim alone never passes, and a critical item must be Verified. Existing tools exist in the space (see "How it differs" below); this idea is the test of the changed evidence.

## How it differs (only what the pages say)
The following describes what each page does and does not say, as read on 14 Dec 2026. "Not described" means the page does not mention it. It does not mean the product cannot do it.
- **Mitratech Prevalent** automates "exit procedures and contract close-out". A transfer of records or work to an incoming vendor is not described (mitratech.com/products/prevalent).
- **Panorays** writes that exit strategies must be "documented, tested". A handover between two providers is not described (panorays.com, ICT exit strategies for DORA).
- **Orbiq** offers an exit-plan template with an "Exit Plan Testing & Review Log". No receiving-provider section is described (orbiqhq.com/templates/dora-exit-strategy-plan).
- **Drata** describes a buyer-side agent that "automates access requests with explicit consent". Whether it sends or approves anything is not described (drata.com news, agentic AI for trust workflows).

Handover Desk's answer: each provider publishes its own evidence; the incoming provider runs its own test of each version; acceptance waits for the changed version to pass; no provider logs in to the client's tool.

## Model and keys
- The AI features use a bring-your-own-key router. The default router is Otari (https://api.otari.ai/api/v1), a third-party service. The key is stored in the visitor's browser and sent to the router the visitor selects. Visitors can use the site without a key (keyless mode, labelled "recorded").
- A rate-limited, site-funded default is not offered.
- Storage: the outgoing provider keeps its state in one private Vercel Blob object (a third-party storage service, used under its own terms, Hobby plan).
- Model size: the site needs a model that can return structured JSON for the readings. This has not been measured on a real model yet.

## How to test (judges)
No login is needed.

**Keyless path (recorded, no key used).**
1. Open https://handover-client-desk.vercel.app/. Keep "Keyless mode" ticked in step 2.
2. In step 1, click "Read the outgoing provider's evidence", then **Always allow** on the consent card.
3. In step 2, click "Run the drill on R07 version 1", then **Always allow**. The drill fails: record 103 is missing.
4. Work through steps 3 to 8. Each contact with a provider asks first. Step 7 refuses one item; the bank records a named exception. Step 8 approves after a confirm.
5. Download the receipt and run `node tools/verify-receipt.mjs receipt.json` from the repository (Node 22 or later, no network). Expected: 15 checks pass.

**Own-key path (BYOK).**
1. Open the AI panel on the client desk and enter your own key for an OpenAI-compatible router. The key stays in your browser.
2. Ask the desk: "Ask the incoming provider whether its test of R07 version 1 passed."
3. Compare the answer with the drill result. The drill is code, so it does not depend on the model.
Tested 17 Dec with a free OpenRouter key (z-ai/glm-5.3:free): real tool calls, consent cards and the cross-origin handoff to the incoming provider's own assistant all worked, and answers quoted the signed drill result exactly. Free models are slow (up to 90 s a call) and sometimes busy (HTTP 429).

Repository setup and limits: see README.md.

## Screenshots (1920 px; in the deck artifact)
- 03: R07 version 1 drill fails (missing record 103)
- 10: R07 version 2 drill passes
- 14: the receipt, with statuses, hashes and the limits line
Other screenshots of each step are in demo/screenshots/1920 and 390 in the repository.

## Architecture
See submission/architecture.svg (three origins, hub-and-spoke calls).

## Licence
MIT (LICENSE in the repo root). The vendored nsDeploy runtime under sites/*/runtime stays Apache 2.0 (see THIRD_PARTY_NOTICES.md).

## Employee checkbox
Not an employee of Cognizant, Mozilla or AWS (owner confirmed 21 Dec 2026): leave the box unticked.

## Video link placeholder
https://youtu.be/uYBiDMuaCl8
