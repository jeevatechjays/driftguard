import type { AdfNode } from '../harvest/adf';
import { hash } from '../util/text';
import { DEMO_DECISIONS, DEMO_TASKS } from './data';

/** Pure ADF builders for the Northwind demo pages (unit-tested end to end). */

const p = (...content: AdfNode[]): AdfNode => ({ type: 'paragraph', content });
const t = (text: string): AdfNode => ({ type: 'text', text });
const h = (level: number, text: string): AdfNode => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const uuid = (seed: string): string => {
  const x = (hash(seed) + hash(seed + 'a') + hash(seed + 'b') + hash(seed + 'c')).padEnd(32, '0').slice(0, 32);
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
};
const dateTs = (iso: string): string => String(Date.parse(`${iso}T00:00:00Z`));

// ---------------------------------------------------------------- page bodies (ADF)

export function parentDoc(): AdfNode {
  return {
    type: 'doc',
    version: 1,
    content: [
      p(t('Demo space for DriftGuard: architecture decisions and meeting notes for the Northwind Payments team.')),
      p(t('Child pages hold the ADR with recorded decisions and the partner sync meeting notes with action items.')),
    ],
  } as unknown as AdfNode;
}

export function adrDoc(): AdfNode {
  return {
    type: 'doc',
    version: 1,
    content: [
      h(2, 'Context'),
      p(t('Partners keep asking for features on the v1 API, refunds were reconciled by hand after a direct-DB incident, and vendor sprawl created audit findings.')),
      h(2, 'Decisions'),
      {
        type: 'decisionList',
        attrs: { localId: uuid('nw-decisions') },
        content: DEMO_DECISIONS.map((text, i) => ({
          type: 'decisionItem',
          attrs: { localId: uuid(`nw-dec-${i}`), state: 'DECIDED' },
          content: [t(text)],
        })),
      },
      h(2, 'Consequences'),
      p(t('New partner features ship on v2 only. Refund flows integrate with the Ledger service. Vendor onboarding starts with a security review ticket.')),
    ],
  } as unknown as AdfNode;
}

export function meetingDoc(accountId: string, issueUrl: (seedId: string) => string | null): AdfNode {
  const inline = (part: string): AdfNode | null => {
    if (part === '{me}') return { type: 'mention', attrs: { id: accountId, localId: uuid(`m-${accountId}`) } };
    const date = /^\{date:(\d{4}-\d{2}-\d{2})\}$/.exec(part);
    if (date?.[1]) return { type: 'date', attrs: { timestamp: dateTs(date[1]) } };
    const issue = /^\{issue:([a-z0-9-]+)\}$/.exec(part);
    if (issue?.[1]) {
      const url = issueUrl(issue[1]);
      return url ? { type: 'inlineCard', attrs: { url } } : null;
    }
    return t(part);
  };
  return {
    type: 'doc',
    version: 1,
    content: [
      h(2, 'Attendees'),
      p(t('Northwind Payments team, Acme partner team.')),
      h(2, 'Discussion'),
      p(t('Acme is migrating to the v2 API. They asked for a written migration guide and an updated refund runbook.')),
      h(2, 'Action items'),
      {
        type: 'taskList',
        attrs: { localId: uuid('nw-tasks') },
        content: DEMO_TASKS.map((task) => ({
          type: 'taskItem',
          attrs: { localId: uuid(task.id), state: task.state },
          content: task.parts.map(inline).filter((x): x is AdfNode => x !== null),
        })),
      },
    ],
  } as unknown as AdfNode;
}

export function issueDescription(text: string): AdfNode {
  return { type: 'doc', version: 1, content: [p(t(text))] } as unknown as AdfNode;
}
