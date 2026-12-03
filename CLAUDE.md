# DriftGuard — Build Brief for Claude Code

> **How to use this file:** put it in an empty folder as `CLAUDE.md` (or paste it as your first message), open Claude Code in that folder, and start with:
>
> *"Read CLAUDE.md fully. Then do Phase 0 only and stop for my review."*
>
> Work phase by phase. Do not start the next phase until I confirm.

---

## 0. Ground rules for Claude Code (read first)

1. **Verify every Forge API against the official docs before using it.** Forge, Rovo, `rovo:mcp` and Teamwork Graph change often and some are in Preview. If unsure of a manifest field, import path or function signature, look it up at developer.atlassian.com (or ask me to paste the doc). Never invent API names.
2. **Never run `forge login`, never ask for or handle my API token.** I run `forge login`, `forge deploy`, `forge install`, `forge tunnel` myself. You may tell me exactly which command to run next.
3. **Use `forge lint` after every manifest change** and fix all errors before handing back.
4. **No writes to Jira/Confluence without an explicit human approval step** (button click in UI, or confirmation in Rovo chat). This is a core product promise, not a nice-to-have.
5. **Always call product APIs `asUser()`** so users never see content they lack permission for. Use `asApp()` only for the scheduled scan and the demo seeder, and document why.
6. **Keep it small and working.** A smaller app that works end-to-end beats a big one that half works. Judges install it on a fresh site.
7. TypeScript, strict mode. Small files. Unit tests for pure logic (parsers, matcher, scoring).
8. After each phase: list files changed, commands I must run, and how to verify it on my site.

---

## 1. Context

- **Event:** Atlassian Codegeist 2026 (Devpost). Deadline **Dec 22, 2026, 12:00 PM PST** (Dec 23, 1:30 AM IST). Solo developer.
- **Requirements:** built on Atlassian Forge; integrates Jira + Confluence + Rovo; Forge manifest with modules; judge install link; demo video < 5 min showing it working end-to-end; app must work exactly as shown.
- **Category:** Apps for Software Teams. **Bonus:** Best Agents (Rovo agent + reusable actions). MCP is the differentiator.
- **Judging (20% each):** technical implementation, design, impact, innovation, presentation.

## 2. Product in one paragraph

**DriftGuard is a decision guardrail for Jira — for people and for AI agents.** Teams record decisions in Confluence ("v1 REST API is frozen") and commitments in meeting notes ("Priya sends migration guide by Dec 15"). DriftGuard harvests them, finds Jira work items that **contradict** a decision (drift), finds commitments that **never became tracked work** (orphans), shows evidence-backed findings in Jira, and fixes them **only after human approval**, logging every action. Other Rovo agents can call `check_against_decisions` before they act.

**Pitch:** "Your team made 40 decisions last quarter. DriftGuard knows which ones your Jira board is quietly breaking — and stops AI agents from breaking them too."

## 3. Non-negotiable features (MVP)

1. Decision + commitment harvesting from Confluence (deterministic, no LLM).
2. Drift detection with **quoted evidence on both sides** and a confidence score.
3. Orphaned commitment detection.
4. Jira issue panel showing findings + approve/dismiss actions.
5. Drift dashboard (Jira project page) + **"Load demo data"** + **"Run scan"** buttons.
6. Rovo agent with actions, including `check_against_decisions`.
7. Approval-gated writes + audit log.
8. MCP exposure of read-only tools (if `rovo:mcp` works on the dev site; otherwise skip gracefully).

**Cut order if behind:** Bitbucket (not in MVP anyway) → Teamwork Graph → Confluence byline → feedback suppression. **Never cut:** 1–7.

## 4. Architecture

```
Confluence pages ──(asUser read, ADF)──► Harvester ──► decisions / commitments (Forge SQL)
Jira work items ──(JQL, asUser)────────► Harvester ──► work_items snapshot
                                            │
                                   Candidate Matcher (deterministic)
                                            │  shortlisted pairs
                                   Judge (LLM or Rovo, JSON verdict)
                                            │
                                   findings (Forge SQL) ──► Issue panel / Dashboard / Rovo agent
                                            │
                          Human approval ──► Write action ──► audit_log
```

- **Runtime:** Forge (Node.js runtime), TypeScript.
- **UI:** Forge **UI Kit** (`@forge/react`) for issue panel, project page, byline.
- **Backend:** Forge functions via `@forge/resolver`; product calls via `@forge/api` (`asUser().requestJira`, `asUser().requestConfluence`, `route` template tag).
- **Storage:** **Forge SQL** (`@forge/sql`, with migrations). Fallback: Forge KVS/Custom Entities if SQL is blocked — keep a thin repository layer so the swap is easy.
- **Reasoning:**
  - In Rovo chat: the agent reasons over evidence returned by actions (no extra LLM cost).
  - For dashboard scans: a `judge` module behind an interface with two implementations — `ForgeLlmJudge` (Forge LLMs, verify current API and billing) and `HeuristicJudge` (no LLM; keyword/negation rules). **Default to HeuristicJudge** so the app works on judges' sites without LLM enablement; enable LLM via an app setting.

## 5. Manifest (sketch — verify each field against current docs)

Modules:

| Module | Key | Purpose |
|---|---|---|
| `rovo:agent` | `driftguard-agent` | Agent with prompt + actions list + conversation starters |
| `action` ×6 (manifest key is `action`, NOT `rovo:action` — verified Dec 2) | see §8 | Backed by functions |
| `rovo:mcp` | `driftguard-mcp` | Exposes read-only actions as MCP tools (Preview) |
| `jira:issuePanel` | `driftguard-panel` | Findings for the current work item |
| `jira:projectPage` | `driftguard-dashboard` | Dashboard, Load demo data, Run scan |
| `confluence:contentBylineItem` | `driftguard-byline` | "Governs N items · M open drifts" on decision pages (optional) |
| `scheduledTrigger` | `driftguard-nightly` | Nightly scan (interval: day) |
| `function` | various | Resolvers + action handlers |
| `sql` | `main` | Forge SQL database (verify module name/shape) |

Scopes (start minimal, add only when an API call fails for missing scope; verify names):
`read:jira-work`, `write:jira-work`, `read:confluence-content.all` (or granular page read scopes), `write:confluence-content` (only if byline/labels need it), `storage:app`, plus any Rovo/SQL/LLM scopes the docs require. Teamwork Graph read scopes only in Phase 5.

## 6. Data model (Forge SQL)

```sql
decisions(
  id VARCHAR PK,            -- e.g. "DEC-07" if present in text, else hash
  page_id VARCHAR, page_title VARCHAR, space_key VARCHAR,
  text TEXT,                -- exact decision sentence
  status VARCHAR,           -- ACTIVE | SUPERSEDED
  source_type VARCHAR,      -- DECISION_ITEM | ADR_PAGE
  keywords TEXT,            -- JSON array, normalized
  project_keys TEXT,        -- JSON array, from page labels like "jira-NW"
  updated_at DATETIME
)
commitments(
  id VARCHAR PK, page_id VARCHAR, page_title VARCHAR,
  text TEXT, assignee_account_id VARCHAR, due_date DATE,
  state VARCHAR,            -- TODO | DONE
  linked_issue_key VARCHAR NULL,
  updated_at DATETIME
)
findings(
  id VARCHAR PK, type VARCHAR,          -- DRIFT | ORPHAN
  decision_id VARCHAR NULL, commitment_id VARCHAR NULL,
  issue_key VARCHAR NULL,
  decision_quote TEXT, issue_quote TEXT,
  confidence DECIMAL, rationale TEXT,
  status VARCHAR,                       -- OPEN | RESOLVED | DISMISSED
  suggested_actions TEXT,               -- JSON
  created_at DATETIME, resolved_at DATETIME NULL
)
suppressions(decision_id VARCHAR, issue_key VARCHAR, created_by VARCHAR, created_at DATETIME)
audit_log(id VARCHAR PK, finding_id VARCHAR, action VARCHAR, actor_account_id VARCHAR,
          payload TEXT, result VARCHAR, created_at DATETIME)
settings(key VARCHAR PK, value TEXT)    -- spaces to watch, threshold, judge mode
```

## 7. Core logic

### 7.1 Harvesters (deterministic)
- **Confluence:** fetch pages in watched spaces (and pages labelled `decision` / `adr` / `meeting-notes`) in `atlas_doc_format`. Walk ADF:
  - `decisionList` → `decisionItem` (check `attrs.state`, e.g. `DECIDED`) → decision.
  - `taskList` → `taskItem` (`attrs.state` TODO/DONE); extract `mention` node (assignee) and `date` node (due date) → commitment.
  - ADR pages (label `adr`): use title + "Decision" section text as decision.
  - **On Day 1, dump real ADF from my dev site to `fixtures/` and confirm node names before coding the parser.** Write unit tests against those fixtures.
- **Jira:** JQL by project (`project = X AND statusCategory != Done ORDER BY updated DESC`, cap ~200). Keep summary, description (ADF → plain text), labels, components, issue links, remote links.

### 7.2 Candidate matcher (deterministic)
Score each (decision, issue) pair; keep pairs ≥ threshold:
- +0.5 issue links to / remote-links the decision page
- +0.3 shared component or label
- +0.1 per shared normalized keyword (stopwords removed, light stemming), max +0.4
- +0.2 decision's `project_keys` includes issue project
- skip pairs in `suppressions`; skip `SUPERSEDED` decisions
Top N candidates per decision (N=10).

### 7.3 Judge
Input: decision text + issue summary/description. Output strict JSON:
```json
{"verdict":"CONTRADICTS|ALIGNED|UNRELATED","confidence":0.0,
 "decision_quote":"...","issue_quote":"...","rationale":"one sentence",
 "suggested_actions":["COMMENT","RESCOPE","LINK","MARK_SUPERSEDED","DISMISS"]}
```
- Quotes **must be exact substrings** of the inputs; reject the verdict otherwise.
- Only `CONTRADICTS` with confidence ≥ threshold (default 0.7) becomes a finding.
- `HeuristicJudge`: flags when decision contains a restriction pattern (frozen / no new / must not / deprecated / only via / do not) and issue proposes the restricted object (shared key noun phrase + action verbs like add/create/extend/new). Quotes = matched sentences.
- `ForgeLlmJudge`: batch 10–20 pairs per call; JSON-only prompt; temperature low.

### 7.4 Orphan detection
Commitment is orphaned if: `state = TODO` AND has assignee AND has due date AND no `linked_issue_key` AND no Jira issue whose summary/description fuzzy-matches the commitment text (token overlap ≥ 0.5) assigned to the same person.

## 8. Rovo agent + actions

**Agent prompt (summary):** "You are DriftGuard. You help teams keep Jira work consistent with decisions recorded in Confluence. Always ground answers in evidence returned by your actions and quote it. Never change anything without the user explicitly confirming. When asked to check a plan, call `check-against-decisions` first."
**Conversation starters:** "Which decisions is project NW breaking?", "Why is NW-88 flagged?", "Check this plan: add a refund endpoint to the v1 API", "Show orphaned commitments".

| Action key | Verb | Inputs | Returns |
|---|---|---|---|
| `list-decisions` | GET | `spaceKey?`, `projectKey?`, `status?` | decisions with page links |
| `get-decision-trail` | GET | `issueKey` | decisions governing the issue + scores + why |
| `scan-for-drift` | GET | `projectKey` | findings (runs matcher + judge for that scope) |
| `check-against-decisions` | GET | `planText`, `projectKey?` | conflicting decisions with quotes + confidence |
| `resolve-finding` | UPDATE | `findingId`, `action`, `note?` | result; writes audit_log |
| `create-commitment-ticket` | CREATE | `commitmentId`, `projectKey` | new issue key; writes audit_log |

- Verify current action verb names and input schema format in the `rovo:action` docs.
- Note from research: agents run from automation **cannot** use CREATE/UPDATE/DELETE actions — fine, writes are human-in-chat only.

**MCP (`rovo:mcp`, Preview):** expose `list-decisions`, `get-decision-trail`, `check-against-decisions` (read-only). Follow the official "Hello world rovo:mcp" tutorial exactly. If it fails on my dev site in Phase 0, keep actions only and tell me.

## 9. UI (Forge UI Kit)

**Issue panel**
- Header: "DriftGuard" + status lozenge (Clear / 1 possible conflict).
- Per finding: decision title (link to page), **decision quote**, **issue quote**, confidence, one-line rationale.
- Buttons: *Add comment*, *Link to decision*, *Mark decision superseded*, *Dismiss (not a conflict)*. Each opens a confirm modal → calls resolver → shows success + audit entry.
- "Governed by" list when no conflicts (decisions that apply, so the panel is useful even when clean).

**Dashboard (project page)**
- Stat row: Decisions tracked · Work items scanned · Open drifts · Orphaned commitments · Resolved this week.
- Tabs: *Drifts* (table: issue, decision, confidence, status, action) · *Orphaned commitments* (owner, due, page, "Create ticket") · *Decisions* · *Audit log*.
- Buttons: **Run scan**, **Load demo data**, **Settings** (spaces to watch, threshold, judge mode).
- Empty state explains what to do in one sentence + Load demo data.

**Confluence byline (optional):** "DriftGuard: governs 4 items · 1 open drift" → popup list.

## 10. Demo seed ("Load demo data") — critical for judges

Creates on the current site (asApp, idempotent, prefixed "Northwind"):
- Confluence space or page tree "Northwind Payments":
  - **ADR page** with decision items: `DEC-07: v1 REST API is frozen — no new endpoints; all new work goes to v2.` · `DEC-08: All refunds must go through the Ledger service.` · `DEC-09: No new third-party vendors without security review.`
  - **Meeting notes** with task items: `@Priya send partner migration guide` due Dec 15 (no ticket) · one task that *does* have a ticket (to show it is not flagged).
- Jira project "NW" (or use the current project) with ~8 issues, including:
  - **NW-88 "Add refund endpoint to v1 API"** → should contradict DEC-07 and DEC-08.
  - "Integrate new SMS vendor for OTP" → contradicts DEC-09.
  - several aligned issues (v2 work) → must NOT be flagged.
- If a user named Priya doesn't exist, assign to current user and keep the name in text.
Acceptance: after Load demo data → Run scan, exactly the intended findings appear (2–3 drifts, 1 orphan), zero false positives on aligned issues.

## 11. Phases (with acceptance criteria)

**Phase 0 — Setup & spikes (Dec 2–4)**
- `forge create` scaffold (UI Kit + TypeScript), git repo, lint, test runner.
- Spike A: hello-world `rovo:agent` + one GET action returning static JSON.
- Spike B: hello-world `rovo:mcp` exposing that action.
- Spike C: Forge SQL migration + insert/select.
- Spike D: fetch one Confluence page in ADF and save to `fixtures/`.
- ✅ I can deploy, install, chat with agent, see the action called, and SQL works. Report MCP status.

**Phase 1 — Harvest & store (Dec 5–7)**
- ADF parsers (+ tests on fixtures), Jira harvester, repositories, settings.
- Demo seeder.
- ✅ Load demo data creates pages/issues; harvest stores expected decisions/commitments.

**Phase 2 — Detection (Dec 8–9)**
- Matcher, HeuristicJudge, (optional) ForgeLlmJudge, orphan detection, findings persistence, nightly trigger.
- ✅ Run scan on demo data gives exactly the expected findings.

**Phase 3 — UI + approvals (Dec 10–13)**
- Issue panel, dashboard, confirm modals, write actions, audit log, dismiss → suppression.
- ✅ Full flow in Jira UI without Rovo.

**Phase 4 — Agent + MCP (Dec 14–15)**
- All six actions, agent prompt, starters; MCP read-only tools; second "planning agent" in Rovo Studio for the demo.
- ✅ "Check this plan: add a refund endpoint to the v1 API" returns DEC-07/DEC-08 with quotes.

**Phase 5 — Polish & extras (Dec 16)**
- Confluence byline; Teamwork Graph traversal behind a flag with JQL fallback; error states; loading states.

**Phase 6 — Distribution (Dec 17–18)**
- `forge deploy -e production`; sharing/install link per "Distribute your apps"; install on a **fresh** site; fix anything that breaks; README with setup steps.

**Phase 7 — Submission (Dec 19–22)** — I handle video + Devpost; you help with README, screenshots list, final text matching what was built.

## 12. Repo layout

```
driftguard/
  manifest.yml
  src/
    index.ts                 # exports handlers
    resolvers/               # UI resolvers
    actions/                 # rovo action handlers
    harvest/confluence.ts  harvest/jira.ts  harvest/adf.ts
    detect/matcher.ts  detect/judge/heuristic.ts  detect/judge/llm.ts  detect/orphans.ts
    store/sql.ts  store/migrations.ts  store/repos/*.ts
    seed/northwind.ts
    audit.ts  settings.ts
  src/frontend/issue-panel.tsx  dashboard.tsx  byline.tsx
  fixtures/                  # real ADF dumps
  test/
  README.md                  # install + judge setup
```

## 13. Quality bar

- Every finding shows both quotes; no quote → no finding.
- No false positives on the seeded aligned issues.
- All write paths: confirm → execute asUser → audit_log → UI refresh.
- Graceful degradation: no Rovo → dashboard/panel still work; no MCP → actions still work; no Teamwork Graph → JQL fallback; no LLM → HeuristicJudge.
- Handles empty site, pages with no decisions, permission errors (show "You don't have access to the source page").
- Performance: scan of 200 issues × 30 decisions finishes within Forge function time limits (batch / paginate; use async events/queue if needed — verify current limits).

## 14. Demo video beats (for reference while building)

1. Problem (30s) → 2. Dashboard after scan (60s) → 3. Issue panel NW-88 with quotes (45s) → 4. Approve fix + create Priya's ticket, audit log (45s) → 5. Rovo: "Why is NW-88 flagged?" and planning agent calling `check_against_decisions` via MCP and re-planning on v2 (60s) → 6. Impact (30s).
Build so each beat is reliable and fast to show.

## 14a. Architecture decisions (Dec 2, override earlier sections where they conflict)

- **D1 — Seeder targets existing containers.** "Load demo data" seeds issues into the Jira project the dashboard is opened from, and pages into an existing Confluence space (setting `demoSpaceKey`; default = first space the user can write to). No project/space creation → no admin rights or extra scopes needed on judges' sites. Pages and issues are still prefixed "Northwind" and seeding stays idempotent.
- **D2 — Demo data must be a genuine contradiction.** NW-88 description states it "writes refunds directly to the payments DB, bypassing the Ledger service" so DEC-08 is a real conflict, not a stretch. HeuristicJudge restriction patterns include "must go through", "only via", "frozen", "no new", "must not", "do not", "deprecated", "without … review".
- **D3 — Two reasoning paths, one evidence format.** Dashboard/nightly scans use HeuristicJudge (default, zero setup). Rovo chat reasons over the same quoted evidence returned by actions. ForgeLlmJudge is optional, behind a setting, only if Forge LLMs work on the dev site.
- **D5 — Verified platform facts (Dec 2).** Runtime `nodejs24.x`; `app.compatibility` with `jira.required: true`, `confluence.required: false` (install on Jira, then connect Confluence); Confluence scopes `read:page:confluence` / `write:page:confluence`; Jira classic scopes; `rovo:mcp` exists (Preview, `tools:` = action keys, max one per app); Forge SQL `sql: [{key: main, engine: mysql}]`, migrations via `migrationRunner` on lifecycle trigger; actions have a hard 55 s limit, async consumers/scheduled triggers up to 900 s via `timeoutSeconds` → long scans must run in a queue consumer, never inside an action.
- **D6 — Phase 0 results (Dec 3, site driftguard-jeeva.atlassian.net, project NW).** SQL ✅ (lifecycle trigger ran all 6 migrations at install). Confluence asUser read from a Jira resolver ✅. Real editor ADF confirmed: `decisionItem.attrs.state = "DECIDED"`, `taskItem.attrs.state = "TODO"`, `mention.attrs.{id,text}`, `date.attrs.timestamp` (ms as **string**) — see `fixtures/spike-decisions-and-task.json`. Rovo agent + action ✅. **Lesson:** when the action returned no URLs the agent *invented* source links → every action response must include real `pageUrl`/`issueUrl`, and the prompt must say "never invent links or IDs; only use URLs returned by actions". Jira project pages appear under the project's **More** tab. Site's Atlassian MCP server is enabled (Read/Write/Search toolsets allowed).
- **D7 — Phases 1–5 built and verified live (Dec 3, dev env v3.x on driftguard-jeeva).** Load demo data → exactly 3 drifts + 1 orphan (17 s). Issue panel, approve-comment, create-ticket, audit log, Confluence byline and Rovo `check-against-decisions` all verified in the browser. Remaining: MCP tool visibility check (user must connect the Atlassian Rovo connector via `/mcp`), Phase 6 production deploy + distribution link + fresh-site test, Phase 7 submission. Demo issues on dev site are NW-1…NW-9 (NW-9 = ticket created from the orphan). Function keys must be ≤ 23 chars; action descriptions ≤ 255 chars (forge lint).
- **D8 — Phase 6 progress (Dec 3).** Reset demo added (non-destructive: closes demo tickets to Done, removes DriftGuard comments/links; Jira "Delete issues" permission is NOT granted by default, never rely on deletes). Production deployed; distribution = Sharing with anyone (vendor "Individual developer (Codegeist 2026)", support = work email, privacy/terms = GitHub `jeevatechjays/driftguard` PRIVACY.md/TERMS.md, personal data = Yes). Install link in `INSTALL_LINK.md`. Repo public at https://github.com/jeevatechjays/driftguard (branch main). MCP: per-app endpoint `https://mcp.atlassian.com/forge/<appId>` added to Claude Code as local server `driftguard`; OAuth site list was empty on the dev install (exposure toggle "Tools selection" not visible yet) → retry on a production/shared install. Remaining: fresh-site install test, MCP retry, Phase 7.
- **D9 — Fresh-site test passed (Dec 3, driftguard-judge.atlassian.net, production via install link).** Found and fixed: fresh sites have only a personal Confluence space → seeder/scan now fall back to any accessible space and always include `demoSpaceKey`. After fix: Load demo data → 3 drifts + 1 orphan in ~9 s. MCP final status: per-app endpoint exists and OAuth starts, but no site offers exposure — admin app details show no "Tools selection" tab on either dev or production/shared installs. Decision: keep `rovo:mcp` in the manifest as a Preview capability, demo the plan check via the Rovo agent; do not spend more time on MCP unless Atlassian enables the toggle.
- **D4 — Hand-scaffolded project.** Project files are written by hand (no `forge create` needed); the user runs `forge register` to obtain the app id.

## 15. Official references (check before coding each part)

- Forge getting started, manifest reference, UI Kit components
- `rovo:agent`, `rovo:action`, `rovo:mcp` + "Hello world rovo:mcp" tutorial
- Forge SQL, scheduled triggers, async events, function limits
- `@forge/api` product fetch (`requestJira`, `requestConfluence`, `asUser`/`asApp`)
- Confluence ADF (decisionItem, taskItem, mention, date)
- Forge LLMs (optional), Teamwork Graph API + scopes (optional)
- Distribute your apps → start sharing (install link)
- Sample code: Rovo example apps, forge-ai-sprint-builder
