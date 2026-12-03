import { route } from '@forge/api';
import type { AdfNode } from '../harvest/adf';
import { adrDoc, issueDescription, meetingDoc, parentDoc } from './docs';
import { JSON_HEADERS, readJson, requester } from '../product/client';
import { resolveSpaces, type Space } from '../harvest/confluence';
import { getSiteUrl } from '../harvest/jira';
import { createIssue } from '../product/jira-write';
import * as repo from '../store/repos';
import {
  DEMO_ADR_TITLE, DEMO_ISSUES, DEMO_LABEL, DEMO_MEETING_TITLE, DEMO_PARENT_TITLE,
} from './data';

/**
 * "Load demo data" (CLAUDE.md §10, decision D1).
 * Runs asUser — the person clicking the button — so it can only create what they are allowed to,
 * in the project they are looking at and an existing Confluence space. Idempotent: issues are
 * found by label, pages by title, so clicking twice creates nothing new.
 */

export interface SeedResult {
  projectKey: string;
  spaceKey: string;
  spaceName: string;
  issues: Array<{ key: string; summary: string; created: boolean }>;
  pages: Array<{ title: string; url: string | null; created: boolean }>;
  warnings: string[];
}

export async function seedNorthwind(projectKey: string, accountId: string): Promise<SeedResult> {
  const req = requester('user');
  const settings = await repo.getSettings();
  const siteUrl = settings.siteUrl ?? (await getSiteUrl(req));
  if (siteUrl && siteUrl !== settings.siteUrl) await repo.saveSettings({ siteUrl });
  const warnings: string[] = [];

  // 1) Jira issues ---------------------------------------------------------------------
  const existing = await findDemoIssues(projectKey);
  const issues: SeedResult['issues'] = [];
  const keyBySeed = new Map<string, string>();
  for (const d of DEMO_ISSUES) {
    const found = existing.get(d.id);
    if (found) {
      keyBySeed.set(d.id, found);
      issues.push({ key: found, summary: d.summary, created: false });
      continue;
    }
    const created = await createIssue(req, {
      projectKey,
      summary: d.summary,
      description: issueDescription(d.description),
      labels: [DEMO_LABEL, `dg-${d.id}`],
      assigneeAccountId: d.assignToMe ? accountId : null,
    });
    keyBySeed.set(d.id, created.key);
    issues.push({ key: created.key, summary: d.summary, created: true });
  }

  // 2) Confluence pages ------------------------------------------------------------------
  const space = await pickSpace(settings.demoSpaceKey);
  const pages: SeedResult['pages'] = [];
  const parent = await ensurePage(space, DEMO_PARENT_TITLE, null, parentDoc(), pages);
  await ensurePage(space, DEMO_ADR_TITLE, parent, adrDoc(), pages);
  await ensurePage(space, DEMO_MEETING_TITLE, parent, meetingDoc(accountId, (id) => (siteUrl ? `${siteUrl}/browse/${keyBySeed.get(id)}` : null)), pages);

  // 3) Make sure the scan will read that space --------------------------------------------
  const watched = settings.watchedSpaceKeys;
  await repo.saveSettings({
    demoSpaceKey: space.key,
    ...(watched.length && !watched.includes(space.key) ? { watchedSpaceKeys: [...watched, space.key] } : {}),
  });
  if (!siteUrl) warnings.push('Could not determine the site URL; issue smart-links in the meeting notes were skipped.');

  await repo.writeAudit({
    findingId: null,
    action: 'LOAD_DEMO_DATA',
    actorAccountId: accountId,
    payload: JSON.stringify({ projectKey, spaceKey: space.key, created: issues.filter((i) => i.created).map((i) => i.key) }),
    result: 'SUCCESS',
  });
  return { projectKey, spaceKey: space.key, spaceName: space.name, issues, pages, warnings };
}

async function findDemoIssues(projectKey: string): Promise<Map<string, string>> {
  const res = await requester('user').requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ jql: `project = "${projectKey}" AND labels = "${DEMO_LABEL}"`, fields: ['labels'], maxResults: 50 }),
  });
  const body = await readJson<{ issues: Array<{ key: string; fields: { labels?: string[] } }> }>(res, 'demo issues');
  const out = new Map<string, string>();
  for (const i of body.issues) {
    const seed = (i.fields.labels ?? []).find((l) => l.startsWith('dg-'))?.slice(3);
    if (seed) out.set(seed, i.key);
  }
  return out;
}

async function pickSpace(preferredKey: string | null): Promise<Space> {
  const req = requester('user');
  if (preferredKey) {
    const [s] = await resolveSpaces(req, [preferredKey]);
    if (s) return s;
  }
  const [first] = await resolveSpaces(req, []);
  if (!first) throw new Error('No Confluence space found that you can access. Create a space first, then try again.');
  return first;
}

async function ensurePage(space: Space, title: string, parentId: string | null, doc: AdfNode, out: SeedResult['pages']): Promise<string> {
  const req = requester('user');
  const res = await req.requestConfluence(route`/wiki/api/v2/pages?space-id=${space.id}&title=${title}&status=current&limit=1`);
  const found = await readJson<{ results: Array<{ id: string; _links?: { webui?: string } }>; _links?: { base?: string } }>(res, `page "${title}"`);
  const hit = found.results[0];
  if (hit) {
    out.push({ title, url: found._links?.base && hit._links?.webui ? found._links.base + hit._links.webui : null, created: false });
    return String(hit.id);
  }
  const create = await req.requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      spaceId: space.id,
      status: 'current',
      title,
      ...(parentId ? { parentId } : {}),
      body: { representation: 'atlas_doc_format', value: JSON.stringify(doc) },
    }),
  });
  const page = await readJson<{ id: string; _links?: { webui?: string; base?: string } }>(create, `create page "${title}"`);
  out.push({ title, url: page._links?.base && page._links.webui ? page._links.base + page._links.webui : null, created: true });
  return String(page.id);
}

