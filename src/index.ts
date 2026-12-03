import { runMigrations } from './store/migrations';
import { getSettings } from './store/repos';
import { runScan } from './detect/scan';

export { handler as resolver } from './resolvers';
export {
  listDecisions,
  getDecisionTrail,
  scanForDrift,
  checkAgainstDecisions,
  resolveFinding,
  createCommitmentTicket,
} from './actions';

/**
 * Lifecycle trigger (avi:forge:installed:app / avi:forge:upgraded:app).
 * Applies pending Forge SQL migrations; resolvers also call ensureSchema() as a safety net.
 */
export async function onLifecycle(): Promise<void> {
  try {
    await runMigrations();
    console.log('DriftGuard: migrations applied');
  } catch (err) {
    console.error('DriftGuard: migrations failed', err);
    throw err;
  }
}

/**
 * Nightly scan (scheduledTrigger, interval: day). No user is present, so this is the one place we
 * use asApp (CLAUDE.md rule 5). Only projects someone has scanned from the dashboard are included.
 * Read-only: it refreshes findings, it never writes to Jira or Confluence.
 */
export async function nightlyScan(): Promise<void> {
  const { scannedProjects } = await getSettings();
  for (const projectKey of scannedProjects) {
    try {
      const s = await runScan(projectKey, 'app');
      console.log(`DriftGuard nightly ${projectKey}: ${s.drifts} drifts, ${s.orphans} orphans in ${s.durationMs} ms`);
    } catch (err) {
      console.error(`DriftGuard nightly ${projectKey} failed`, err);
    }
  }
}
