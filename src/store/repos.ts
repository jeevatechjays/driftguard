import { sql } from '@forge/sql';
import type {
  AuditEntry,
  Commitment,
  Decision,
  DecisionStatus,
  Finding,
  FindingStatus,
  ScanSummary,
  Settings,
  SuggestedAction,
} from '../types';
import { hash } from '../util/text';
import { ensureSchema } from './migrations';

/** Thin repository layer over Forge SQL (CLAUDE.md §4: keep it swappable). */

type Row = Record<string, unknown>;

export const nowSql = (d: Date = new Date()): string => d.toISOString().slice(0, 19).replace('T', ' ');
const iso = (v: unknown): string => {
  if (v instanceof Date) return v.toISOString();
  const s = String(v ?? '');
  return s.includes('T') ? s : s.replace(' ', 'T') + (s ? 'Z' : '');
};
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const json = <T>(v: unknown, fallback: T): T => {
  try {
    return v ? (JSON.parse(String(v)) as T) : fallback;
  } catch {
    return fallback;
  }
};

async function query<T extends Row>(q: string, ...params: unknown[]): Promise<T[]> {
  await ensureSchema();
  const stmt = sql.prepare<T>(q);
  const res = params.length ? await stmt.bindParams(...params).execute() : await stmt.execute();
  return (res.rows ?? []) as T[];
}

async function exec(q: string, ...params: unknown[]): Promise<void> {
  await ensureSchema();
  const stmt = sql.prepare(q);
  if (params.length) await stmt.bindParams(...params).execute();
  else await stmt.execute();
}

const placeholders = (n: number): string => new Array(n).fill('?').join(', ');

// ---------------------------------------------------------------- settings

const DEFAULT_SETTINGS: Settings = {
  watchedSpaceKeys: [],
  threshold: 0.7,
  judgeMode: 'heuristic',
  siteUrl: null,
  demoSpaceKey: null,
  scannedProjects: [],
};

export async function getKv<T>(key: string, fallback: T): Promise<T> {
  const rows = await query<{ value: string }>('SELECT value FROM settings WHERE `key` = ?', key);
  return rows[0] ? json<T>(rows[0].value, fallback) : fallback;
}

export async function setKv(key: string, value: unknown): Promise<void> {
  const v = JSON.stringify(value);
  await exec('INSERT INTO settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = ?', key, v, v);
}

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await getKv<Partial<Settings>>('app.settings', {})) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  next.threshold = Math.min(0.99, Math.max(0.5, Number(next.threshold) || DEFAULT_SETTINGS.threshold));
  next.watchedSpaceKeys = [...new Set(next.watchedSpaceKeys.map((k) => k.trim()).filter(Boolean))];
  await setKv('app.settings', next);
  return next;
}

export const getLastScan = (projectKey: string) => getKv<ScanSummary | null>(`scan.${projectKey}`, null);
export const setLastScan = (s: ScanSummary) => setKv(`scan.${s.projectKey}`, s);

// ---------------------------------------------------------------- decisions

const toDecision = (r: Row): Decision => ({
  id: String(r['id']),
  ref: str(r['ref']),
  pageId: String(r['page_id']),
  pageTitle: String(r['page_title']),
  spaceKey: str(r['space_key']),
  pageUrl: str(r['page_url']),
  text: String(r['text']),
  status: String(r['status']) as DecisionStatus,
  sourceType: String(r['source_type']) as Decision['sourceType'],
  keywords: json<string[]>(r['keywords'], []),
  projectKeys: json<string[]>(r['project_keys'], []),
});

export async function listDecisions(filter: { status?: DecisionStatus; spaceKey?: string } = {}): Promise<Decision[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.status) (where.push('status = ?'), params.push(filter.status));
  if (filter.spaceKey) (where.push('space_key = ?'), params.push(filter.spaceKey));
  const rows = await query(
    `SELECT * FROM decisions ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY page_title, ref, id LIMIT 500`,
    ...params,
  );
  return rows.map(toDecision);
}

export async function getDecision(id: string): Promise<Decision | null> {
  const rows = await query('SELECT * FROM decisions WHERE id = ?', id);
  return rows[0] ? toDecision(rows[0]) : null;
}

/** Upsert harvested decisions; keeps a user-set SUPERSEDED status. Removes decisions that vanished from scanned pages. */
export async function syncDecisions(scannedPageIds: string[], decisions: Decision[]): Promise<void> {
  const now = nowSql();
  for (const d of decisions) {
    await exec(
      `INSERT INTO decisions (id, ref, page_id, page_title, space_key, page_url, text, status, source_type, keywords, project_keys, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE ref = VALUES(ref), page_title = VALUES(page_title), space_key = VALUES(space_key),
         page_url = VALUES(page_url), text = VALUES(text), source_type = VALUES(source_type),
         keywords = VALUES(keywords), project_keys = VALUES(project_keys), updated_at = VALUES(updated_at)`,
      d.id, d.ref, d.pageId, d.pageTitle, d.spaceKey, d.pageUrl, d.text, d.sourceType,
      JSON.stringify(d.keywords), JSON.stringify(d.projectKeys), now,
    );
  }
  await removeVanished('decisions', scannedPageIds, decisions.map((d) => d.id));
}

async function removeVanished(table: 'decisions' | 'commitments', pageIds: string[], keepIds: string[]): Promise<void> {
  if (pageIds.length === 0) return;
  const keep = keepIds.length ? `AND id NOT IN (${placeholders(keepIds.length)})` : '';
  await exec(`DELETE FROM ${table} WHERE page_id IN (${placeholders(pageIds.length)}) ${keep}`, ...pageIds, ...keepIds);
}

export async function setDecisionStatus(id: string, status: DecisionStatus): Promise<void> {
  await exec('UPDATE decisions SET status = ?, updated_at = ? WHERE id = ?', status, nowSql(), id);
}

// ---------------------------------------------------------------- commitments

const toCommitment = (r: Row): Commitment => ({
  id: String(r['id']),
  pageId: String(r['page_id']),
  pageTitle: String(r['page_title']),
  spaceKey: str(r['space_key']),
  pageUrl: str(r['page_url']),
  text: String(r['text']),
  task: String(r['task'] ?? r['text']),
  assigneeAccountId: str(r['assignee_account_id']),
  assigneeName: str(r['assignee_name']),
  dueDate: r['due_date'] ? iso(r['due_date']).slice(0, 10) : null,
  state: String(r['state']) as Commitment['state'],
  linkedIssueKey: str(r['linked_issue_key']),
});

export async function listCommitments(): Promise<Commitment[]> {
  return (await query('SELECT * FROM commitments ORDER BY due_date, id LIMIT 1000')).map(toCommitment);
}

export async function getCommitment(id: string): Promise<Commitment | null> {
  const rows = await query('SELECT * FROM commitments WHERE id = ?', id);
  return rows[0] ? toCommitment(rows[0]) : null;
}

export async function syncCommitments(scannedPageIds: string[], items: Commitment[]): Promise<void> {
  const now = nowSql();
  for (const c of items) {
    await exec(
      `INSERT INTO commitments (id, page_id, page_title, space_key, page_url, text, task, assignee_account_id, assignee_name, due_date, state, linked_issue_key, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE page_title = VALUES(page_title), space_key = VALUES(space_key), page_url = VALUES(page_url),
         text = VALUES(text), task = VALUES(task), assignee_account_id = VALUES(assignee_account_id),
         assignee_name = VALUES(assignee_name), due_date = VALUES(due_date), state = VALUES(state),
         linked_issue_key = COALESCE(VALUES(linked_issue_key), linked_issue_key), updated_at = VALUES(updated_at)`,
      c.id, c.pageId, c.pageTitle, c.spaceKey, c.pageUrl, c.text, c.task, c.assigneeAccountId, c.assigneeName,
      c.dueDate, c.state, c.linkedIssueKey, now,
    );
  }
  await removeVanished('commitments', scannedPageIds, items.map((c) => c.id));
}

export async function linkCommitment(id: string, issueKey: string): Promise<void> {
  await exec('UPDATE commitments SET linked_issue_key = ?, updated_at = ? WHERE id = ?', issueKey, nowSql(), id);
}

// ---------------------------------------------------------------- findings

export interface FindingRow extends Finding {
  issueUrl: string | null;
}

const toFinding = (r: Row): FindingRow => ({
  id: String(r['id']),
  type: String(r['type']) as Finding['type'],
  projectKey: String(r['project_key'] ?? ''),
  decisionId: str(r['decision_id']),
  commitmentId: str(r['commitment_id']),
  issueKey: str(r['issue_key']),
  issueUrl: str(r['issue_url']),
  decisionQuote: str(r['decision_quote']),
  issueQuote: str(r['issue_quote']),
  confidence: Number(r['confidence'] ?? 0),
  rationale: String(r['rationale'] ?? ''),
  status: String(r['status']) as FindingStatus,
  suggestedActions: json<SuggestedAction[]>(r['suggested_actions'], []),
  createdAt: iso(r['created_at']),
  resolvedAt: r['resolved_at'] ? iso(r['resolved_at']) : null,
});


export async function listFindings(filter: {
  projectKey?: string;
  issueKey?: string;
  type?: Finding['type'];
  status?: FindingStatus;
  decisionId?: string;
}): Promise<FindingRow[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  for (const [col, val] of [
    ['project_key', filter.projectKey],
    ['issue_key', filter.issueKey],
    ['type', filter.type],
    ['status', filter.status],
    ['decision_id', filter.decisionId],
  ] as const) {
    if (val) (where.push(`${col} = ?`), params.push(val));
  }
  const rows = await query(
    `SELECT * FROM findings ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY status, confidence DESC, created_at DESC LIMIT 500`,
    ...params,
  );
  return rows.map(toFinding);
}

export async function getFinding(id: string): Promise<FindingRow | null> {
  const rows = await query('SELECT * FROM findings WHERE id = ?', id);
  return rows[0] ? toFinding(rows[0]) : null;
}

/**
 * Persist a scan's findings for one project. Existing RESOLVED/DISMISSED findings keep their status;
 * OPEN findings that the scan no longer produces are removed (the drift went away).
 */
export async function syncFindings(projectKey: string, found: FindingRow[]): Promise<void> {
  await upsertFindings(projectKey, found);
  const keep = found.map((f) => f.id);
  await exec(
    `DELETE FROM findings WHERE project_key = ? AND status = 'OPEN' ${keep.length ? `AND id NOT IN (${placeholders(keep.length)})` : ''}`,
    projectKey,
    ...keep,
  );
}

/** Live re-check of one issue (issue panel): same semantics as syncFindings, scoped to the issue's drifts. */
export async function upsertIssueDrifts(projectKey: string, issueKey: string, found: FindingRow[]): Promise<void> {
  await upsertFindings(projectKey, found);
  const keep = found.map((f) => f.id);
  await exec(
    `DELETE FROM findings WHERE issue_key = ? AND type = 'DRIFT' AND status = 'OPEN' ${keep.length ? `AND id NOT IN (${placeholders(keep.length)})` : ''}`,
    issueKey,
    ...keep,
  );
}

async function upsertFindings(projectKey: string, found: FindingRow[]): Promise<void> {
  const now = nowSql();
  for (const f of found) {
    await exec(
      `INSERT INTO findings (id, type, project_key, decision_id, commitment_id, issue_key, issue_url, decision_quote, issue_quote,
         confidence, rationale, status, suggested_actions, created_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, NULL)
       ON DUPLICATE KEY UPDATE decision_quote = VALUES(decision_quote), issue_quote = VALUES(issue_quote),
         issue_url = VALUES(issue_url), confidence = VALUES(confidence), rationale = VALUES(rationale),
         suggested_actions = VALUES(suggested_actions)`,
      f.id, f.type, projectKey, f.decisionId, f.commitmentId, f.issueKey, f.issueUrl, f.decisionQuote, f.issueQuote,
      f.confidence, f.rationale, JSON.stringify(f.suggestedActions), now,
    );
  }
}

export async function setFindingStatus(id: string, status: FindingStatus): Promise<void> {
  await exec(
    'UPDATE findings SET status = ?, resolved_at = ? WHERE id = ?',
    status,
    status === 'OPEN' ? null : nowSql(),
    id,
  );
}

export async function resolveFindingsForDecision(decisionId: string): Promise<void> {
  await exec(
    `UPDATE findings SET status = 'RESOLVED', resolved_at = ? WHERE decision_id = ? AND status = 'OPEN'`,
    nowSql(),
    decisionId,
  );
}

/** Demo reset: forget findings, suppressions and superseded/linked state for the demo content. */
export async function resetDemoState(projectKey: string, demoPageTitles: string[], demoIssueKeys: string[]): Promise<void> {
  await exec('DELETE FROM findings WHERE project_key = ?', projectKey);
  if (demoIssueKeys.length) {
    await exec(`DELETE FROM suppressions WHERE issue_key IN (${placeholders(demoIssueKeys.length)})`, ...demoIssueKeys);
  }
  if (demoPageTitles.length) {
    const ph = placeholders(demoPageTitles.length);
    await exec(`UPDATE decisions SET status = 'ACTIVE' WHERE page_title IN (${ph})`, ...demoPageTitles);
    await exec(`UPDATE commitments SET linked_issue_key = NULL WHERE page_title IN (${ph})`, ...demoPageTitles);
  }
}

// ---------------------------------------------------------------- suppressions

export async function listSuppressions(): Promise<Set<string>> {
  const rows = await query<{ decision_id: string; issue_key: string }>('SELECT decision_id, issue_key FROM suppressions');
  return new Set(rows.map((r) => `${r.decision_id}|${r.issue_key}`));
}

export async function addSuppression(decisionId: string, issueKey: string, by: string): Promise<void> {
  await exec(
    `INSERT INTO suppressions (decision_id, issue_key, created_by, created_at) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE created_by = VALUES(created_by)`,
    decisionId,
    issueKey,
    by,
    nowSql(),
  );
}

// ---------------------------------------------------------------- audit

export async function writeAudit(e: Omit<AuditEntry, 'id' | 'createdAt'>): Promise<AuditEntry> {
  const createdAt = new Date();
  const id = `A-${hash(`${e.action}|${e.findingId}|${createdAt.getTime()}|${Math.random()}`)}`;
  await exec(
    'INSERT INTO audit_log (id, finding_id, action, actor_account_id, payload, result, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    e.findingId,
    e.action,
    e.actorAccountId,
    e.payload,
    e.result,
    nowSql(createdAt),
  );
  return { ...e, id, createdAt: createdAt.toISOString() };
}

export async function listAudit(limit = 50): Promise<AuditEntry[]> {
  const rows = await query(`SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ${Math.min(200, Math.max(1, limit | 0))}`);
  return rows.map((r) => ({
    id: String(r['id']),
    findingId: str(r['finding_id']),
    action: String(r['action']),
    actorAccountId: String(r['actor_account_id']),
    payload: String(r['payload'] ?? ''),
    result: String(r['result']),
    createdAt: iso(r['created_at']),
  }));
}

export async function countResolvedSince(projectKey: string, since: Date): Promise<number> {
  const rows = await query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM findings WHERE project_key = ? AND status IN ('RESOLVED','DISMISSED') AND resolved_at >= ?`,
    projectKey,
    nowSql(since),
  );
  return Number(rows[0]?.n ?? 0);
}
