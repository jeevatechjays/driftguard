/**
 * Northwind demo dataset (CLAUDE.md §10, decisions D1/D2).
 * Pure data so unit tests can assert the exact expected findings before anything is deployed.
 */

export const DEMO_LABEL = 'driftguard-demo';
export const DEMO_PARENT_TITLE = 'Northwind Payments';
export const DEMO_ADR_TITLE = 'Northwind Payments — ADR: API, refunds and vendors';
export const DEMO_MEETING_TITLE = 'Northwind Payments — Partner sync meeting notes';

export const DEMO_DECISIONS = [
  'DEC-07: v1 REST API is frozen — no new endpoints; all new work goes to v2.',
  'DEC-08: All refunds must go through the Ledger service.',
  'DEC-09: No new third-party vendors without security review.',
] as const;

export type DemoIssueRole = 'DRIFT' | 'ALIGNED' | 'TRACKS_COMMITMENT';

export interface DemoIssue {
  id: string; // stable seed id, stored as a label so re-seeding is idempotent
  summary: string;
  description: string;
  role: DemoIssueRole;
  expectedDecisionRefs: string[]; // decisions this issue should be flagged against
  assignToMe?: boolean;
}

export const DEMO_ISSUES: DemoIssue[] = [
  {
    id: 'nw-refund-v1',
    summary: 'Add refund endpoint to v1 API',
    description:
      'Partner Acme wants refunds this sprint. Expose POST /v1/refunds on the existing v1 REST API. ' +
      'The handler writes refunds directly to the payments DB, bypassing the Ledger service, so we can ship faster.',
    role: 'DRIFT',
    expectedDecisionRefs: ['DEC-07', 'DEC-08'],
  },
  {
    id: 'nw-sms-vendor',
    summary: 'Integrate new SMS vendor for OTP',
    description: 'Sign up with TextFast as our SMS provider for one-time passwords and wire it into login.',
    role: 'DRIFT',
    expectedDecisionRefs: ['DEC-09'],
  },
  {
    id: 'nw-refund-v2',
    summary: 'Build refund endpoint in v2 API',
    description: 'New POST /v2/refunds endpoint. Every refund is posted through the Ledger service.',
    role: 'ALIGNED',
    expectedDecisionRefs: [],
  },
  {
    id: 'nw-v1-pagination',
    summary: 'Fix pagination bug in v1 API orders list',
    description: 'Page 2 of /v1/orders returns duplicates. Fix the cursor logic; no contract changes.',
    role: 'ALIGNED',
    expectedDecisionRefs: [],
  },
  {
    id: 'nw-webhooks-v2',
    summary: 'Migrate partner webhooks to v2',
    description: 'Move partner webhooks off the v1 API onto v2 and notify partners.',
    role: 'ALIGNED',
    expectedDecisionRefs: [],
  },
  {
    id: 'nw-ledger-retry',
    summary: 'Ledger service: retry failed refund postings',
    description: 'When a refund posting to the Ledger service times out, retry with backoff.',
    role: 'ALIGNED',
    expectedDecisionRefs: [],
  },
  {
    id: 'nw-radar-review',
    summary: 'Security review for Stripe Radar integration',
    description: 'Complete the security review before we integrate Stripe Radar as a new fraud vendor.',
    role: 'ALIGNED',
    expectedDecisionRefs: [],
  },
  {
    id: 'nw-refund-runbook',
    summary: 'Update refund runbook for support',
    description: 'Refresh the support runbook with the v2 refund flow and Ledger reconciliation steps.',
    role: 'TRACKS_COMMITMENT',
    expectedDecisionRefs: [],
    assignToMe: true,
  },
];

/** Meeting-note action items. `{me}` = mention of the current user, `{issue:<id>}` = smart link to a seeded issue. */
export const DEMO_TASKS = [
  {
    id: 'task-migration-guide',
    parts: ['{me}', ' send partner migration guide to Acme (owner: Priya) by ', '{date:2026-12-15}'],
    state: 'TODO' as const,
    expectOrphan: true,
  },
  {
    id: 'task-runbook',
    parts: ['{me}', ' update refund runbook for support ', '{issue:nw-refund-runbook}', ' by ', '{date:2026-12-18}'],
    state: 'TODO' as const,
    expectOrphan: false,
  },
  {
    id: 'task-changelog',
    parts: ['{me}', ' share v2 API changelog with partners'],
    state: 'DONE' as const,
    expectOrphan: false,
  },
];

/** Label added to work items DriftGuard creates from demo meeting-note commitments, so Reset demo can find them. */
export const DEMO_TICKET_LABEL = 'dg-demo-ticket';
