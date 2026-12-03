import { migrationRunner } from '@forge/sql';

/**
 * Schema from CLAUDE.md §6. Forge SQL is MySQL-compatible (TiDB); keep to plain ANSI/MySQL.
 * Migrations are append-only: never edit a shipped entry, add a new one.
 */
export const MIGRATIONS: ReadonlyArray<readonly [name: string, ddl: string]> = [
  [
    'v001_create_decisions',
    `CREATE TABLE IF NOT EXISTS decisions (
      id VARCHAR(191) PRIMARY KEY,
      page_id VARCHAR(64) NOT NULL,
      page_title VARCHAR(512) NOT NULL,
      space_key VARCHAR(255),
      text TEXT NOT NULL,
      status VARCHAR(32) NOT NULL,
      source_type VARCHAR(32) NOT NULL,
      keywords TEXT,
      project_keys TEXT,
      updated_at DATETIME NOT NULL
    )`,
  ],
  [
    'v002_create_commitments',
    `CREATE TABLE IF NOT EXISTS commitments (
      id VARCHAR(191) PRIMARY KEY,
      page_id VARCHAR(64) NOT NULL,
      page_title VARCHAR(512) NOT NULL,
      text TEXT NOT NULL,
      assignee_account_id VARCHAR(128),
      due_date DATE,
      state VARCHAR(16) NOT NULL,
      linked_issue_key VARCHAR(64),
      updated_at DATETIME NOT NULL
    )`,
  ],
  [
    'v003_create_findings',
    `CREATE TABLE IF NOT EXISTS findings (
      id VARCHAR(191) PRIMARY KEY,
      type VARCHAR(16) NOT NULL,
      decision_id VARCHAR(191),
      commitment_id VARCHAR(191),
      issue_key VARCHAR(64),
      decision_quote TEXT,
      issue_quote TEXT,
      confidence DECIMAL(4,3),
      rationale TEXT,
      status VARCHAR(16) NOT NULL,
      suggested_actions TEXT,
      created_at DATETIME NOT NULL,
      resolved_at DATETIME
    )`,
  ],
  [
    'v004_create_suppressions',
    `CREATE TABLE IF NOT EXISTS suppressions (
      decision_id VARCHAR(191) NOT NULL,
      issue_key VARCHAR(64) NOT NULL,
      created_by VARCHAR(128) NOT NULL,
      created_at DATETIME NOT NULL,
      PRIMARY KEY (decision_id, issue_key)
    )`,
  ],
  [
    'v005_create_audit_log',
    `CREATE TABLE IF NOT EXISTS audit_log (
      id VARCHAR(191) PRIMARY KEY,
      finding_id VARCHAR(191),
      action VARCHAR(64) NOT NULL,
      actor_account_id VARCHAR(128) NOT NULL,
      payload TEXT,
      result VARCHAR(32) NOT NULL,
      created_at DATETIME NOT NULL
    )`,
  ],
  [
    'v006_create_settings',
    `CREATE TABLE IF NOT EXISTS settings (
      \`key\` VARCHAR(191) PRIMARY KEY,
      value TEXT
    )`,
  ],
  // v007+ : columns learned from Phase 0 (D6 — actions must return real URLs, refs are not unique ids).
  ['v007_decisions_ref', `ALTER TABLE decisions ADD COLUMN ref VARCHAR(64)`],
  ['v008_decisions_page_url', `ALTER TABLE decisions ADD COLUMN page_url VARCHAR(1024)`],
  ['v009_commitments_page_url', `ALTER TABLE commitments ADD COLUMN page_url VARCHAR(1024)`],
  ['v010_commitments_task', `ALTER TABLE commitments ADD COLUMN task TEXT`],
  ['v011_commitments_assignee_name', `ALTER TABLE commitments ADD COLUMN assignee_name VARCHAR(255)`],
  ['v012_commitments_space_key', `ALTER TABLE commitments ADD COLUMN space_key VARCHAR(255)`],
  ['v013_findings_project_key', `ALTER TABLE findings ADD COLUMN project_key VARCHAR(64)`],
  ['v014_findings_issue_url', `ALTER TABLE findings ADD COLUMN issue_url VARCHAR(1024)`],
];

/** Applies any pending migrations. migrationRunner records applied names, so this is safe to call repeatedly. */
export async function runMigrations(): Promise<void> {
  let runner = migrationRunner;
  for (const [name, ddl] of MIGRATIONS) {
    runner = runner.enqueue(name, ddl);
  }
  await runner.run();
}

let schemaReady: Promise<void> | undefined;

/**
 * Lazy safety net: the lifecycle trigger is the primary path, but if it has not run yet
 * (e.g. first request right after install) resolvers call this before touching tables.
 */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = runMigrations().catch((err: unknown) => {
      schemaReady = undefined;
      throw err;
    });
  }
  return schemaReady;
}
