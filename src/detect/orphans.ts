import type { Commitment, WorkItem } from '../types';
import { coverage, keywords } from '../util/text';

export interface OrphanResult {
  commitment: Commitment;
  bestMatch: { key: string; overlap: number } | null;
}

/** CLAUDE.md §7.4 — token overlap threshold for "this issue already tracks the commitment". */
export const ORPHAN_OVERLAP = 0.5;

/**
 * Orphaned = TODO + assignee + due date + no linked issue + no issue for the same assignee
 * whose summary/description covers ≥ 50% of the commitment's keywords.
 */
export function findOrphans(commitments: Commitment[], items: WorkItem[]): OrphanResult[] {
  const out: OrphanResult[] = [];
  for (const c of commitments) {
    if (c.state !== 'TODO' || !c.assigneeAccountId || !c.dueDate || c.linkedIssueKey) continue;
    const kw = keywords(c.task || c.text);
    if (kw.length === 0) continue;
    let best: { key: string; overlap: number } | null = null;
    for (const item of items) {
      const overlap = coverage(kw, keywords(`${item.summary}\n${item.description}`));
      if (!best || overlap > best.overlap) best = { key: item.key, overlap };
      if (item.assigneeAccountId === c.assigneeAccountId && overlap >= ORPHAN_OVERLAP) {
        best = { key: item.key, overlap };
        break;
      }
    }
    const tracked =
      best !== null &&
      best.overlap >= ORPHAN_OVERLAP &&
      items.some((i) => i.key === best!.key && i.assigneeAccountId === c.assigneeAccountId);
    if (!tracked) out.push({ commitment: c, bestMatch: best });
  }
  return out;
}
