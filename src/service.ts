import { route } from '@forge/api';
import type { Commitment, Decision, FindingStatus } from './types';
import { requester, ProductError, type Requester } from './product/client';
import { getSiteUrl, getWorkItem } from './harvest/jira';
import { addComment, addRemoteLink, commitmentIssueDescription, createIssue, driftCommentAdf } from './product/jira-write';
import { evaluateDrift, checkPlan } from './detect/drift';
import { scorePair } from './detect/matcher';
import * as repo from './store/repos';
import type { FindingRow } from './store/repos';
import { DEMO_MEETING_TITLE, DEMO_TICKET_LABEL } from './seed/data';

/**
 * Shared operations behind the UI resolvers AND the Rovo actions, so both surfaces behave
 * identically. Every product call here is asUser (CLAUDE.md rule 5); every write is preceded by an
 * explicit human approval at the surface (rule 4) and followed by an audit_log entry (rule 7).
 */

const user = (): Requester => requester('user');

// ------------------------------------------------------------------ permission filter

/** Pages the current user can open. Content from other pages is redacted (quality bar §13). */
async function visiblePages(pageIds: string[]): Promise<Set<string>> {
  const req = user();
  const visible = new Set<string>();
  await Promise.all(
    [...new Set(pageIds)].slice(0, 40).map(async (id) => {
      try {
        const res = await req.requestConfluence(route`/wiki/api/v2/pages/${id}`);
        if (res.ok) visible.add(id);
      } catch {
        /* treat as not visible */
      }
    }),
  );
  return visible;
}

export const NO_ACCESS = "You don't have access to the source page.";

export interface DecisionView {
  id: string;
  ref: string | null;
  text: string;
  status: string;
  pageTitle: string;
  pageUrl: string | null;
  spaceKey: string | null;
  accessible: boolean;
}

const decisionView = (d: Decision, accessible: boolean): DecisionView => ({
  id: d.id,
  ref: d.ref,
  text: accessible ? d.text : NO_ACCESS,
  status: d.status,
  pageTitle: accessible ? d.pageTitle : 'Restricted page',
  pageUrl: accessible ? d.pageUrl : null,
  spaceKey: d.spaceKey,
  accessible,
});

export interface FindingView extends FindingRow {
  decision: DecisionView | null;
  commitment: (Omit<Commitment, 'text'> & { text: string; accessible: boolean }) | null;
}

async function hydrate(findings: FindingRow[]): Promise<FindingView[]> {
  const decisions = new Map((await repo.listDecisions()).map((d) => [d.id, d]));
  const commitments = new Map((await repo.listCommitments()).map((c) => [c.id, c]));
  const pageIds = findings.flatMap((f) => [
    f.decisionId ? decisions.get(f.decisionId)?.pageId : undefined,
    f.commitmentId ? commitments.get(f.commitmentId)?.pageId : undefined,
  ]).filter((x): x is string => !!x);
  const visible = await visiblePages(pageIds);
  return findings.map((f) => {
    const d = f.decisionId ? decisions.get(f.decisionId) : undefined;
    const c = f.commitmentId ? commitments.get(f.commitmentId) : undefined;
    const dOk = d ? visible.has(d.pageId) : false;
    const cOk = c ? visible.has(c.pageId) : false;
    return {
      ...f,
      decisionQuote: d && !dOk ? NO_ACCESS : f.decisionQuote,
      issueQuote: c && !cOk ? NO_ACCESS : f.issueQuote,
      decision: d ? decisionView(d, dOk) : null,
      commitment: c ? { ...c, text: cOk ? c.text : NO_ACCESS, pageUrl: cOk ? c.pageUrl : null, accessible: cOk } : null,
    };
  });
}

// ------------------------------------------------------------------ reads

export async function dashboard(projectKey: string) {
  const [findings, decisions, audit, lastScan, settings] = await Promise.all([
    repo.listFindings({ projectKey }),
    repo.listDecisions(),
    repo.listAudit(40),
    repo.getLastScan(projectKey),
    repo.getSettings(),
  ]);
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const views = await hydrate(findings);
  const visible = await visiblePages(decisions.map((d) => d.pageId));
  return {
    projectKey,
    stats: {
      decisions: decisions.filter((d) => d.status === 'ACTIVE').length,
      workItems: lastScan?.workItems ?? 0,
      openDrifts: findings.filter((f) => f.type === 'DRIFT' && f.status === 'OPEN').length,
      orphans: findings.filter((f) => f.type === 'ORPHAN' && f.status === 'OPEN').length,
      resolvedThisWeek: await repo.countResolvedSince(projectKey, weekAgo),
    },
    drifts: views.filter((f) => f.type === 'DRIFT'),
    orphans: views.filter((f) => f.type === 'ORPHAN'),
    decisions: decisions.map((d) => decisionView(d, visible.has(d.pageId))),
    audit: audit.filter((a) => !a.payload || a.payload.includes(`"projectKey":"${projectKey}"`) || !a.payload.includes('"projectKey"')),
    lastScan,
    settings,
  };
}

/**
 * Issue panel: live re-check of this one work item against stored decisions (so edits show up
 * without a full scan), merged with stored statuses (dismissed / resolved stay that way).
 */
export async function issueView(issueKey: string) {
  const settings = await repo.getSettings();
  const siteUrl = settings.siteUrl ?? (await getSiteUrl(user()));
  const item = await getWorkItem(user(), issueKey, siteUrl);
  const decisions = await repo.listDecisions({ status: 'ACTIVE' });
  const suppressed = await repo.listSuppressions();
  const live = evaluateDrift(decisions, [item], { threshold: settings.threshold, suppressed });
  await repo.upsertIssueDrifts(item.projectKey, issueKey, live);

  const findings = (await repo.listFindings({ issueKey })).filter((f) => f.type === 'DRIFT');
  const views = await hydrate(findings);
  const governedBy = decisions
    .map((d) => ({ d, ...scorePair(d, item) }))
    .filter((x) => x.score >= 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const visible = await visiblePages(governedBy.map((g) => g.d.pageId));
  return {
    issueKey,
    open: views.filter((f) => f.status === 'OPEN'),
    closed: views.filter((f) => f.status !== 'OPEN'),
    governedBy: governedBy.map((g) => ({ decision: decisionView(g.d, visible.has(g.d.pageId)), score: g.score, reasons: g.reasons })),
  };
}

export async function decisionTrail(issueKey: string) {
  const v = await issueView(issueKey);
  return {
    issueKey,
    openConflicts: v.open.map(findingForAgent),
    governingDecisions: v.governedBy.map((g) => ({
      decisionRef: g.decision.ref,
      decision: g.decision.text,
      pageTitle: g.decision.pageTitle,
      pageUrl: g.decision.pageUrl,
      matchScore: g.score,
      why: g.reasons,
    })),
    resolvedOrDismissed: v.closed.map((f) => ({ findingId: f.id, status: f.status, decisionRef: f.decision?.ref ?? null })),
  };
}

export function findingForAgent(f: FindingView) {
  return {
    findingId: f.id,
    type: f.type,
    status: f.status,
    confidence: f.confidence,
    issueKey: f.issueKey,
    issueUrl: f.issueUrl,
    decisionRef: f.decision?.ref ?? null,
    decisionPageTitle: f.decision?.pageTitle ?? f.commitment?.pageTitle ?? null,
    decisionPageUrl: f.decision?.pageUrl ?? null,
    decisionQuote: f.decisionQuote,
    issueQuote: f.issueQuote,
    commitment: f.commitment
      ? { text: f.commitment.text, dueDate: f.commitment.dueDate, ownerAccountId: f.commitment.assigneeAccountId, pageUrl: f.commitment.pageUrl }
      : null,
    rationale: f.rationale,
    allowedActions: f.suggestedActions,
  };
}

export async function findingsForProject(projectKey: string, type?: 'DRIFT' | 'ORPHAN') {
  return (await hydrate(await repo.listFindings({ projectKey, type, status: 'OPEN' }))).map(findingForAgent);
}

export async function planCheck(planText: string) {
  const decisions = await repo.listDecisions({ status: 'ACTIVE' });
  const visible = await visiblePages(decisions.map((d) => d.pageId));
  const allowed = decisions.filter((d) => visible.has(d.pageId));
  const { conflicts, related } = checkPlan(allowed, planText);
  return {
    plan: planText,
    verdict: conflicts.length ? 'CONFLICTS_FOUND' : 'NO_CONFLICTS_FOUND',
    conflicts: conflicts.map((c) => ({
      decisionRef: c.decision.ref,
      decisionQuote: c.decisionQuote,
      planQuote: c.planQuote,
      confidence: c.confidence,
      rationale: c.rationale,
      pageTitle: c.decision.pageTitle,
      pageUrl: c.decision.pageUrl,
    })),
    relatedDecisionsToConsider: related.slice(0, 5).map((r) => ({
      decisionRef: r.decision.ref,
      decision: r.decision.text,
      pageTitle: r.decision.pageTitle,
      pageUrl: r.decision.pageUrl,
      why: r.reasons,
    })),
    decisionsChecked: allowed.length,
  };
}

/** Confluence byline: decisions on this page and the open drifts against them (any project). */
export async function pageView(pageId: string) {
  const visible = await visiblePages([pageId]);
  if (!visible.has(pageId)) return { accessible: false, decisions: [], openDrifts: 0, commitments: 0 };
  const decisions = (await repo.listDecisions()).filter((d) => d.pageId === pageId);
  const out = [];
  let openDrifts = 0;
  for (const d of decisions) {
    const findings = (await repo.listFindings({ decisionId: d.id, status: 'OPEN' })).filter((f) => f.type === 'DRIFT');
    openDrifts += findings.length;
    out.push({ ...decisionView(d, true), openDrifts: findings.map((f) => ({ issueKey: f.issueKey, issueUrl: f.issueUrl, confidence: f.confidence, issueQuote: f.issueQuote })) });
  }
  const commitments = (await repo.listCommitments()).filter((c) => c.pageId === pageId && c.state === 'TODO');
  return { accessible: true, decisions: out, openDrifts, commitments: commitments.length };
}

/** A UI surface may only act on findings in its own project (and its own issue, for the panel). */
export async function findingScopeCheck(findingId: string, projectKey: string, issueKey: string | null): Promise<string> {
  const f = await repo.getFinding(findingId);
  if (!f || f.projectKey !== projectKey || (issueKey && f.issueKey !== issueKey)) {
    throw new Error('That finding does not belong to this project.');
  }
  return f.id;
}

// ------------------------------------------------------------------ writes (approval already given)

export type ResolveAction = 'COMMENT' | 'LINK' | 'MARK_SUPERSEDED' | 'DISMISS';

export async function resolveFinding(args: { findingId: string; action: ResolveAction; note?: string; accountId: string; via: 'ui' | 'rovo' }) {
  const f = await repo.getFinding(args.findingId);
  if (!f) throw new Error(`Finding ${args.findingId} not found. Run a scan first.`);
  const d = f.decisionId ? await repo.getDecision(f.decisionId) : null;
  const payload: Record<string, unknown> = { projectKey: f.projectKey, issueKey: f.issueKey, decisionId: f.decisionId, decisionRef: d?.ref, note: args.note, via: args.via };
  let nextStatus: FindingStatus | null = null;
  let message = '';

  try {
    const req = user();
    switch (args.action) {
      case 'COMMENT': {
        if (f.type !== 'DRIFT' || !f.issueKey || !d) throw new Error('Comment applies to drift findings only.');
        const c = await addComment(req, f.issueKey, driftCommentAdf({
          decisionRef: d.ref, decisionQuote: f.decisionQuote ?? d.text, issueQuote: f.issueQuote ?? '',
          rationale: f.rationale, pageTitle: d.pageTitle, pageUrl: d.pageUrl, note: args.note,
        }));
        payload['commentId'] = c.id;
        nextStatus = 'RESOLVED';
        message = `Comment added to ${f.issueKey}.`;
        break;
      }
      case 'LINK': {
        if (!f.issueKey || !d?.pageUrl) throw new Error('This finding has no decision page link to add.');
        const l = await addRemoteLink(req, f.issueKey, d.pageUrl, `Decision ${d.ref ?? ''} — ${d.pageTitle}`.trim());
        payload['remoteLinkId'] = l.id;
        message = `Linked ${f.issueKey} to "${d.pageTitle}".`;
        break;
      }
      case 'MARK_SUPERSEDED': {
        if (!d) throw new Error('This finding has no decision.');
        await repo.setDecisionStatus(d.id, 'SUPERSEDED');
        await repo.resolveFindingsForDecision(d.id);
        message = `${d.ref ?? 'Decision'} marked superseded; its open findings were resolved.`;
        break;
      }
      case 'DISMISS': {
        if (f.decisionId && f.issueKey) await repo.addSuppression(f.decisionId, f.issueKey, args.accountId);
        nextStatus = 'DISMISSED';
        message = 'Dismissed — this pair will not be flagged again.';
        break;
      }
    }
    if (nextStatus) await repo.setFindingStatus(f.id, nextStatus);
    const audit = await repo.writeAudit({ findingId: f.id, action: args.action, actorAccountId: args.accountId, payload: JSON.stringify(payload), result: 'SUCCESS' });
    return { ok: true as const, message, auditId: audit.id, findingId: f.id };
  } catch (e) {
    const err = e instanceof ProductError ? e.message : e instanceof Error ? e.message : String(e);
    await repo.writeAudit({ findingId: f.id, action: args.action, actorAccountId: args.accountId, payload: JSON.stringify(payload), result: `FAILED: ${err}`.slice(0, 250) });
    throw new Error(err);
  }
}

const ticketSummary = (task: string): string => {
  const s = task.replace(/\s+(?:by|before|until|due)\s*$/i, '').replace(/\s+/g, ' ').trim();
  return s ? s[0]!.toUpperCase() + s.slice(1) : 'Follow up on meeting commitment';
};

export async function createCommitmentTicket(args: { findingId?: string; commitmentId?: string; projectKey: string; accountId: string; via: 'ui' | 'rovo' }) {
  let finding = args.findingId ? await repo.getFinding(args.findingId) : null;
  const commitmentId = finding?.commitmentId ?? args.commitmentId;
  if (!commitmentId) throw new Error('Provide an orphaned commitment (findingId or commitmentId).');
  const c = await repo.getCommitment(commitmentId);
  if (!c) throw new Error(`Commitment ${commitmentId} not found. Run a scan first.`);
  if (c.linkedIssueKey) throw new Error(`This commitment is already tracked by ${c.linkedIssueKey}.`);
  if (!finding) finding = (await repo.listFindings({ projectKey: args.projectKey, type: 'ORPHAN' })).find((f) => f.commitmentId === c.id) ?? null;
  const payload: Record<string, unknown> = { projectKey: args.projectKey, commitmentId: c.id, via: args.via };
  try {
    const created = await createIssue(user(), {
      projectKey: args.projectKey,
      summary: ticketSummary(c.task || c.text),
      description: commitmentIssueDescription({ text: c.text, pageTitle: c.pageTitle, pageUrl: c.pageUrl, dueDate: c.dueDate }),
      labels: c.pageTitle === DEMO_MEETING_TITLE ? ['driftguard', DEMO_TICKET_LABEL] : ['driftguard'],
      assigneeAccountId: c.assigneeAccountId,
      dueDate: c.dueDate,
    });
    await repo.linkCommitment(c.id, created.key);
    if (finding) await repo.setFindingStatus(finding.id, 'RESOLVED');
    payload['issueKey'] = created.key;
    const audit = await repo.writeAudit({ findingId: finding?.id ?? null, action: 'CREATE_TICKET', actorAccountId: args.accountId, payload: JSON.stringify(payload), result: 'SUCCESS' });
    const siteUrl = (await repo.getSettings()).siteUrl;
    return { ok: true as const, issueKey: created.key, issueUrl: siteUrl ? `${siteUrl}/browse/${created.key}` : null, auditId: audit.id, message: `Created ${created.key}.` };
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    await repo.writeAudit({ findingId: finding?.id ?? null, action: 'CREATE_TICKET', actorAccountId: args.accountId, payload: JSON.stringify(payload), result: `FAILED: ${err}`.slice(0, 250) });
    throw new Error(err);
  }
}

export async function updateSettings(patch: { watchedSpaceKeys?: string[]; threshold?: number }, accountId: string) {
  const next = await repo.saveSettings(patch);
  await repo.writeAudit({ findingId: null, action: 'SETTINGS', actorAccountId: accountId, payload: JSON.stringify(patch), result: 'SUCCESS' });
  return next;
}
