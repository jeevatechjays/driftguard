import type { Decision, WorkItem } from '../types';
import { keywords } from '../util/text';

export interface Candidate {
  decision: Decision;
  item: WorkItem;
  score: number;
  reasons: string[];
}

export interface MatchOptions {
  minScore?: number; // default 0.1 (≥ 1 shared keyword)
  topN?: number; // per decision, default 10
  suppressed?: ReadonlySet<string>; // `${decisionId}|${issueKey}`
}

export const suppressionKey = (decisionId: string, issueKey: string): string => `${decisionId}|${issueKey}`;

/** CLAUDE.md §7.2 scoring (deterministic). */
export function scorePair(decision: Decision, item: WorkItem): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  const itemKw = new Set(keywords(`${item.summary}\n${item.description}`));
  const shared = decision.keywords.filter((k) => itemKw.has(k));
  if (shared.length > 0) {
    const s = Math.min(0.4, 0.1 * shared.length);
    score += s;
    reasons.push(`shares keywords: ${shared.slice(0, 6).join(', ')}`);
  }

  const tags = new Set([...item.labels, ...item.components].map((t) => t.toLowerCase()));
  const tagHit = decision.keywords.find((k) => tags.has(k));
  if (tagHit) {
    score += 0.3;
    reasons.push(`label/component "${tagHit}"`);
  }

  if (decision.projectKeys.includes(item.projectKey)) {
    score += 0.2;
    reasons.push(`decision scoped to project ${item.projectKey}`);
  }

  if (decision.pageUrl && item.description.includes(decision.pageUrl)) {
    score += 0.5;
    reasons.push('work item links to the decision page');
  }

  return { score: Math.round(score * 100) / 100, reasons };
}

export function findCandidates(decisions: Decision[], items: WorkItem[], opts: MatchOptions = {}): Candidate[] {
  const minScore = opts.minScore ?? 0.1;
  const topN = opts.topN ?? 10;
  const out: Candidate[] = [];
  for (const decision of decisions) {
    if (decision.status !== 'ACTIVE') continue;
    const forDecision: Candidate[] = [];
    for (const item of items) {
      if (opts.suppressed?.has(suppressionKey(decision.id, item.key))) continue;
      const { score, reasons } = scorePair(decision, item);
      if (score >= minScore) forDecision.push({ decision, item, score, reasons });
    }
    forDecision.sort((a, b) => b.score - a.score);
    out.push(...forDecision.slice(0, topN));
  }
  return out;
}
