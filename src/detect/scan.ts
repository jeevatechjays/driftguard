import type { ScanSummary } from '../types';
import { requester, type Actor } from '../product/client';
import { harvestConfluence, resolveSpaces } from '../harvest/confluence';
import { getSiteUrl, harvestJira } from '../harvest/jira';
import * as repo from '../store/repos';
import { evaluateDrift, evaluateOrphans } from './drift';

/**
 * Full scan for one project: harvest Confluence + Jira → detect → persist.
 * Runs asUser from the dashboard / Rovo, asApp from the nightly trigger (rule 5).
 * Sized for ≤ 10 spaces × 150 pages and ≤ 200 issues so it fits the 25–55 s invocation limits.
 */
export async function runScan(projectKey: string, actor: Actor): Promise<ScanSummary> {
  const started = Date.now();
  const req = requester(actor);
  let settings = await repo.getSettings();

  const siteUrl = settings.siteUrl ?? (await getSiteUrl(req));
  if (siteUrl && siteUrl !== settings.siteUrl) settings = await repo.saveSettings({ siteUrl });

  const spaces = await resolveSpaces(req, settings.watchedSpaceKeys);
  // Always include the demo space (it may be a personal space that the default "global spaces" list skips).
  if (settings.demoSpaceKey && !spaces.some((s) => s.key === settings.demoSpaceKey)) {
    spaces.push(...(await resolveSpaces(req, [settings.demoSpaceKey]).catch(() => [])));
  }
  const harvest = await harvestConfluence(req, spaces, siteUrl);
  await repo.syncDecisions(harvest.pageIds, harvest.decisions);
  await repo.syncCommitments(harvest.pageIds, harvest.commitments);

  const items = await harvestJira(req, projectKey, siteUrl);
  const decisions = await repo.listDecisions({ status: 'ACTIVE' });
  const commitments = await repo.listCommitments();
  const suppressed = await repo.listSuppressions();

  const drifts = evaluateDrift(decisions, items, { threshold: settings.threshold, suppressed });
  const orphans = evaluateOrphans(projectKey, commitments, items);
  await repo.syncFindings(projectKey, [...drifts, ...orphans]);

  if (!settings.scannedProjects.includes(projectKey)) {
    await repo.saveSettings({ scannedProjects: [...settings.scannedProjects, projectKey].slice(-20) });
  }

  const summary: ScanSummary = {
    projectKey,
    at: new Date().toISOString(),
    decisions: decisions.length,
    commitments: commitments.length,
    workItems: items.length,
    drifts: drifts.length,
    orphans: orphans.length,
    pagesScanned: harvest.pageIds.length,
    durationMs: Date.now() - started,
    warnings: [
      ...harvest.warnings,
      ...(spaces.length === 0 ? ['No Confluence spaces found — check DriftGuard settings or Confluence access.'] : []),
    ],
  };
  await repo.setLastScan(summary);
  return summary;
}
