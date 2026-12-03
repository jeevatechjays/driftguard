import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractAdrDecision, extractCommitments, extractDecisionItems, type AdfNode } from '../src/harvest/adf';
import { findCandidates } from '../src/detect/matcher';
import { findOrphans } from '../src/detect/orphans';
import type { Commitment, Decision, WorkItem } from '../src/types';
import { keywords } from '../src/util/text';
import { DEMO_DECISIONS, DEMO_ISSUES } from '../src/seed/data';

const fixture = JSON.parse(
  readFileSync(join(__dirname, '..', 'fixtures', 'spike-decisions-and-task.json'), 'utf8'),
) as AdfNode;

describe('extractDecisionItems (real editor ADF)', () => {
  it('returns DECIDED items with refs and exact text', () => {
    const ds = extractDecisionItems(fixture);
    expect(ds.map((d) => d.ref)).toEqual(['DEC-07', 'DEC-08']);
    expect(ds[0]!.text).toBe('DEC-07: v1 REST API is frozen — no new endpoints; all new work goes to v2.');
    expect(ds[0]!.localId).toBe('ad12a886-3d25-4209-919a-b8d61bb3a8e7');
  });
  it('ignores undecided items', () => {
    const doc: AdfNode = {
      type: 'doc',
      content: [{ type: 'decisionList', content: [{ type: 'decisionItem', attrs: { state: 'UNDECIDED', localId: 'x' }, content: [{ type: 'text', text: 'maybe' }] }] }],
    };
    expect(extractDecisionItems(doc)).toEqual([]);
  });
});

describe('extractAdrDecision', () => {
  it('reads the section under a "Decision" heading', () => {
    const doc: AdfNode = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Context' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'We had outages.' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Decision' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'All refunds must go through the Ledger service.' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Consequences' }] },
      ],
    };
    expect(extractAdrDecision(doc)?.text).toBe('All refunds must go through the Ledger service.');
  });
});

describe('extractCommitments (real editor ADF)', () => {
  it('extracts assignee, due date and task text', () => {
    const [c] = extractCommitments(fixture);
    expect(c).toMatchObject({
      state: 'TODO',
      assigneeAccountId: '712020:61afa527-af4a-4aa3-849d-7a53edc4b42f',
      assigneeName: 'Jeevananthan Palanisamy',
      task: 'send partner migration guide by',
      linkedIssueKey: null,
    });
    expect(c!.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('detects a linked issue from a smart link', () => {
    const doc: AdfNode = {
      type: 'doc',
      content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { state: 'TODO', localId: 't' }, content: [
        { type: 'text', text: 'update runbook ' },
        { type: 'inlineCard', attrs: { url: 'https://x.atlassian.net/browse/NW-8' } },
      ] }] }],
    };
    expect(extractCommitments(doc)[0]!.linkedIssueKey).toBe('NW-8');
  });
});

const mkDecision = (text: string, i: number): Decision => ({
  id: `p:${i}`, ref: text.slice(0, 6), text, status: 'ACTIVE', sourceType: 'DECISION_ITEM',
  keywords: keywords(text.replace(/^DEC-\d+:\s*/, '')), projectKeys: [], pageId: 'p', pageTitle: 'ADR', spaceKey: 'NW', pageUrl: null,
});
const mkItem = (i: (typeof DEMO_ISSUES)[number], n: number, assignee: string | null = null): WorkItem => ({
  key: `NW-${n + 1}`, projectKey: 'NW', summary: i.summary, description: i.description, labels: [], components: [],
  assigneeAccountId: assignee, status: 'To Do', url: null,
});

describe('findCandidates', () => {
  it('pairs the v1 refund issue with all three decisions it shares vocabulary with, and respects suppressions', () => {
    const ds = DEMO_DECISIONS.map(mkDecision);
    const items = DEMO_ISSUES.map((d, n) => mkItem(d, n));
    const c = findCandidates(ds, items);
    expect(c.some((x) => x.decision.ref === 'DEC-07' && x.item.key === 'NW-1')).toBe(true);
    const suppressed = new Set(['p:0|NW-1']);
    expect(findCandidates(ds, items, { suppressed }).some((x) => x.decision.id === 'p:0' && x.item.key === 'NW-1')).toBe(false);
  });
  it('skips superseded decisions', () => {
    const d = { ...mkDecision(DEMO_DECISIONS[0], 0), status: 'SUPERSEDED' as const };
    expect(findCandidates([d], DEMO_ISSUES.map((x, n) => mkItem(x, n)))).toEqual([]);
  });
});

describe('findOrphans', () => {
  const me = 'acc-me';
  const base: Commitment = {
    id: 'c1', pageId: 'p', pageTitle: 'Notes', spaceKey: 'NW', pageUrl: null, text: '', task: 'send partner migration guide to Acme (owner: Priya) by',
    assigneeAccountId: me, assigneeName: 'Me', dueDate: '2026-12-15', state: 'TODO', linkedIssueKey: null,
  };
  const items = DEMO_ISSUES.map((d, n) => mkItem(d, n, d.assignToMe ? me : null));

  it('flags the untracked migration-guide commitment', () => {
    expect(findOrphans([base], items).map((o) => o.commitment.id)).toEqual(['c1']);
  });
  it('does not flag linked, done, undated or tracked commitments', () => {
    const linked = { ...base, id: 'c2', linkedIssueKey: 'NW-8' };
    const done = { ...base, id: 'c3', state: 'DONE' as const };
    const undated = { ...base, id: 'c4', dueDate: null };
    const tracked = { ...base, id: 'c5', task: 'update refund runbook for support by' };
    expect(findOrphans([linked, done, undated, tracked], items)).toEqual([]);
  });
});
