import { assumeTrustedRoute, route } from '@forge/api';
import type { Commitment, Decision } from '../types';
import { keywords } from '../util/text';
import { extractAdrDecision, extractCommitments, extractDecisionItems, type AdfNode } from './adf';
import { readJson, type Requester } from '../product/client';

export interface Space {
  id: string;
  key: string;
  name: string;
}

interface PageResult {
  id: string;
  title: string;
  spaceId: string;
  body?: { atlas_doc_format?: { value?: string } };
  _links?: { webui?: string };
}

interface PageList {
  results: PageResult[];
  _links?: { next?: string; base?: string };
}

const MAX_PAGES_PER_SPACE = 150;
const MAX_SPACES = 10;

/**
 * Spaces to scan: configured keys, else the global spaces the caller can see (capped).
 * A brand-new site may have no global space at all (only the user's personal space) — then fall
 * back to any current space the caller can see, so a fresh install still works (found in fresh-site test).
 */
export async function resolveSpaces(req: Requester, keys: string[]): Promise<Space[]> {
  type SpaceList = { results: Array<{ id: string; key: string; name: string }> };
  const map = (b: SpaceList) => b.results.map((s) => ({ id: String(s.id), key: s.key, name: s.name }));
  if (keys.length) {
    const res = await req.requestConfluence(route`/wiki/api/v2/spaces?keys=${keys.join(',')}&limit=${MAX_SPACES}`);
    return map(await readJson<SpaceList>(res, 'Confluence spaces'));
  }
  const global = map(
    await readJson<SpaceList>(
      await req.requestConfluence(route`/wiki/api/v2/spaces?type=global&status=current&limit=${MAX_SPACES}`),
      'Confluence spaces',
    ),
  );
  if (global.length) return global;
  return map(
    await readJson<SpaceList>(
      await req.requestConfluence(route`/wiki/api/v2/spaces?status=current&limit=${MAX_SPACES}`),
      'Confluence spaces',
    ),
  );
}

export interface HarvestResult {
  decisions: Decision[];
  commitments: Commitment[];
  pageIds: string[];
  warnings: string[];
}

export async function harvestConfluence(req: Requester, spaces: Space[], siteUrl: string | null): Promise<HarvestResult> {
  const out: HarvestResult = { decisions: [], commitments: [], pageIds: [], warnings: [] };
  for (const space of spaces) {
    try {
      await harvestSpace(req, space, siteUrl, out);
    } catch (e) {
      out.warnings.push(`Skipped space ${space.key}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

async function harvestSpace(req: Requester, space: Space, siteUrl: string | null, out: HarvestResult): Promise<void> {
  let res = await req.requestConfluence(
    route`/wiki/api/v2/pages?space-id=${space.id}&status=current&body-format=atlas_doc_format&limit=50`,
  );
  let seen = 0;
  for (;;) {
    const page = await readJson<PageList>(res, `pages in space ${space.key}`);
    const base = page._links?.base ?? (siteUrl ? `${siteUrl}/wiki` : null);
    for (const p of page.results) {
      seen++;
      out.pageIds.push(String(p.id));
      collectFromPage(p, space, base, out);
    }
    const next = page._links?.next;
    if (!next || seen >= MAX_PAGES_PER_SPACE) break;
    res = await req.requestConfluence(assumeTrustedRoute(next));
  }
}

export function collectFromPage(p: PageResult, space: Space, base: string | null, out: HarvestResult): void {
  const raw = p.body?.atlas_doc_format?.value;
  if (!raw) return;
  let doc: AdfNode;
  try {
    doc = JSON.parse(raw) as AdfNode;
  } catch {
    out.warnings.push(`Could not parse page "${p.title}"`);
    return;
  }
  const pageUrl = base && p._links?.webui ? `${base}${p._links.webui}` : null;
  const ref = { pageId: String(p.id), pageTitle: p.title, spaceKey: space.key, pageUrl };

  let items = extractDecisionItems(doc);
  if (items.length === 0) {
    const adr = extractAdrDecision(doc);
    if (adr) items = [adr];
  }
  for (const d of items) {
    out.decisions.push({
      ...ref,
      id: `${p.id}:${d.localId}`,
      ref: d.ref,
      text: d.text,
      status: 'ACTIVE',
      sourceType: d.sourceType,
      keywords: keywords(d.ref ? d.text.slice(d.text.indexOf(d.ref) + d.ref.length) : d.text),
      projectKeys: [],
    });
  }
  for (const c of extractCommitments(doc)) {
    out.commitments.push({
      ...ref,
      id: `${p.id}:${c.localId}`,
      text: c.text,
      task: c.task,
      assigneeAccountId: c.assigneeAccountId,
      assigneeName: c.assigneeName,
      dueDate: c.dueDate,
      state: c.state,
      linkedIssueKey: c.linkedIssueKey,
    });
  }
}
