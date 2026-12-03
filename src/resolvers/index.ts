import Resolver from '@forge/resolver';
import * as svc from '../service';
import { runScan } from '../detect/scan';
import { seedNorthwind } from '../seed/northwind';
import { resetDemo } from '../seed/reset';

/**
 * UI resolvers (issue panel, project page, Confluence byline). Project and issue keys come from the
 * trusted invocation context — never from the payload — so a page can only act on where it is shown.
 */

interface Ctx {
  accountId?: string;
  extension?: { project?: { key?: string }; issue?: { key?: string }; content?: { id?: string } };
}

const ctxOf = (context: unknown): Ctx => (context ?? {}) as Ctx;
const projectKeyOf = (c: Ctx): string => {
  const k = c.extension?.project?.key ?? c.extension?.issue?.key?.split('-')[0];
  if (!k) throw new Error('Open DriftGuard from a Jira project.');
  return k;
};
const issueKeyOf = (c: Ctx): string => {
  const k = c.extension?.issue?.key;
  if (!k) throw new Error('Open DriftGuard from a Jira work item.');
  return k;
};
const accountOf = (c: Ctx): string => {
  if (!c.accountId) throw new Error('You need to be logged in.');
  return c.accountId;
};

/** Uniform envelope so the UI can show friendly errors instead of a crashed panel. */
async function safe<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    console.error('DriftGuard resolver error', e);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

const resolver = new Resolver();

resolver.define('dashboard.get', ({ context }) => safe(() => svc.dashboard(projectKeyOf(ctxOf(context)))));

resolver.define('dashboard.scan', ({ context }) => safe(() => runScan(projectKeyOf(ctxOf(context)), 'user')));

resolver.define('dashboard.seed', ({ context }) =>
  safe(async () => {
    const c = ctxOf(context);
    const projectKey = projectKeyOf(c);
    const seeded = await seedNorthwind(projectKey, accountOf(c));
    const scan = await runScan(projectKey, 'user');
    return { seeded, scan };
  }),
);

/** Reset the Northwind demo to its starting state (user-confirmed). */
resolver.define('dashboard.resetDemo', ({ payload, context }) =>
  safe(async () => {
    if ((payload as { confirmed?: boolean } | undefined)?.confirmed !== true) throw new Error('Confirmation required.');
    const c = ctxOf(context);
    const projectKey = projectKeyOf(c);
    const reset = await resetDemo(projectKey, accountOf(c));
    const seeded = await seedNorthwind(projectKey, accountOf(c));
    const scan = await runScan(projectKey, 'user');
    return { reset, seeded, scan };
  }),
);

resolver.define('settings.save', ({ payload, context }) =>
  safe(() => {
    const p = (payload ?? {}) as { watchedSpaceKeys?: unknown; threshold?: unknown };
    const keys = typeof p.watchedSpaceKeys === 'string' ? p.watchedSpaceKeys.split(',') : [];
    return svc.updateSettings(
      { watchedSpaceKeys: keys.map((k) => k.trim().toUpperCase()).filter((k) => /^[A-Z0-9~_]+$/i.test(k)), threshold: Number(p.threshold) },
      accountOf(ctxOf(context)),
    );
  }),
);

resolver.define('issue.get', ({ context }) => safe(() => svc.issueView(issueKeyOf(ctxOf(context)))));

const ACTIONS = new Set(['COMMENT', 'LINK', 'MARK_SUPERSEDED', 'DISMISS']);

/** Called only after the user confirmed in a modal (rule 4). */
resolver.define('finding.resolve', ({ payload, context }) =>
  safe(async () => {
    const p = (payload ?? {}) as { findingId?: string; action?: string; note?: string; confirmed?: boolean };
    if (p.confirmed !== true) throw new Error('Confirmation required.');
    if (!p.findingId || !p.action || !ACTIONS.has(p.action)) throw new Error('Unknown action.');
    const c = ctxOf(context);
    const scope = c.extension?.issue?.key ?? null;
    const f = await svc.findingScopeCheck(p.findingId, projectKeyOf(c), scope);
    return svc.resolveFinding({ findingId: f, action: p.action as svc.ResolveAction, note: p.note?.slice(0, 500), accountId: accountOf(c), via: 'ui' });
  }),
);

resolver.define('commitment.ticket', ({ payload, context }) =>
  safe(async () => {
    const p = (payload ?? {}) as { findingId?: string; confirmed?: boolean };
    if (p.confirmed !== true) throw new Error('Confirmation required.');
    if (!p.findingId) throw new Error('Missing finding.');
    const c = ctxOf(context);
    const projectKey = projectKeyOf(c);
    await svc.findingScopeCheck(p.findingId, projectKey, null);
    return svc.createCommitmentTicket({ findingId: p.findingId, projectKey, accountId: accountOf(c), via: 'ui' });
  }),
);

resolver.define('byline.get', ({ context }) =>
  safe(async () => {
    const pageId = ctxOf(context).extension?.content?.id;
    if (!pageId) throw new Error('Open DriftGuard from a Confluence page.');
    return svc.pageView(String(pageId));
  }),
);

export const handler = resolver.getDefinitions();
