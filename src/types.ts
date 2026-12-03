export type DecisionStatus = 'ACTIVE' | 'SUPERSEDED';
export type SourceType = 'DECISION_ITEM' | 'ADR_PAGE';

export interface PageRef {
  pageId: string;
  pageTitle: string;
  spaceKey: string | null;
  pageUrl: string | null;
}

export interface Decision extends PageRef {
  id: string; // stable: `${pageId}:${localId}`
  ref: string | null; // human label from text, e.g. "DEC-07"
  text: string; // exact decision sentence
  status: DecisionStatus;
  sourceType: SourceType;
  keywords: string[];
  projectKeys: string[];
}

export type CommitmentState = 'TODO' | 'DONE';

export interface Commitment extends PageRef {
  id: string;
  text: string; // full task text, as rendered
  task: string; // task text without mention/date, used for matching
  assigneeAccountId: string | null;
  assigneeName: string | null;
  dueDate: string | null; // YYYY-MM-DD
  state: CommitmentState;
  linkedIssueKey: string | null;
}

export interface WorkItem {
  key: string;
  projectKey: string;
  summary: string;
  description: string; // plain text
  labels: string[];
  components: string[];
  assigneeAccountId: string | null;
  status: string;
  url: string | null;
}

export type FindingType = 'DRIFT' | 'ORPHAN';
export type FindingStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';
export type SuggestedAction = 'COMMENT' | 'LINK' | 'MARK_SUPERSEDED' | 'DISMISS' | 'CREATE_TICKET';

export interface Finding {
  id: string;
  type: FindingType;
  projectKey: string;
  decisionId: string | null;
  commitmentId: string | null;
  issueKey: string | null;
  decisionQuote: string | null;
  issueQuote: string | null;
  confidence: number;
  rationale: string;
  status: FindingStatus;
  suggestedActions: SuggestedAction[];
  createdAt: string;
  resolvedAt: string | null;
}

export type Verdict = 'CONTRADICTS' | 'ALIGNED' | 'UNRELATED';

export interface JudgeVerdict {
  verdict: Verdict;
  confidence: number;
  decisionQuote: string;
  issueQuote: string;
  rationale: string;
  suggestedActions: SuggestedAction[];
}

export interface Settings {
  watchedSpaceKeys: string[]; // empty = all global spaces (capped)
  threshold: number; // min confidence for a drift finding
  judgeMode: 'heuristic';
  siteUrl: string | null;
  demoSpaceKey: string | null;
  scannedProjects: string[];
}

export interface AuditEntry {
  id: string;
  findingId: string | null;
  action: string;
  actorAccountId: string;
  payload: string;
  result: string;
  createdAt: string;
}

export interface ScanSummary {
  projectKey: string;
  at: string;
  decisions: number;
  commitments: number;
  workItems: number;
  drifts: number;
  orphans: number;
  pagesScanned: number;
  durationMs: number;
  warnings: string[];
}
