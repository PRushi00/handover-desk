# Organiser updates (read first-hand by lead-agent in the built-in browser, 10 Dec 2026 ~12:35 IST)

Source: https://cognizant-agenticweb.devpost.com/updates and
https://cognizant-agenticweb.devpost.com/updates/47965-office-hour-nov-24-9am-pt-q-a-summary
(Office hour 24 Nov 2026, hosted by Olivier Francon and Paul Jarratt, Cognizant AI Lab, with Mozilla). Condensed; numbers follow the post.

## Office hour Q&A, 24 Nov (organiser clarification: ranks above FAQ and rules page under ROSTER source precedence)
- Headline: "judges want a useful agentic website, not a technical demo; visitors bring their own LLM key; you can edit your submission right up to the deadline."
- 1. Two stages. Stage 1 pass/fail spec conformance (an automated script filters out invalid submissions first). Stage 2: technological implementation, design, potential impact, community contribution (tools/services built and shared), quality of idea.
- 2. What matters most: USEFULNESS. "We know the technology works; the question is where agents add real value." A site whose normal interface is already simple (booking a ride) gains little. Show a problem agents solve that the plain site can't.
- 3. Judges look first at the submission text and project description; then the idea and usefulness more than the code.
- 4. Depending on volume, automated tools may rank or score submissions. The submission must clearly address each criterion.
- 5. Judging happens after the deadline, over about a week. Cognizant AI Lab staff browse entries early (not judges).
- 6. The video isn't the most important part; ideally judges try the site themselves.
- 7. Video (< 2 min): someone actually using the site; narration ("A voiceover tool is fine"); the problem, and what the site does with agents that it couldn't without them.
  NOTE: the overview page says "must include the Entrant explaining the Project (not AI generated)". The user agreed to narrate himself, so the strict reading is kept: no conflict to resolve.
- 8. Show interoperation as a UX: judges should see the interactions. Built-in signals: the JSON file listing connected agent networks, and the consent pop-up when an agent takes an irreversible action on another website.
- 9. The site must stay live until one week after judging ends: 25 Jan 2027 (18 Jan 5pm PT + 1 week); maybe longer for winners (announced at Davos). "Sites that keep running after the challenge are a strong signal of real value."
- 10. Manifest + runtime.js + index.html is NOT enough: you also need an agent network JSON describing the agents; if agents act on the site, an actions.json specifying what they can do.
- 11. Validation: repo skills/agentify-website/scripts has a validation script; community validators (e.g. "Agent Atlas") check compliance and outside reachability; an official simpler validator is planned before the deadline. Run it well ahead.
- 12. The repo runtime/UI is optional ("one example implementation"); many submissions share the same UI, so blend it into your own design. Hard requirement: spec compliance so other sites can connect.
- 13. AI coding assistants allowed (Claude Code named).
- 13b. Synthetic data or a mock-up is fine; a real site serving real users is better.
- 14. Showing agent communication, approvals and results visibly can be a strong demo: agents follow links between sites like HTML hyperlinks.
- 15. Safety: connecting to another agent network must ask the user (once, or for all connections to that agent). Agent instructions and tool lists are readable like HTML source.
- 16. Expect CORS and cross-site trust issues; see MIT Project NANDA (NANDA Index).
- 17. BYOK: "Your app shouldn't supply tokens at all." Visitors pay for the intelligence they use; judges pay for their own tokens. A server-side LLM is allowed but discouraged.
- 19. Should work with any LLM, including small ones (a 3B local model up to frontier). If it needs more (long context, 20-30B+), say so on the site and in the submission.
- 20. Small models: keep each agent simple, one or a few tasks.
- 22. Otari credits went to the first 100 participants and have RUN OUT (a new round may be announced). DeepSeek and other open-weight models are cheap.
- 23. Latest repo release: OAuth integration with Otari (no API-key copy-paste); README FAQ updated.
- 24/25. Edit freely until the deadline; multiple entries welcome.
- 27. Agentic websites here are static sites (GitHub, Vercel).
- 28. Community-made tools (validators etc.) count toward the community contribution criterion.

## Other updates
- 3 Dec office hour (9am PT); 24 Nov; 19 Nov ("a number of you have already submitted entries").
- Article: https://worldwideagenticweb.substack.com/p/what-is-the-world-wide-agentic-web
- Blog, agent negotiation / the arbiter (Babak Hodjat, judge): https://www.cognizant.com/us/en/ai-lab/blog/ai-agent-negotiation-open-agentic-web
- Questions go to the Devpost discussion forum; Slack also exists.
