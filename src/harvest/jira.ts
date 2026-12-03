import { route } from '@forge/api';
import type { WorkItem } from '../types';
import { adfToPlainText, type AdfNode } from './adf';
import { JSON_HEADERS, readJson, type Requester } from '../product/client';

const FIELDS = ['summary', 'description', 'labels', 'components', 'assignee', 'status', 'project'];
export const MAX_ISSUES = 200;

interface RawIssue {
  key: string;
  fields: {
    summary?: string;
    description?: AdfNode | null;
    labels?: string[];
    components?: Array<{ name: string }>;
    assignee?: { accountId?: string } | null;
    status?: { name?: string; statusCategory?: { key?: string } };
    project?: { key?: string };
  };
}

export function toWorkItem(raw: RawIssue, siteUrl: string | null): WorkItem {
  const f = raw.fields;
  return {
    key: raw.key,
    projectKey: f.project?.key ?? raw.key.split('-')[0] ?? '',
    summary: f.summary ?? '',
    description: adfToPlainText(f.description ?? null),
    labels: f.labels ?? [],
    components: (f.components ?? []).map((c) => c.name),
    assigneeAccountId: f.assignee?.accountId ?? null,
    status: f.status?.name ?? '',
    url: siteUrl ? `${siteUrl}/browse/${raw.key}` : null,
  };
}

/** Open work items of a project (CLAUDE.md §7.1), newest first, capped at MAX_ISSUES. */
export async function harvestJira(req: Requester, projectKey: string, siteUrl: string | null): Promise<WorkItem[]> {
  if (!/^[A-Z][A-Z0-9_]{0,19}$/.test(projectKey)) throw new Error(`Invalid project key "${projectKey}"`);
  const jql = `project = "${projectKey}" AND statusCategory != Done ORDER BY updated DESC`;
  const items: WorkItem[] = [];
  let nextPageToken: string | undefined;
  do {
    const res = await req.requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ jql, fields: FIELDS, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }),
    });
    const body = await readJson<{ issues: RawIssue[]; nextPageToken?: string; isLast?: boolean }>(res, `work items in ${projectKey}`);
    items.push(...body.issues.map((i) => toWorkItem(i, siteUrl)));
    nextPageToken = body.isLast === false || body.nextPageToken ? body.nextPageToken : undefined;
  } while (nextPageToken && items.length < MAX_ISSUES);
  return items.slice(0, MAX_ISSUES);
}

export async function getWorkItem(req: Requester, issueKey: string, siteUrl: string | null): Promise<WorkItem> {
  const res = await req.requestJira(route`/rest/api/3/issue/${issueKey}?fields=${FIELDS.join(',')}`);
  return toWorkItem(await readJson<RawIssue>(res, `work item ${issueKey}`), siteUrl);
}

/** Site base URL (serverInfo needs no scope). Used to build real links — never let the agent invent them (D6). */
export async function getSiteUrl(req: Requester): Promise<string | null> {
  try {
    const res = await req.requestJira(route`/rest/api/3/serverInfo`);
    const body = await readJson<{ baseUrl?: string }>(res, 'server info');
    return body.baseUrl?.replace(/\/$/, '') ?? null;
  } catch {
    return null;
  }
}
