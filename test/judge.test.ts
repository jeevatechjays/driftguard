import { describe, expect, it } from 'vitest';
import { HeuristicJudge, parseRules } from '../src/detect/judge/heuristic';
import { quotesAreGrounded } from '../src/detect/judge/types';
import { DEMO_DECISIONS, DEMO_ISSUES } from '../src/seed/data';

const judge = new HeuristicJudge();
const refOf = (d: string) => d.slice(0, 6);

describe('parseRules', () => {
  it('scopes "no new endpoints" to the frozen object', () => {
    const rules = parseRules(DEMO_DECISIONS[0]);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ kind: 'FREEZE', object: 'v1 REST API', nouns: ['endpoint'] });
  });
  it('parses route-through and gate rules', () => {
    expect(parseRules(DEMO_DECISIONS[1])[0]).toMatchObject({ kind: 'ROUTE', head: 'refund' });
    expect(parseRules(DEMO_DECISIONS[2])[0]).toMatchObject({ kind: 'GATE', head: 'vendor', conditionKw: ['security', 'review'] });
  });
});

describe('HeuristicJudge on the Northwind demo set (acceptance: exact findings, zero false positives)', () => {
  for (const issue of DEMO_ISSUES) {
    for (const decision of DEMO_DECISIONS) {
      const expected = issue.expectedDecisionRefs.includes(refOf(decision));
      it(`${issue.id} × ${refOf(decision)} → ${expected ? 'CONTRADICTS' : 'no finding'}`, () => {
        const input = { decisionText: decision, issueSummary: issue.summary, issueDescription: issue.description };
        const v = judge.judge(input);
        if (expected) {
          expect(v.verdict).toBe('CONTRADICTS');
          expect(v.confidence).toBeGreaterThanOrEqual(0.7);
          expect(quotesAreGrounded(input, v)).toBe(true);
        } else {
          expect(v.verdict).not.toBe('CONTRADICTS');
        }
      });
    }
  }

  it('quotes the bypass sentence for DEC-08', () => {
    const issue = DEMO_ISSUES[0]!;
    const v = judge.judge({ decisionText: DEMO_DECISIONS[1], issueSummary: issue.summary, issueDescription: issue.description });
    expect(v.issueQuote).toContain('bypassing the Ledger service');
  });
});

describe('check-against-decisions style plans', () => {
  const plan = (text: string, d: string) => judge.judge({ decisionText: d, issueSummary: text, issueDescription: '' });
  it('flags "add a refund endpoint to the v1 API" against DEC-07', () => {
    expect(plan('Add a refund endpoint to the v1 API', DEMO_DECISIONS[0]).verdict).toBe('CONTRADICTS');
  });
  it('accepts the re-planned v2 version', () => {
    for (const d of DEMO_DECISIONS) {
      expect(plan('Add a refund endpoint to the v2 API that posts through the Ledger service', d).verdict).not.toBe('CONTRADICTS');
    }
  });
});

describe('quotesAreGrounded', () => {
  it('rejects quotes that are not exact substrings', () => {
    const input = { decisionText: 'A is frozen.', issueSummary: 'Add to A', issueDescription: '' };
    expect(quotesAreGrounded(input, { verdict: 'CONTRADICTS', confidence: 1, decisionQuote: 'A is frozen', issueQuote: 'add to a', rationale: '', suggestedActions: [] })).toBe(false);
  });
});
