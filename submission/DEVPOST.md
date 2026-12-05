# DriftGuard — Devpost submission text

> Paste each section into the matching Devpost field. Everything here was verified on a live site (see "Verified" notes); nothing describes unbuilt features.

## Tagline (≤ 200 chars)
A decision guardrail for Jira — for people and AI agents. DriftGuard finds work that contradicts decisions recorded in Confluence, quotes the evidence, and fixes it only with your approval.

## Inspiration
Teams make dozens of decisions a quarter — "the v1 API is frozen", "all refunds go through the Ledger service", "no new vendors without a security review". They get written down in Confluence and then quietly broken in Jira, because nobody re-reads the ADR before filing a ticket. Meeting-note action items have the same problem: "Priya sends the migration guide by Dec 15" never becomes a work item, so it never happens.

Now AI agents create and plan work too, and they've never read the ADR either. We wanted a guardrail that both people and agents hit *before* the decision is broken.

## What it does
- **Reads your decisions and commitments from Confluence.** Decision blocks (`/decision`), "Decision" sections of ADR pages, and action items with an @owner and a due date. This step is deterministic: no LLM, no guessing.
- **Finds drift.** It compares each open Jira work item against every active decision and flags contradictions with **an exact quote from both sides** and a confidence score. *No quote, no finding.*
- **Finds orphaned commitments.** Action items with an owner and a due date that no work item tracks.
- **Shows it where you work:**
  - an issue panel on every work item ("Clear" or "2 possible conflicts")
  - a project dashboard with stats, drifts, orphans, decisions and an audit log
  - a Confluence byline on decision pages ("Governs 3 decisions · 2 open drifts")
- **Fixes it only with approval.** Add the evidence as a comment, link the work item to the decision, mark the decision superseded, dismiss a false positive, or create a ticket for an orphaned commitment. Every action needs a confirmation click (or an explicit "yes" in chat), runs as the user, and is written to an audit log.
- **Guards AI agents.** The DriftGuard Rovo agent has six actions. Its `check-against-decisions` action lets any agent (or person) check a plan *before* acting: "add a refund endpoint to the v1 API" comes back with the DEC-07 conflict quoted, DEC-08 as a related decision, and a compliant alternative.

## How we built it
- **Atlassian Forge** (Node 24, TypeScript strict). Modules:
  - `jira:projectPage`, `jira:issuePanel`, `confluence:contentBylineItem` (UI Kit)
  - `rovo:agent` + 6 `action`s, `rovo:mcp` (Preview)
  - `scheduledTrigger` (nightly scan), lifecycle `trigger`, `sql`
- **Forge SQL** stores decisions, commitments, findings, dismissals, settings and the audit log. It has schema migrations that run on install and upgrade.
- **Harvesting** walks Confluence's ADF. We dumped real editor output from a live site on day one and wrote the parser against those fixtures.
- **Detection** is a deterministic pipeline:
  - The matcher (keywords, labels and components, project scope) shortlists pairs.
  - A rule-based judge parses each decision into restrictions (freeze, route-through, gate, no-new, forbid). It flags a work item only when **one sentence** both names the restricted thing and does the restricted act. That keeps false positives near zero and gives us an exact quote for free.
  - Every verdict is rejected unless both quotes are exact substrings of the source text.
- **Permissions:** all UI and Rovo calls run `asUser()`. Decision text from pages the viewer can't open is replaced with "You don't have access to the source page". Only the nightly scan runs as the app, and it is read-only.
- **Runs on Atlassian:** no external servers, no external AI calls, no API keys. A judge's site needs nothing enabled beyond installing the app.
- **Tests:** 52 unit tests, including an end-to-end test that feeds the exact pages the demo seeder writes through the parser, matcher and judge. It asserts exactly 3 drifts and 1 orphan.

## Challenges we ran into
- **The agent invented links.** Our first Rovo action returned decisions without URLs, and the agent made up plausible-looking Confluence links. Now every action returns real page and issue URLs, and the agent's prompt forbids inventing links or ids.
- **Fresh sites are different.** Installing on a brand-new site from the share link showed that new sites have only a *personal* Confluence space. Our seeder looked for shared spaces and failed. We fixed it to fall back to any space the user can access, and the scan always includes the demo space. Testing on a fresh site caught a bug that judges would have hit.
- **Never rely on delete.** "Reset demo" originally deleted the ticket it had created. New Jira projects don't grant "Delete work items", so it failed. Reset now moves demo tickets to Done and removes only DriftGuard's own comments and links. It's non-destructive and works with default permissions.
- **MCP for outside agents is Preview.** We declared read-only MCP tools with `rovo:mcp` and verified that the per-app MCP endpoint and OAuth flow start. Turning on exposure for a site needs an admin setting that wasn't available on our test sites yet, so the plan-check is demonstrated through the Rovo agent instead.

## Accomplishments that we're proud of
- On the demo data: **exactly the intended findings with zero false positives**. That's 3 drifts, 1 orphan, and 5 deliberately similar-but-compliant work items left alone (v2 refunds, v1 bug fix, v2 migration, Ledger retry, security review). It's proven by tests and on two live sites.
- **Evidence-first UX:** every finding shows the decision's words next to the work item's words. You see why, not just a score.
- **Human approval is built into every write path**, with an audit log, from both the Jira UI and Rovo chat.

## What we learned
- Grounding beats cleverness: forcing exact-substring quotes made the system easier to trust and easier to test.
- Forge's `asUser()` gives permission-correct behaviour almost for free, as long as you never cache another user's view.
- Test on a fresh site early. Your dev site lies to you.

## What's next for DriftGuard
- An optional LLM judge (Forge LLMs) for decisions that don't fit the rule patterns, using the same "exact quote or no finding" contract.
- External MCP exposure as soon as it can be enabled on sites, so coding agents and planners outside Atlassian check decisions before acting.
- Bitbucket: flag pull requests that touch code paths a decision froze.
- Decision freshness: nudge owners when a decision hasn't been reviewed in 6 months, or when many dismissals suggest it should be superseded.

## Built with
atlassian-forge, forge-sql, forge-ui-kit, rovo, rovo-agents, mcp, jira, confluence, typescript, node.js, vitest

## Links
- Source: https://github.com/jeevatechjays/driftguard
- Install link: see `INSTALL_LINK.md` in the repo (also paste it in the Devpost "install link" field)
