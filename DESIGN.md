# Handover Desk: design record

Scope: three sites, one scenario. The client desk (Northgate Savings Bank, fictional), the outgoing provider (Ridgeline IT Services, fictional) and the incoming provider (Keystone Managed Ops, fictional). All data is simulated demo data (C23).

## Redesign, 17 Dec 2026 (supersedes the direction and component notes below where they differ)

**Change-control file.** The client desk reads as a bank's change-control file: ruled register paper, typed case numbers, ink stamps, carbon receipts. Character: exact, procedural, unhurried.

- First screen: the case (case number, service, who hands over to whom, cutover) beside a live register of the six exit items with stamps and hashes. No slogan.
- Sections: a 2px ink rule on top, no boxed cards. Steps are a ruled timeline: mono step number in the margin, the current step marked by the accent rule.
- Signature: status words are ink stamps (mono, 1.5px border in the status ink, 3px radius; Verified filled, Not checked dashed). Used for statuses only.
- Receipt: an unsigned draft sheet before approval, the signed receipt after.
- Assistant (vendored runtime, styled from our CSS only): the site's ink and accent replace the runtime's default blue; sentence-case labels; node emoji hidden; the "⚙ Developer" control shown as an "Execution trace" text link; the settings label without the gear.
- Focus ring: the accent (#064f6e on the client), 3px.
- Ridgeline: a published record: clay masthead, ruled sections, runbook text in mono set off by a clay rule.
- Keystone: a test log: navy record header (wordmark and rule, not a band), runs as log lines with stamp results, drill operations as a plain ruled table.
- One page-level demo notice per page (in the masthead or the case line); per-record data labels stay.
- Records: direction .10x/architect/direction.md, critiques .10x/critique/round-0..3.

- Colour (owner, 17 Dec): palettes from Sanzo Wada, *A Dictionary of Color Combinations* (data: ~/.claude/skills/design-loop/references/sanzo-wada-combinations.json). Client #151 (Sulpher Yellow #f5ecc2 is the marker colour; the paper is a lighter tint of it, #f8f2dc; Vandar Poel's Blue #064f6e accent, Yellow Orange #f99d1b marker rules). Ridgeline #296 (Sulpher Yellow paper, Pale Raw Umber #71502f masthead and accent, Ochraceous Salmon #d8a37b rules, Slate #34454c text). Keystone #126 (Ivory Buff paper tint, Deep Lyons Blue #1c4286 wordmark and rules, Yellow Ocher #e2b540 mark). Marker colours are decoration only (below 3:1); every text pair is AA. Status inks stay semantic.
- Type (owner, 17 Dec): state labels (stamps, step states, "Not read yet", "awaiting approval") use the serif on the client desk and each provider's own face on the providers, not a monospace. Mono is kept for hashes only.
- Display (owner, 17 Dec): no hyphenated ids or ISO dates in the interface: "Case 54E0 · opened 17 December 2026", "31 January 2027". Stored ids, dates and the signed receipt are unchanged.
- The case form keeps the demo case prefilled (owner).

## Direction (recorded before the first build)

**Evidence ledger.** A calm, paper-and-ink document for a bank's audit trail: the page reads like a checked record, not a product landing. The evidence table is the hero visual; there is no illustration.

References inspected in the built-in browser, 11 Dec 2026, at reduced scale:
- Vanta (vanta.com): a serif display headline on a plain field, one clear purpose. Adapted: the serif headline and the one-purpose opening. Avoided: its lavender gradient field and glassy input.
- Linear (linear.app): dark, restrained, very few elements above the fold. Adapted: restraint, one accent, generous space. Avoided: the dark canvas, because a bank record must print and read on paper.

Deliberately avoided: gradients, glass cards, decorative shapes, emoji, eyebrow labels, tracked capitals, drawn browser or OS windows, invented metrics or logos, and a chatbot-first layout. The assistant sits at the bottom of the client page; the steps and the checklist are the page.

Shape of the client desk: intro, then one case panel, then the seven steps as a vertical sequence, then the checklist that says what each claim rests on, then the version change, then the receipt, then the assistant. The steps are the signature: each one is a visible action with its evidence beside it.

## Tokens

Client desk (`sites/client-desk/styles.css`, `:root`):

| Group | Token | Value |
|---|---|---|
| Surface | `--paper` / `--surface` | `#f8f2dc` / `#fffcf2` |
| Text | `--ink` / `--ink-2` / `--muted` | `#16202b` / `#3c4753` / `#56606c` |
| Rule | `--rule` | `#ddd2b0` |
| Marker | `--mark` / `--signal` | `#f5ecc2` / `#f99d1b` (decoration only, below 3:1) |
| Accent | `--accent` / `--accent-deep` / `--accent-soft` | `#064f6e` / `#043a52` / `#dbe9ee` |
| Focus | `--focus` | `#064f6e` (= accent), 3px outline, 2px offset |
| Claim | `--claim-bg` / `--claim-ink` | `#f6ead2` / `#6b4300` |
| Evidence | `--evidence-bg` / `--evidence-ink` | `#e2ebf7` / `#1d4678` |
| Verified | `--verified-bg` / `--verified-ink` | `#dff0e5` / `#1b5b38` |
| Fail | `--fail-bg` / `--fail-ink` | `#f8e0e0` / `#8c1d1d` |
| Warning | `--warn-bg` / `--warn-ink` | `#fbf3dc` / `#5e4500` |
| Type | `--font-serif` | Iowan Old Style, Palatino, Georgia (system; no download) |
| Type | `--font-sans` | system-ui stack |
| Type | `--font-mono` | ui-monospace stack (hashes only) |
| Scale | `--text-sm` / `--text-base` / `--text-lg` | 0.875rem / 1rem / 1.125rem |
| Scale | `--text-h2` / `--text-h1` | 1.5rem / clamp(2rem, 4.2vw, 2.9rem) |
| Space | `--s1` to `--s7` | 0.25, 0.5, 0.75, 1, 1.5, 2, 3rem |
| Shape | `--radius` | 6px (panels), 4px (inputs, badges) |
| Container | `--container` | 1120px, centred; gutters 1.5rem (1rem under 480px) |
| Breakpoints | | 480px (phone adjustments), 560px (summary and steps stack), 390 px is the design floor |
| Motion | `--dur` / `--ease-out` | 160ms / cubic-bezier(0.2, 0.7, 0.2, 1) |

Provider sites use the same structure with their own brand tokens:
- Ridgeline (`sites/outgoing-provider/styles.css`, owner palette Sanzo Wada #296): Pale Raw Umber accent and focus `#71502f` (accent-deep `#573c22`, accent-soft `#f0dcc8`), paper `#f8f1dc`, surface `#fffcf3`, ink `#2a363c`, ink-2 `#34454c`, muted `#5b544a`, rule `#e2cfae`, Ochraceous Salmon rules `#d8a37b` (decoration only), brand face Gill Sans, Trebuchet MS.
- Keystone (`sites/incoming-provider/styles.css`, owner palette Sanzo Wada #126): Deep Lyons Blue `#1c4286` for brand, accent and focus, Yellow Ocher `#e2b540` mark (decoration only), paper `#f8f1df`, surface `#fffcf4`, rule `#e3d3ad`, brand face Segoe UI Semibold, Helvetica Neue.

Brands are fictional and labelled on every page.

## Component anatomy and states

- **Status badge** (Claim, Evidence, Verified, Not checked): pill, 0.875rem semibold, colour pair from the token table. The word is always shown; colour is never the only signal.
- **Step** (1 to 7): number, title, state word (Done, Next, Waiting, Failed, Passed, Approved), body. Done = paper-white surface; Next = accent left bar and accent number; Waiting = paper surface.
- **Button**: 44px minimum height. States: default (accent outline), hover (accent-soft fill), active (1px drop), focus-visible (3px focus ring), disabled (50% opacity, not-allowed cursor), primary (filled accent).
- **Consent hint**: warning surface, shown only while its step is still open. It names the card to click.
- **Message**: role=status, live region. ok (verified-bg), error (fail-bg), busy (evidence-bg). A refusal from the desk is shown in full, never truncated.
- **Checklist row**: item and critical flag, badge plus Passes text, version and 12-character hash, test basis, signer, checks (collapsed `details`), quote. Test basis is kept apart: "Real controlled drill" for R-07 and "Stored demo run (simulated, not a live drill)" for R-03 and R-11.
- **Dialog** (confirm): shows the exact arguments before a confirm (C38). Irreversible actions (exception, approval) always go through it.
- **Receipt**: version, hash, status and exception per item; signature list; the limits line verbatim; download (JSON) and print (PDF via the browser).
- **Model badge**: rewritten by `site.js` from what the router reported. Labels: "No key set: recorded demo", "Recorded demo: dev mock router", "Recorded demo or local router ... Not verified as a live model" (loopback), "Router <host> reported <model>. Reported by the router, not verified." Never "real LLM".
- **Empty, loading, error**: each panel has text for "not read yet", "Loading", and the provider's refusal reason. No blank panels.

## Motion

- Only `opacity`, `transform` and `background-color` change, over 160ms with the ease-out curve.
- No entrance animation, no parallax. The page is a record; it does not move on load.
- Under `prefers-reduced-motion: reduce` every transition and animation is removed; the content is identical.
- Consent cards and the runtime's own motion are the runtime's, not styled here.

## Accessibility

- Visible focus on every control (3px outline, `:focus-visible`), kept on the same control after a re-render (the page re-renders on every save and restores focus by `data-key`).
- Contrast, measured (WCAG relative luminance, computed 11 Dec 2026): ink on paper 14.95:1; ink-2 on paper 8.60:1; muted on paper 5.80:1; accent on surface 8.81:1; each status pair 6.82 to 7.94:1; provider pairs 5.44 to 11.70:1. All body pairs clear 4.5:1.
- Targets at least 44px on touch widths; tables scroll inside `.table-wrap` instead of overflowing the page.
- Semantic order: one h1 per page; sections labelled by their h2; the checklist table has a caption and header scopes.
- Skip link to the main content on each site.
- Print: only the receipt prints (`@media print`).

## Do and don't

Do: state the source of every number; keep the test basis visible; show the refusal reason; keep the limits line on the page and the receipt; use real values in tokens.

Don't: add a fourth origin; add a logo or quote that the scenario does not have; call the drill a production recovery; call a stored run live; write "real LLM"; add decorative motion; tint text with the accent colour for emphasis.

## Known gaps (honest)

- Bank and approver signatures on the receipt: the UI slot says "pending in this build" until backend ships `signatures.bankOrganisation` and `signatures.approver`.
- The keyless driver (`lib/driver.js`) is not built; the "recorded check" button calls `desk.checkEvidence` with the recorded readings, which is the same rule set.
- The evidence search passage (step 4) is read by the page through the outgoing search endpoint after consent; the assistant path is unchanged.
- Local outgoing and incoming dev servers have no signing keys, so the drill and signatures run only against the deployed origins.
