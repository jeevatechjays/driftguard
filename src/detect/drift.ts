import type { Commitment, Decision, WorkItem } from '../types';
import type { FindingRow } from '../store/repos';
import { driftId, orphanId } from '../util/ids';
import { findCandidates } from './matcher';
import { findOrphans } from './orphans';
import { HeuristicJudge } from './judge/heuristic';
import { quotesAreGrounded, type Judge } from './judge/types';

export const defaultJudge: Judge = new HeuristicJudge();

/** Matcher → judge → grounded quotes → threshold. Pure; the same path serves scans, the panel and Rovo. */
export function evaluateDrift(
  decisions: Decision[],
  items: WorkItem[],
  opts: { threshold: number; suppressed?: ReadonlySet<string>; judge?: Judge },
): FindingRow[] {
  const judge = opts.judge ?? defaultJudge;
  const now = new Date().toISOString();
  const out: FindingRow[] = [];
  for (const c of findCandidates(decisions, items, { suppressed: opts.suppressed })) {
    const input = { decisionText: c.decision.text, issueSummary: c.item.summary, issueDescription: c.item.description };
    const v = judge.judge(input);
    if (v.verdict !== 'CONTRADICTS' || v.confidence < opts.threshold) continue;
    if (!quotesAreGrounded(input, v)) continue; // no quote → no finding (CLAUDE.md §13)
    out.push({
      id: driftId(c.decision.id, c.item.key),
      type: 'DRIFT',
      projectKey: c.item.projectKey,
      decisionId: c.decision.id,
      commitmentId: null,
      issueKey: c.item.key,
      issueUrl: c.item.url,
      decisionQuote: v.decisionQuote,
      issueQuote: v.issueQuote,
      confidence: v.confidence,
      rationale: v.rationale,
      status: 'OPEN',
      suggestedActions: v.suggestedActions,
      createdAt: now,
      resolvedAt: null,
    });
  }
  return out;
}

export function evaluateOrphans(projectKey: string, commitments: Commitment[], items: WorkItem[]): FindingRow[] {
  const now = new Date().toISOString();
  return findOrphans(commitments, items).map(({ commitment: c, bestMatch }) => ({
    id: orphanId(c.id, projectKey),
    type: 'ORPHAN' as const,
    projectKey,
    decisionId: null,
    commitmentId: c.id,
    issueKey: null,
    issueUrl: null,
    decisionQuote: null,
    issueQuote: c.text,
    confidence: 0.9,
    rationale:
      `${c.assigneeName ? `Commitment owned by ${c.assigneeName}` : 'Assigned commitment'} is due ${c.dueDate} but no work item tracks it` +
      (bestMatch && bestMatch.overlap > 0 ? ` (closest: ${bestMatch.key}, ${Math.round(bestMatch.overlap * 100)}% overlap).` : '.'),
    status: 'OPEN' as const,
    suggestedActions: ['CREATE_TICKET', 'DISMISS'],
    createdAt: now,
    resolvedAt: null,
  }));
}

/** Plan check (Rovo `check-against-decisions`): judge every active decision; also return related ones for context. */
export function checkPlan(decisions: Decision[], planText: string, judge: Judge = defaultJudge) {
  const conflicts: Array<{ decision: Decision; confidence: number; decisionQuote: string; planQuote: string; rationale: string }> = [];
  const related: Array<{ decision: Decision; reasons: string[] }> = [];
  const asItem: WorkItem = {
    key: 'PLAN', projectKey: '', summary: planText.split('\n')[0] ?? planText, description: planText.split('\n').slice(1).join('\n'),
    labels: [], components: [], assigneeAccountId: null, status: '', url: null,
  };
  const candidates = new Map(findCandidates(decisions, [asItem], { minScore: 0.1 }).map((c) => [c.decision.id, c]));
  for (const d of decisions) {
    if (d.status !== 'ACTIVE') continue;
    const input = { decisionText: d.text, issueSummary: asItem.summary, issueDescription: asItem.description };
    const v = judge.judge(input);
    if (v.verdict === 'CONTRADICTS' && quotesAreGrounded(input, v)) {
      conflicts.push({ decision: d, confidence: v.confidence, decisionQuote: v.decisionQuote, planQuote: v.issueQuote, rationale: v.rationale });
    } else {
      const c = candidates.get(d.id);
      if (c) related.push({ decision: d, reasons: c.reasons });
    }
  }
  return { conflicts, related };
}
