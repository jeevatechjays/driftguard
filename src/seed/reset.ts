import { route } from '@forge/api';
import { JSON_HEADERS, readJson, requester } from '../product/client';
import { deleteDriftGuardComments, deleteDriftGuardLinks, transitionToDone } from '../product/jira-write';
import * as repo from '../store/repos';
import { DEMO_ADR_TITLE, DEMO_LABEL, DEMO_MEETING_TITLE, DEMO_TICKET_LABEL } from './data';

/**
 * "Reset demo": puts the Northwind demo back to its starting state so every demo run shows
 * 3 drifts + 1 orphan. User-confirmed, asUser, and limited to demo content:
 *  - moves open work items DriftGuard created from the demo commitment to Done (never deletes),
 *  - removes DriftGuard's own comments and decision links from the demo work items,
 *  - re-activates demo decisions and clears this project's findings and demo dismissals.
 * Each step is independent: a permission problem on one item is reported, not fatal.
 * The audit log is never deleted; the reset itself is audited.
 */
export async function resetDemo(projectKey: string, accountId: string) {
  const req = requester('user');
  const warnings: string[] = [];
  const attempt = async <T>(what: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      warnings.push(`${what}: ${e instanceof Error ? e.message : String(e)}`);
      return fallback;
    }
  };
  const search = async (jql: string) => {
    const res = await req.requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ jql, fields: ['summary'], maxResults: 50 }),
    });
    return (await readJson<{ issues: Array<{ key: string }> }>(res, 'demo work items')).issues.map((i) => i.key);
  };

  const demoIssues = await search(`project = "${projectKey}" AND labels = "${DEMO_LABEL}"`);
  const demoTickets = await search(
    `project = "${projectKey}" AND labels = "driftguard" AND statusCategory != Done AND (labels = "${DEMO_TICKET_LABEL}" OR summary ~ "\\"partner migration guide\\"")`,
  );

  let comments = 0;
  let links = 0;
  for (const key of demoIssues) {
    comments += await attempt(`comments on ${key}`, () => deleteDriftGuardComments(req, key), 0);
    links += await attempt(`links on ${key}`, () => deleteDriftGuardLinks(req, key), 0);
  }
  const closedTickets: string[] = [];
  for (const key of demoTickets) {
    if (await attempt(`close ${key}`, () => transitionToDone(req, key), false)) closedTickets.push(key);
  }

  await repo.resetDemoState(projectKey, [DEMO_ADR_TITLE, DEMO_MEETING_TITLE], demoIssues);
  await repo.writeAudit({
    findingId: null,
    action: 'RESET_DEMO',
    actorAccountId: accountId,
    payload: JSON.stringify({ projectKey, closedTickets, removedComments: comments, removedLinks: links, warnings }),
    result: warnings.length ? 'PARTIAL' : 'SUCCESS',
  });
  return { closedTickets, removedComments: comments, removedLinks: links, warnings };
}
