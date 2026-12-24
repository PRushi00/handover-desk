# Handover Desk: design record

Three sites, one story: a bank moves a service from a leaving provider to a new provider and signs only after the recovery plan has been tested. All companies and records are fictional.

## Direction: safety sign (the owner's pick, 24 Dec 2026)

An inspection notice. Flat colour, huge wide type, three record blocks with one missing. Reference: `.10x/restart/directions/a-safety-sign.html`.

Adapted from real safety signs: one colour per site with one meaning each. Avoided: gradients, shadows, pills, eyebrow labels, uppercase tracking, emoji, card grids, 3D.

Audience: the person at a bank who manages IT suppliers, and a judge with 90 seconds.

## Tokens (`sites/client-desk/styles.css`, `:root`)

| Token | Value | Use |
|---|---|---|
| `--sign` | `#ffc814` | the bank's desk (warning): home, header, rail |
| `--blue` | `#00539c` | the leaving provider (you must act) |
| `--green` | `#006b3f` | the new provider (safe) |
| `--ink` | `#14130f` | text, buttons, filled record blocks |
| `--paper` | `#ffffff` | the stage, receipt, How it works |
| `--red` | `#d92b16` | missing and refused. On yellow only as large text; small text on yellow is ink |
| `--rule`, `--soft` | `#d9d6cc`, `#f4f2ea` | list rules, code and chat backgrounds |

- Type: Archivo variable (width 62 to 125, weight 100 to 900), self-hosted woff2, OFL (`fonts/OFL.txt`). Headlines 850 at 114 to 116% width; body 400 at 18px. Two metric-matched Arial fallbacks (body, headline) so nothing shifts while it loads.
- Scale: home headline `clamp(42px, 8.1vw, 128px)`, step headline `clamp(38px, 5.6vw, 88px)`, lead 22px (19px on phones).
- Radius 6px for controls, 8 to 10px for blocks. No shadows.
- Breakpoints: 1100px (home and site band stack), 800px (rail becomes a "Step 2 of 6" bar).

## Components

- Record blocks (101, 102, 103): the thread. Filled ink means came back; a red outline means missing. Always with the word, never colour alone. Big on home, medium in steps 2 and 5, small on the receipt.
- Step pictures: every step screen has one, in flat blocks, with the main button directly under the words and picture (never pinned to the window). Outline = not yet, filled ink = done, yellow = found or added, red outline = missing. Step 1 and 6: six documents by plain name. Step 2 and 5: the three records. Step 3: the end of the plan with its gap. Step 4: the missing step on its way from the desk to the provider, then a picture of the provider's button.
- Plain sentence: every technical quote is followed by "In plain words: ...".
- Button: one filled main button per screen. Everything else is an underlined text link. Back sits at the far right.
- Rail: the six steps. Current is filled ink; steps not open yet are dimmed and not links.
- Proof drawer: "Show the proof" holds codes, fingerprints, key names and quotes.
- Company mentions: the company's colour plus its role and name.
- Site switcher: the same three flat blocks at the top of all three sites (yellow "Bank's desk", blue "Leaving provider", green "New provider"). The current one says "You are here", has a bar under it and is not a link. Same tab. It carries the request reference between providers; "Bank's desk" opens `#back`, the screen the visitor was last on. 44px high on phones.
- Home company blocks: whole-block links, lift on hover, an underlined line with an arrow. The bank's block goes to the check.
- Home record blocks: buttons. A press says in one line what happened to that record, with "See the test" once step 2 is open.
- Recovery plan blocks (leaving provider): one per step of the signed document, big numeral and plain title, then the gap where replaying belongs. Dashed white = no step; dashed yellow = a client asks for it; filled yellow = added in version two. A press or focus opens the step's own text and a plain-words line under the row (under the block on phones); Escape closes. The mark reads "Version 1, signed" and becomes a yellow "Version 2, signed".
- Walkthrough (new provider): three record blocks and nine frames drawn from `lib/drill.js` (`tests/walkthrough.test.mjs` keeps them equal). Next, Back, Play or Pause, Start again. Plays once, never loops. Labelled "An explanation of the test, not a live run." Dashed outline = not restored, filled = came back, red dashed on white = missing.
- Ask panel: the assistant, on the right (full width on phones). It opens itself for a consent card, a provider window prompt or a link form, takes focus, and gives it back. Opened that way it shows only "One question first", the card and Close (a CSS state; the runtime's nodes are not moved). Opened with Ask, it shows everything.

## Screens

- One document, four views with their own addresses: `#home`, `#check/1` to `#check/6`, `#receipt`, `#how`. One visible at a time. Page loads would lose "Always allow" and the chat.
- Progress is read from saved state, so a reload keeps it. Sub-screens (steps 3, 4 and 6) follow state, not the address.
- Provider pages: one colour, one screen, one action. The first screen is the headline with the words beside it, and one big object below: the plan as step blocks, or the three test records. The leaving provider shows only the request named in the link.

## Motion

Each movement says something happened. Nothing loops, nothing blocks a press, nothing waits for it, and all of it is off with reduced motion.

- Home, once per load: 101, 102, then the outline of 103 rise in. Not replayed on return.
- A result arrives once: documents and records one at a time (103 last), the six checked items, the step 3 reply and passage, the version two steps. A re-render resumes it (`--gone`), never replays it.
- Step 5: the third block fills (700ms). A finished step gets a tick in the rail.
- Between steps: one 220ms slide, no fade.
- Leaving provider, only on a publish made there and then: the missing step drops into the gap (700ms) and the mark stamps to version 2.
- New provider: a record block drops in when it comes back or is found missing.
- Buttons, blocks and links: underline, lift or press on hover and press; a 3px focus ring.

## Words

Use the recording's words: service, leaving provider, new provider, recovery plan, drill, record, evidence, version two, named exception, receipt. No codes or hashes on the main path. About 40 words or fewer before a visitor acts. Never say a provider refused what our own check refused.

## Do and do not

- Do keep one main button per screen.
- Do label recorded AI replies and fictional companies on screen.
- Do not add a second accent, a card grid or a table to the check.
- Do not edit `runtime/`; theme it from `#agent-app` in the site CSS.
