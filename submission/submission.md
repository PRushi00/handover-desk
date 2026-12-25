# Handover Desk: Devpost text for resubmission (project 1357800)

Paste only what is inside each box. Replace VIDEO_LINK with the new YouTube link before pasting.

## What changed compared with Devpost now

Devpost could not be read from here (bot check). This list compares with the last saved text of 21 Dec.

| Field | Change |
|---|---|
| Project name | same |
| Tagline | new |
| Thumbnail and gallery images | new, the old ones show the old design |
| About the project (story) | rewritten |
| Built with | check against the list below |
| Try it out links | same four |
| Video link | new |
| Website URL (additional info) | same |
| Screenshots (additional info) | new |
| Tools note (additional info) | rewritten |
| Employee checkbox | leave as it is |

## Project name

```
Handover Desk
```

## Tagline

```
Changing IT provider? Test the old one's backup plan before you sign.
```

## About the project

```
The problem

A company pays an IT provider to look after its computers and data. One day it changes provider. The old one leaves behind a backup plan: written steps for getting lost data back.

Does that plan work? If a step is missing, you might only find out after a crash, when the old team is gone.

This can happen to any company: a shop, a hospital, a school, a bank. Our example is a bank, because one lost account is a customer locked out of their money.

What Handover Desk does

The new provider tries the old provider's plan on a practice copy before you sign. You see what comes back.

It is three separate websites, each with its own AI agent:
1. The customer's desk (start here): https://handover-client-desk.vercel.app
2. Ridgeline, the old provider: https://handover-outgoing-provider.vercel.app
3. Keystone, the new provider: https://handover-incoming-provider.vercel.app

In the example, version one of the plan brings back two of three customer accounts. Account 103 is missing, because it was added after the backup was made and the plan never uses the list of later changes. Ridgeline publishes version two. The same test runs again and all three accounts come back. Then you decide whether to sign.

Try it in 2 minutes, with no AI key and no login

1. Open https://handover-client-desk.vercel.app and press Start the check.
2. Press Ask for the documents. A card asks you first. Press Always allow, and do the same whenever a card asks.
3. Press Next: test the plan, then Run the test. Account 103 is missing.
4. Press Next: see what went wrong, then Find out why.
5. Press Next: get the plan corrected, then Ask for the fix. A small Ridgeline window opens. If a button starting Open Ridgeline appears, press it. Type any name and press Send the request to the provider.
6. Now you play Ridgeline. Press Open Ridgeline's website, then Publish version two, then Publish it. Go back to the desk. If it shows Read version two, press it.
7. Press Next: try the new plan, then Test again. All three accounts come back.
8. Press Next: check before you sign, then Check the documents. One document is refused: the list of past problems has nobody in charge.
9. Press Say why you accept it, write a reason and press Accept exception.
10. Press Sign the handover, then Sign it. Press See the receipt, then Check this receipt.

The three AI agents

Each website has its own agent network, built with Neuro SAN and run in your browser by the official agentify runtime. The desk's agent has a second helper that reads documents. The desk can ask either provider. The providers never contact each other.

You can use it without an AI key. Then no AI model is called: the AI replies and the document readings in the check are recorded ones, and labelled. The consent cards, the backup plan test, the search, the signatures and the checks still run live.

You can also add your own AI key and ask the agents questions. The key is kept in your browser and goes straight to the AI service you choose, never to our servers. The default service is Otari. We tried the own key path on 17 December with a free OpenRouter model, on an earlier version of the screens. It has not been tried with a real key on the current design.

You say yes first

Before the desk contacts another website, a card asks you: Allow, Always allow or Decline. A change on another website happens in that website's own window, after you confirm there. Signing and accepting a problem ask you again. No AI can sign. The assistant can only ask, and you confirm.

Your private terms, such as the move date and your terms for leaving, stay in your browser. They are never sent to a provider or an AI model.

What is fixed code, not AI

- The test of the plan. It runs allowed actions only, on a practice database, fresh each time.
- The digital signature checks. If one letter of a signed plan changes, the test is refused.
- The check of every document, including that each quoted line really is in the text.
- The decision whether you are able to sign.

You leave with a receipt. It names the versions that were tested and what you accepted. Anyone can check it on the page, or offline with the script in our code. An offline check of a fresh receipt passes 15 of 15 checks.

What is real and what is made up

Real:
- The test. It runs on a practice database when you press the button.
- The digital signatures.
- The recovery steps. They are adapted from the plan GitLab publishes for its own databases, "PostgreSQL Backups: WAL-G" (MIT licence, Copyright GitLab, Inc.): https://gitlab.com/gitlab-com/runbooks/-/blob/master/docs/patroni/postgresql-backups-wale-walg.md

Made up:
- All three companies and their documents, because a real company would not hand us its files.
- The three customer accounts.
- The test results shown for the payments plan and the logins plan. They are stored demo results, not live runs, and not signed. Only the backup plan is tested live.

How the project follows the specifications

- Three websites on three origins. Each publishes its own agent manifest at /agent-manifest.json with its agent network, and runs it in the browser with the toolkit's runtime, unchanged.
- A closed peer policy. The desk lists only the two provider websites as allowed peers. The providers allow none.
- Consent before any partner contact. After you allow a provider, the page also reloads that site's public key file every 20 seconds while it is open, so the connection does not drop. That request carries nothing about your case.
- Changes are confirmed by a person, with the destination and the details shown first.
- Bring your own key. The key is never put in a URL, a prompt or a call to a partner website. Without a key, the AI features say what to set up, and the check still works with recorded replies.
- Model size: the site needs a model that can use tools and answer in a fixed format. We have not measured which small models do this well.
- The official Stage 1 checker passed all three websites on 25 December 2026.
- Each site says in agent-mcp.json that it has no public MCP service, because it is a static site.

Technological Implementation

Three static sites with small server functions on Vercel. Each signs its own part of the record with Ed25519 keys. The test runs on a new in-memory SQLite database for every request and accepts no raw SQL. It only runs a plan whose signature it can verify. Automated tests cover consent, injected text in a document, changed files, and that private terms stay in the browser.

Design

One idea you can see at once: three customer accounts, and one is missing. Each company has its own colour. There are six steps, one screen each, with one main button. Plain words come first, and the technical proof sits behind Show the proof.

Potential Impact

For the person who manages IT suppliers, in any company. A plan marked as tested can be just a sentence in a document. Here the company taking over has to run it first, and the receipt names the exact version. In the EU, DORA Article 28(8) also asks financial firms for exit plans for important IT services. This is an evidence check, not an audit or a legal statement. The code and the offline receipt checker are public under the MIT licence, for anyone to reuse.

Quality of the Idea

Do not accept a handover because a document says it was tested. Make the next provider test it, make the old one fix what fails, and test the new version again. A claim is what a provider says. Evidence is a signed, dated document with the quoted words in it. Verified means a second source agrees.

Limits

- A demo with two example providers. You can type your own company name and dates, but you cannot add your own documents or providers.
- The test is a practice run on a small database, not a real recovery.
- A signature shows who signed, not that the signer can be trusted. The keys are demo keys.
- Not tried: a real AI key on the current design, a real phone, Safari, and a screen reader.

What is next

Let a real provider publish its own site like these, so a company can link to it and test a real plan.

The code is public under the MIT licence: https://github.com/PRushi00/handover-desk
The vendored agentic web runtime stays under Apache 2.0.
```

## Built with

```
javascript, node.js, html, css, neuro-san, agentify, vercel, vercel-blob, sqlite, webcrypto, ed25519, playwright
```

## Try it out links (four, in this order)

```
https://handover-client-desk.vercel.app/
https://handover-outgoing-provider.vercel.app/
https://handover-incoming-provider.vercel.app/
https://github.com/PRushi00/handover-desk
```

## Video demo link

```
VIDEO_LINK
```

## Images (retake first, see devpost-steps.md)

Thumbnail: demo/screenshots/1920/01-home.png. It is a full page shot: crop the top to 3:2.
Gallery: 06-step2-failed.png, 16-step5-passed.png, 22-receipt.png (tall: crop the top).

## Additional info

Website URL:

```
https://handover-client-desk.vercel.app/
```

Screenshots: 06-step2-failed.png and 16-step5-passed.png.

Tools note (if the form asks which tools were used):

```
Neuro SAN agent networks run in the browser with the official agentify runtime. Vercel hosting and functions, and Vercel Blob for the old provider's demo requests. Node's built-in SQLite for the test. WebCrypto Ed25519 signatures. Playwright for automated tests. AI coding assistants were used to build it. The default AI router is Otari, and you can choose another. The recovery steps are adapted from GitLab's public runbook (MIT licence, Copyright GitLab, Inc.).
```

Otari email and problem fields: leave them as they are.

Employee of Cognizant, Mozilla or AWS box: leave it as it is.
