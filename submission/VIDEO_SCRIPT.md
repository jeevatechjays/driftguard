# DriftGuard — demo video script (target 4:30, hard limit < 5:00)

**Before every take:** open https://driftguard-jeeva.atlassian.net → project **Northwind (NW)** → tab **DriftGuard** (under *More*) → **Reset demo** → confirm. Wait for "Scan found 3 drift(s) and 1 orphaned commitment(s)". Close other tabs; accept the cookie banner once; zoom browser to 90%.

| # | Time | Screen | Do | Say (voice-over) |
|---|---|---|---|---|
| 1 | 0:00–0:30 | Confluence → *Northwind Payments — ADR* page | Scroll slowly over the 3 decision blocks | "Teams write decisions down — the v1 API is frozen, refunds go through the Ledger, no new vendors without a security review. Then Jira quietly breaks them. And now AI agents plan work too — and they've never read the ADR." |
| 2 | 0:30–1:30 | Jira → NW → DriftGuard dashboard | Point at the stat row; open the **Drifts** tab; scroll the 3 cards | "DriftGuard reads those decisions and every open work item. Three decisions, eight work items, three drifts. Each finding shows the decision's exact words next to the work item's exact words, with a confidence score. No quote, no finding — and look what it *doesn't* flag: the v2 refund endpoint, the v1 bug fix, the Ledger retry. Same words, compliant work." |
| 3 | 1:30–2:15 | Open **NW-1 "Add refund endpoint to v1 API"** → *View app actions* → **DriftGuard** panel | Show "2 possible conflicts"; read the DEC-08 quote ("…bypassing the Ledger service…") | "Right on the work item: two conflicts. It's frozen by DEC-07, and it writes refunds directly to the payments DB, bypassing the Ledger — DEC-08." |
| 4 | 2:15–3:00 | Same panel → **Add comment** → type a note → **Post comment**; then dashboard → **Orphaned commitments** → **Create ticket** → confirm; then **Audit log** tab | Show the confirm modal text; show the new comment on NW-1; show the new ticket key; show the audit rows | "Nothing changes without approval. One click posts the evidence as a comment — as me, not as a bot. Meeting notes said Priya would send the migration guide by December 15th; no ticket existed. Now it does. Every action lands in the audit log: who, what, when, from where." |
| 5 | 3:00–4:00 | Click **Ask Rovo** → choose agent **DriftGuard** → type *"Check this plan: add a refund endpoint to the v1 API"* | Wait for the answer; highlight the DEC-07 quote, the DEC-08 "related decision" and the "do it on v2 through the Ledger" alternative | "And for agents: before any plan becomes work, it gets checked. DriftGuard's Rovo action finds the conflict, quotes it, and proposes the compliant version — v2, through the Ledger. The same read-only tools are declared for MCP, so agents outside Atlassian can call them as that capability rolls out." |
| 6 | 4:00–4:30 | Confluence ADR page → click the **DriftGuard** byline | Show "Governs 3 decisions · open drifts" | "Decisions, work and agents, kept in sync — with evidence and human approval. It runs entirely on Atlassian: no external servers, no API keys. Install it, click Load demo data, and see it on your own site. DriftGuard." |

## Recording tips
- Record the screen at 1920×1080. Do the voice-over separately if that's easier. Keep each beat as its own clip so a mistake only costs one beat.
- Rovo answers vary slightly between runs. Do 2–3 takes of beat 5 and keep the clearest.
- If something goes wrong mid-take: **Reset demo**, then re-record that beat only.
- Don't show the dev site's admin pages, the API token, or the cmd window.
