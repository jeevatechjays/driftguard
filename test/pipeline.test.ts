import { describe, expect, it } from 'vitest';
import { adrDoc, meetingDoc } from '../src/seed/docs';
import { DEMO_ISSUES } from '../src/seed/data';
import { extractCommitments, extractDecisionItems } from '../src/harvest/adf';
import { evaluateDrift, evaluateOrphans, checkPlan } from '../src/detect/drift';
import type { Commitment, Decision, WorkItem } from '../src/types';
import { keywords } from '../src/util/text';

/**
 * CLAUDE.md §10 acceptance, end to end on the exact bytes the seeder writes:
 * seeded ADF → parser → matcher → judge → findings = 3 drifts + 1 orphan, zero false positives.
 */

const ME = '712020:me';
const SITE = 'https://example.atlassian.net';

// Seed ids → issue keys, as Jira would assign them.
const keyOf = new Map(DEMO_ISSUES.map((d, i) => [d.id, `NW-${i + 1}`]));

const decisions: Decision[] = extractDecisionItems(adrDoc()).map((d) => ({
  id: `100:${d.localId}`, ref: d.ref, text: d.text, status: 'ACTIVE', sourceType: d.sourceType,
  keywords: keywords(d.ref ? d.text.slice(d.ref.length) : d.text), projectKeys: [],
  pageId: '100', pageTitle: 'ADR', spaceKey: 'NW', pageUrl: `${SITE}/wiki/spaces/NW/pages/100`,
}));

const commitments: Commitment[] = extractCommitments(meetingDoc(ME, (id) => `${SITE}/browse/${keyOf.get(id)}`)).map((c) => ({
  ...c, id: `200:${c.localId}`, pageId: '200', pageTitle: 'Meeting notes', spaceKey: 'NW', pageUrl: `${SITE}/wiki/spaces/NW/pages/200`,
}));

const items: WorkItem[] = DEMO_ISSUES.map((d) => ({
  key: keyOf.get(d.id)!, projectKey: 'NW', summary: d.summary, description: d.description, labels: ['driftguard-demo'],
  components: [], assigneeAccountId: d.assignToMe ? ME : null, status: 'To Do', url: `${SITE}/browse/${keyOf.get(d.id)}`,
}));

describe('Northwind demo pipeline', () => {
  it('parses the three seeded decisions', () => {
    expect(decisions.map((d) => d.ref)).toEqual(['DEC-07', 'DEC-08', 'DEC-09']);
  });

  it('parses three commitments; the runbook one is linked to its issue', () => {
    expect(commitments).toHaveLength(3);
    expect(commitments.find((c) => c.task.includes('runbook'))?.linkedIssueKey).toBe(keyOf.get('nw-refund-runbook'));
    expect(commitments.find((c) => c.task.includes('changelog'))?.state).toBe('DONE');
  });

  it('finds exactly the intended drifts', () => {
    const drifts = evaluateDrift(decisions, items, { threshold: 0.7 });
    const pairs = drifts.map((f) => `${f.issueKey}×${decisions.find((d) => d.id === f.decisionId)?.ref}`).sort();
    const refund = keyOf.get('nw-refund-v1');
    const sms = keyOf.get('nw-sms-vendor');
    expect(pairs).toEqual([`${refund}×DEC-07`, `${refund}×DEC-08`, `${sms}×DEC-09`].sort());
    for (const f of drifts) {
      expect(f.decisionQuote).toBeTruthy();
      expect(f.issueQuote).toBeTruthy();
      expect(f.issueUrl).toMatch(/\/browse\/NW-\d+$/);
    }
  });

  it('finds exactly one orphaned commitment (the migration guide)', () => {
    const orphans = evaluateOrphans('NW', commitments, items);
    expect(orphans).toHaveLength(1);
    expect(orphans[0]!.issueQuote).toContain('migration guide');
    expect(orphans[0]!.suggestedActions).toContain('CREATE_TICKET');
  });

  it('suppression removes a dismissed pair', () => {
    const refund = keyOf.get('nw-refund-v1')!;
    const dec07 = decisions[0]!.id;
    const drifts = evaluateDrift(decisions, items, { threshold: 0.7, suppressed: new Set([`${dec07}|${refund}`]) });
    expect(drifts.some((f) => f.decisionId === dec07 && f.issueKey === refund)).toBe(false);
    expect(drifts).toHaveLength(2);
  });

  it('plan check: v1 refund plan conflicts with DEC-07 and lists DEC-08 as related', () => {
    const r = checkPlan(decisions, 'Add a refund endpoint to the v1 API');
    expect(r.conflicts.map((c) => c.decision.ref)).toEqual(['DEC-07']);
    expect(r.related.map((x) => x.decision.ref)).toContain('DEC-08');
  });
});
