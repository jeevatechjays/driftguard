/** Minimal ADF node shape — enough for traversal; real fixtures drive the Phase 1 parser. */
export interface AdfNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
}

const BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'listItem',
  'taskItem',
  'decisionItem',
  'blockquote',
  'codeBlock',
  'tableCell',
  'tableHeader',
]);

/**
 * Flattens ADF to plain text. Block nodes end with a newline so sentences
 * from different paragraphs are never glued together (quotes must be exact substrings).
 */
export function adfToPlainText(node: AdfNode | null | undefined): string {
  if (!node) return '';
  const parts: string[] = [];
  walk(node, parts);
  return parts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

// ---------------------------------------------------------------------------
// Extraction (node names verified against real editor ADF — fixtures/*.json)
// ---------------------------------------------------------------------------

export interface ExtractedDecision {
  localId: string;
  ref: string | null;
  text: string;
  sourceType: 'DECISION_ITEM' | 'ADR_PAGE';
}

export interface ExtractedCommitment {
  localId: string;
  text: string;
  task: string;
  state: 'TODO' | 'DONE';
  assigneeAccountId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  linkedIssueKey: string | null;
}

const REF_RE = /^\s*([A-Z][A-Z0-9]{1,9}-\d{1,5})\s*[:\-–—]\s*/;
const ISSUE_URL_RE = /\/browse\/([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/;
const ISSUE_KEY_TEXT_RE = /\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/;

function visit(node: AdfNode, fn: (n: AdfNode) => boolean | void): void {
  if (fn(node) === false) return; // false = do not descend
  for (const c of node.content ?? []) visit(c, fn);
}

/** Decision items in DECIDED state. Undecided/draft decisions are ignored on purpose. */
export function extractDecisionItems(doc: AdfNode | null | undefined): ExtractedDecision[] {
  const out: ExtractedDecision[] = [];
  if (!doc) return out;
  visit(doc, (n) => {
    if (n.type !== 'decisionItem') return;
    if (String(n.attrs?.['state'] ?? '') !== 'DECIDED') return false;
    const text = adfToPlainText({ type: 'paragraph', content: n.content ?? [] });
    if (!text) return false;
    const m = REF_RE.exec(text);
    out.push({
      localId: String(n.attrs?.['localId'] ?? hashLocal(text)),
      ref: m?.[1] ?? null,
      text,
      sourceType: 'DECISION_ITEM',
    });
    return false;
  });
  return out;
}

/**
 * ADR fallback: text of the section under a heading named "Decision" (until the next heading).
 * Used only when the page has no decision items.
 */
export function extractAdrDecision(doc: AdfNode | null | undefined): ExtractedDecision | null {
  const blocks = doc?.content ?? [];
  const start = blocks.findIndex(
    (b) => b.type === 'heading' && /^decision\s*:?$/i.test(adfToPlainText(b).trim()),
  );
  if (start < 0) return null;
  const parts: string[] = [];
  for (let i = start + 1; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b || b.type === 'heading') break;
    const t = adfToPlainText(b);
    if (t) parts.push(t);
  }
  const text = parts.join('\n').trim();
  if (!text) return null;
  return { localId: 'adr-decision', ref: REF_RE.exec(text)?.[1] ?? null, text, sourceType: 'ADR_PAGE' };
}

export function extractCommitments(doc: AdfNode | null | undefined): ExtractedCommitment[] {
  const out: ExtractedCommitment[] = [];
  if (!doc) return out;
  visit(doc, (n) => {
    if (n.type !== 'taskItem') return;
    let assigneeAccountId: string | null = null;
    let assigneeName: string | null = null;
    let dueDate: string | null = null;
    let linkedIssueKey: string | null = null;
    const taskParts: string[] = [];
    visit({ type: 'paragraph', content: n.content ?? [] }, (c) => {
      if (c.type === 'mention' && !assigneeAccountId) {
        assigneeAccountId = c.attrs?.['id'] ? String(c.attrs['id']) : null;
        assigneeName = c.attrs?.['text'] ? String(c.attrs['text']).replace(/^@/, '') : null;
      } else if (c.type === 'date' && !dueDate) {
        const ts = Number(c.attrs?.['timestamp']);
        if (Number.isFinite(ts)) dueDate = new Date(ts).toISOString().slice(0, 10);
      } else if (c.type === 'inlineCard' || c.type === 'blockCard') {
        const url = String(c.attrs?.['url'] ?? '');
        linkedIssueKey = linkedIssueKey ?? ISSUE_URL_RE.exec(url)?.[1] ?? null;
      } else if (c.type === 'text') {
        taskParts.push(c.text ?? '');
        const href = (c as { marks?: Array<{ type: string; attrs?: { href?: string } }> }).marks?.find(
          (mk) => mk.type === 'link',
        )?.attrs?.href;
        if (href) linkedIssueKey = linkedIssueKey ?? ISSUE_URL_RE.exec(href)?.[1] ?? null;
      }
    });
    const task = taskParts.join('').replace(/\s+/g, ' ').trim();
    linkedIssueKey = linkedIssueKey ?? ISSUE_KEY_TEXT_RE.exec(task)?.[1] ?? null;
    const text = adfToPlainText({ type: 'paragraph', content: n.content ?? [] });
    if (!text) return false;
    out.push({
      localId: String(n.attrs?.['localId'] ?? hashLocal(text)),
      text,
      task,
      state: String(n.attrs?.['state']) === 'DONE' ? 'DONE' : 'TODO',
      assigneeAccountId,
      assigneeName,
      dueDate,
      linkedIssueKey,
    });
    return false;
  });
  return out;
}

function hashLocal(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return `h${(h >>> 0).toString(36)}`;
}

function walk(node: AdfNode, out: string[]): void {
  switch (node.type) {
    case 'text':
      out.push(node.text ?? '');
      return;
    case 'hardBreak':
      out.push('\n');
      return;
    case 'mention':
      out.push(String(node.attrs?.['text'] ?? '@user'));
      return;
    case 'emoji':
      out.push(String(node.attrs?.['text'] ?? ''));
      return;
    case 'inlineCard':
      out.push(String(node.attrs?.['url'] ?? ''));
      return;
    case 'date': {
      const ts = Number(node.attrs?.['timestamp']);
      out.push(Number.isFinite(ts) ? new Date(ts).toISOString().slice(0, 10) : '');
      return;
    }
    default:
      for (const child of node.content ?? []) walk(child, out);
      if (BLOCK_TYPES.has(node.type)) out.push('\n');
  }
}
