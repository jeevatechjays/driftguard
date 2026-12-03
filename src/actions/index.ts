import * as svc from '../service';
import * as repo from '../store/repos';
import { runScan } from '../detect/scan';

/**
 * Rovo actions (also MCP tools for the read-only ones). Every response carries real URLs from our
 * data so the agent never has to invent links (lesson D6). Writes require `confirmed: true`, which
 * the agent prompt only allows after the user explicitly agrees in chat (rule 4).
 */

interface ActionContext {
  principal?: { accountId?: string };
  accountId?: string;
}
type Payload = Record<string, unknown> & {
  context?: { jira?: { projectKey?: string; issueKey?: string }; projectKey?: string; issueKey?: string };
};

const s = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const projectKeyFrom = (p: Payload): string | undefined =>
  s(p['projectKey'])?.toUpperCase() ?? p.context?.jira?.projectKey ?? p.context?.projectKey ?? s(p.context?.jira?.issueKey)?.split('-')[0];
const accountFrom = (c: ActionContext | undefined): string => c?.principal?.accountId ?? c?.accountId ?? 'unknown';
const isTrue = (v: unknown): boolean => v === true || v === 'true';

async function guard<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (e) {
    console.error('DriftGuard action error', e);
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export const listDecisions = (payload: Payload) =>
  guard(async () => {
    const spaceKey = s(payload['spaceKey']);
    const status = s(payload['status'])?.toUpperCase();
    const all = await repo.listDecisions({
      spaceKey,
      status: status === 'ACTIVE' || status === 'SUPERSEDED' ? status : undefined,
    });
    if (all.length === 0) {
      return { decisions: [], hint: 'No decisions harvested yet. Ask the user to open the DriftGuard project page and click "Run scan" (or "Load demo data").' };
    }
    const findings = await repo.listFindings({ status: 'OPEN', type: 'DRIFT' });
    const projectKey = projectKeyFrom(payload);
    return {
      count: all.length,
      decisions: all.map((d) => ({
        decisionId: d.id,
        decisionRef: d.ref,
        text: d.text,
        status: d.status,
        pageTitle: d.pageTitle,
        pageUrl: d.pageUrl,
        spaceKey: d.spaceKey,
        openDrifts: findings.filter((f) => f.decisionId === d.id && (!projectKey || f.projectKey === projectKey)).map((f) => f.issueKey),
      })),
    };
  });

export const getDecisionTrail = (payload: Payload) =>
  guard(async () => {
    const issueKey = s(payload['issueKey'])?.toUpperCase() ?? payload.context?.jira?.issueKey;
    if (!issueKey) return { error: 'Which work item? Provide an issue key such as NW-12.' };
    return svc.decisionTrail(issueKey);
  });

export const scanForDrift = (payload: Payload) =>
  guard(async () => {
    const projectKey = projectKeyFrom(payload);
    if (!projectKey) return { error: 'Which Jira project? Provide a project key such as NW.' };
    const summary = await runScan(projectKey, 'user');
    return {
      summary,
      drifts: await svc.findingsForProject(projectKey, 'DRIFT'),
      orphanedCommitments: await svc.findingsForProject(projectKey, 'ORPHAN'),
    };
  });

export const checkAgainstDecisions = (payload: Payload) =>
  guard(async () => {
    const planText = s(payload['planText']);
    if (!planText) return { error: 'Provide the plan text to check.' };
    return svc.planCheck(planText.slice(0, 4000));
  });

export const resolveFinding = (payload: Payload, context?: ActionContext) =>
  guard(async () => {
    const findingId = s(payload['findingId']);
    const action = s(payload['action'])?.toUpperCase();
    if (!findingId || !action || !['COMMENT', 'LINK', 'MARK_SUPERSEDED', 'DISMISS'].includes(action)) {
      return { error: 'Provide findingId and action (COMMENT, LINK, MARK_SUPERSEDED or DISMISS).' };
    }
    if (!isTrue(payload['confirmed'])) {
      return {
        needsConfirmation: true,
        message: `Nothing was changed. Ask the user to confirm: "${action}" on finding ${findingId}. Call again with confirmed=true only after they say yes.`,
      };
    }
    return svc.resolveFinding({ findingId, action: action as svc.ResolveAction, note: s(payload['note'])?.slice(0, 500), accountId: accountFrom(context), via: 'rovo' });
  });

export const createCommitmentTicket = (payload: Payload, context?: ActionContext) =>
  guard(async () => {
    const id = s(payload['commitmentId']);
    const projectKey = projectKeyFrom(payload);
    if (!id || !projectKey) return { error: 'Provide commitmentId (the orphaned commitment finding id or commitment id) and projectKey.' };
    if (!isTrue(payload['confirmed'])) {
      return {
        needsConfirmation: true,
        message: `Nothing was created. Ask the user to confirm creating a work item in ${projectKey} for this commitment. Call again with confirmed=true only after they say yes.`,
      };
    }
    const isFinding = id.startsWith('O-');
    return svc.createCommitmentTicket({
      findingId: isFinding ? id : undefined,
      commitmentId: isFinding ? undefined : id,
      projectKey,
      accountId: accountFrom(context),
      via: 'rovo',
    });
  });
