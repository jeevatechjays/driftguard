# DriftGuard

**A decision guardrail for Jira — for people and for AI agents.**

Teams record decisions in Confluence ("v1 REST API is frozen") and commitments in meeting notes ("Priya sends the migration guide by Dec 15"). DriftGuard reads them, finds Jira work items that **contradict** a decision (*drift*) and commitments that **never became tracked work** (*orphans*), shows the evidence — an exact quote from both sides — and fixes things **only after a human approves**, logging every action. Other agents can call `check-against-decisions` before they act.

Built on Atlassian Forge · Jira + Confluence + Rovo · Forge SQL · Runs on Atlassian (no external servers, no LLM keys).

## What's in the app

| Surface | What it does |
|---|---|
| **Jira project page — DriftGuard** | Stats, drifts with both quotes and confidence, orphaned commitments, decisions, audit log, settings. **Run scan** and **Load demo data**. |
| **Jira issue panel** | Live check of the open work item: "Clear" or "N possible conflicts", each with decision quote, work-item quote, confidence and rationale. Actions: *Add comment*, *Link to decision*, *Mark decision superseded*, *Dismiss*. Each one has a confirmation step. |
| **Confluence byline** | On a decision page: "Governs N decisions · M open drifts" with links to the drifting work items. |
| **Rovo agent "DriftGuard"** | Answers "Which decisions is NW breaking?", "Why is NW-1 flagged?", "Check this plan…", "Show orphaned commitments". Writes only after you say yes in chat. |
| **Rovo actions** | `list-decisions`, `get-decision-trail`, `scan-for-drift`, `check-against-decisions` (GET); `resolve-finding` (UPDATE); `create-commitment-ticket` (CREATE). |
| **MCP (`rovo:mcp`, Preview)** | Declares the read-only tools (`list-decisions`, `get-decision-trail`, `check-against-decisions`) for external AI agents at `https://mcp.atlassian.com/forge/<appId>`. The endpoint and OAuth flow are live, but a site admin must enable external exposure, and that setting was not yet available on our test sites (Preview). Inside Atlassian, the same tools work today through the Rovo agent. |
| **Nightly scan** | Daily scheduled re-scan of projects that have been scanned before (read-only). |

## How it works

```
Confluence pages (ADF) ─► harvest: decisionItem[DECIDED], ADR "Decision" section, taskItem + @mention + date
Jira work items (JQL)  ─► harvest: summary, description, labels, components, assignee
                           │
                    matcher (keywords, labels/components, project scope)  → candidate pairs
                           │
                    HeuristicJudge (deterministic rules: freeze / route-through / gate / no-new / forbid)
                           │   evidence must be ONE sentence that names the restricted thing AND does the restricted act
                           │   quotes must be exact substrings of both texts — no quote, no finding
                    findings (Forge SQL) ─► issue panel · dashboard · byline · Rovo · MCP
                           │
                    human approval ─► Jira write as the user ─► audit_log
```

- **Permissions:** every product call from the UI or Rovo runs **as the user**. Decision text from pages the viewer can't open is replaced with "You don't have access to the source page". Only the nightly scan runs as the app, and it is read-only.
- **No LLM required:** the judge is rule-based, so it works on any site without enabling AI features. In Rovo chat, the agent reasons over the same quoted evidence.

## Install (judges)

1. Open the install link from the Devpost submission and install DriftGuard on **Jira**. When asked, also allow it in **Confluence** (the app reads decision pages).
2. In any Jira project (a software project with key `NW` works best), open the **DriftGuard** tab. In the new Jira navigation it can be under **More**.
3. Click **Load demo data** → **Load demo data**. This creates 8 work items labelled `driftguard-demo` and 3 "Northwind Payments" pages in your first Confluence space (on a brand-new site that is your personal space), then scans. Clicking it again creates nothing new. **Reset demo** returns everything to the starting state without deleting anything.
4. Expected result: **3 drifts** (refund endpoint × DEC-07, refund endpoint × DEC-08, SMS vendor × DEC-09) and **1 orphaned commitment** (the partner migration guide). The aligned v2, Ledger-retry, pagination and security-review items are **not** flagged.
5. Open the refund work item → **View app actions** → **DriftGuard** to see the panel, then approve **Add comment**.
6. Click **Ask Rovo** → pick the **DriftGuard** agent → *"Check this plan: add a refund endpoint to the v1 API"*.

To use your own content, add **Decision** blocks (`/decision`) or a "Decision" heading to Confluence pages, and **action items** (`[]` + `@person` + `//date`) to meeting notes. Then click **Run scan**. Under **Settings** you can limit the scan to specific spaces and set the confidence threshold.

## Develop

```bash
npm install
npm test          # 52 unit tests: ADF parsing on real editor fixtures, matcher, judge, orphans, full demo pipeline
npm run typecheck
forge lint
forge deploy -e development
forge install --product jira --site <site>.atlassian.net -e development
forge install --product confluence --site <site>.atlassian.net -e development
```

Layout: `src/harvest` (ADF + Confluence/Jira readers) · `src/detect` (matcher, judge, orphans, scan) · `src/store` (Forge SQL migrations + repositories) · `src/product` (Jira writes) · `src/service.ts` (shared by UI and Rovo) · `src/actions` (Rovo) · `src/resolvers` (UI) · `src/seed` (Northwind demo) · `src/frontend` (UI Kit).
