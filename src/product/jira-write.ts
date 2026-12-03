import { route } from '@forge/api';
import type { AdfNode } from '../harvest/adf';
import { JSON_HEADERS, readJson, type Requester } from './client';

/** All Jira writes. Callers must have an explicit human approval before calling (CLAUDE.md rule 4). */

const p = (...content: AdfNode[]): AdfNode => ({ type: 'paragraph', content });
const t = (text: string, marks?: unknown[]): AdfNode => ({ type: 'text', text, ...(marks ? { marks } : {}) } as AdfNode);
const link = (text: string, href: string): AdfNode => t(text, [{ type: 'link', attrs: { href } }]);
const quote = (text: string): AdfNode => ({ type: 'blockquote', content: [p(t(text))] });

export function driftCommentAdf(args: {
  decisionRef: string | null;
  decisionQuote: string;
  issueQuote: string;
  rationale: string;
  pageTitle: string;
  pageUrl: string | null;
  note?: string;
}): AdfNode {
  const label = args.decisionRef ? `${args.decisionRef} (${args.pageTitle})` : args.pageTitle;
  return {
    type: 'doc',
    version: 1,
    content: [
      p(t('⚠️ DriftGuard: this work item may conflict with a recorded decision.', [{ type: 'strong' }])),
      p(t('Decision: '), args.pageUrl ? link(label, args.pageUrl) : t(label)),
      quote(args.decisionQuote),
      p(t('This work item says:')),
      quote(args.issueQuote),
      p(t(args.rationale)),
      ...(args.note ? [p(t(`Note: ${args.note}`))] : []),
    ],
  } as unknown as AdfNode;
}

export async function addComment(req: Requester, issueKey: string, body: AdfNode): Promise<{ id: string }> {
  const res = await req.requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ body }),
  });
  return readJson<{ id: string }>(res, `comment on ${issueKey}`);
}

export async function addRemoteLink(req: Requester, issueKey: string, url: string, title: string): Promise<{ id: number }> {
  const res = await req.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      globalId: `driftguard:${url}`,
      application: { type: 'com.atlassian.confluence', name: 'Confluence' },
      relationship: 'governed by decision',
      object: { url, title },
    }),
  });
  return readJson<{ id: number }>(res, `link on ${issueKey}`);
}

async function pickIssueTypeId(req: Requester, projectKey: string): Promise<string> {
  const res = await req.requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const body = await readJson<{ issueTypes?: Array<{ id: string; name: string; subtask?: boolean }>; values?: Array<{ id: string; name: string; subtask?: boolean }> }>(
    res,
    `issue types for ${projectKey}`,
  );
  const types = (body.issueTypes ?? body.values ?? []).filter((x) => !x.subtask);
  const chosen = types.find((x) => x.name === 'Task') ?? types.find((x) => x.name === 'Story') ?? types[0];
  if (!chosen) throw new Error(`No issue type available in ${projectKey}`);
  return chosen.id;
}

export async function createIssue(
  req: Requester,
  args: { projectKey: string; summary: string; description: AdfNode; labels?: string[]; assigneeAccountId?: string | null; dueDate?: string | null },
): Promise<{ key: string }> {
  const issuetype = { id: await pickIssueTypeId(req, args.projectKey) };
  const fields: Record<string, unknown> = {
    project: { key: args.projectKey },
    issuetype,
    summary: args.summary.slice(0, 250),
    description: args.description,
    ...(args.labels?.length ? { labels: args.labels } : {}),
    ...(args.assigneeAccountId ? { assignee: { accountId: args.assigneeAccountId } } : {}),
    ...(args.dueDate ? { duedate: args.dueDate } : {}),
  };
  const post = (f: Record<string, unknown>) =>
    req.requestJira(route`/rest/api/3/issue`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ fields: f }) });

  let res = await post(fields);
  if (res.status === 400) {
    // Assignee or due date not on this project's screens — retry with the minimum.
    const { assignee: _a, duedate: _d, ...rest } = fields;
    res = await post(rest);
  }
  return readJson<{ key: string }>(res, `new work item in ${args.projectKey}`);
}

// ---------------------------------------------------------------- demo reset helpers (user-confirmed, demo data only)

/**
 * Moves a work item to a Done-category status (non-destructive; needs only "Transition issues",
 * not "Delete issues", which new projects don't grant by default). Returns false if it is already done
 * or no Done transition is available.
 */
export async function transitionToDone(req: Requester, issueKey: string): Promise<boolean> {
  const res = await req.requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
  const body = await readJson<{ transitions: Array<{ id: string; to?: { statusCategory?: { key?: string } } }> }>(res, `transitions for ${issueKey}`);
  const done = body.transitions.find((t) => t.to?.statusCategory?.key === 'done');
  if (!done) return false;
  const post = await req.requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ transition: { id: done.id } }),
  });
  await readJson<void>(post, `close ${issueKey}`);
  return true;
}

/** Removes comments DriftGuard posted (recognised by their fixed first line). Returns how many were removed. */
export async function deleteDriftGuardComments(req: Requester, issueKey: string): Promise<number> {
  const res = await req.requestJira(route`/rest/api/3/issue/${issueKey}/comment?maxResults=100`);
  const body = await readJson<{ comments: Array<{ id: string; body?: unknown }> }>(res, `comments on ${issueKey}`);
  let n = 0;
  for (const c of body.comments) {
    if (!JSON.stringify(c.body ?? '').includes('DriftGuard: this work item may conflict')) continue;
    const del = await req.requestJira(route`/rest/api/3/issue/${issueKey}/comment/${c.id}`, { method: 'DELETE' });
    await readJson<void>(del, `delete comment on ${issueKey}`);
    n++;
  }
  return n;
}

/** Removes remote links DriftGuard added (globalId prefix "driftguard:"). */
export async function deleteDriftGuardLinks(req: Requester, issueKey: string): Promise<number> {
  const res = await req.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`);
  const links = await readJson<Array<{ id: number; globalId?: string }>>(res, `links on ${issueKey}`);
  let n = 0;
  for (const l of links) {
    if (!l.globalId?.startsWith('driftguard:')) continue;
    const del = await req.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink/${String(l.id)}`, { method: 'DELETE' });
    await readJson<void>(del, `delete link on ${issueKey}`);
    n++;
  }
  return n;
}

export function commitmentIssueDescription(args: { text: string; pageTitle: string; pageUrl: string | null; dueDate: string | null }): AdfNode {
  return {
    type: 'doc',
    version: 1,
    content: [
      p(t('Created by DriftGuard from a meeting-note commitment that had no tracked work item.')),
      quote(args.text),
      p(t('Source: '), args.pageUrl ? link(args.pageTitle, args.pageUrl) : t(args.pageTitle)),
      ...(args.dueDate ? [p(t(`Committed due date: ${args.dueDate}`))] : []),
    ],
  } as unknown as AdfNode;
}
