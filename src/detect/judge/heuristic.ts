import type { JudgeVerdict, SuggestedAction } from '../../types';
import { keywords, sentences, words } from '../../util/text';
import type { Judge, JudgeInput } from './types';

/**
 * HeuristicJudge — deterministic, no LLM (CLAUDE.md §7.3, decision D3).
 *
 * 1. Parse the decision into restriction rules (freeze / route-through / gate / no-new / forbid).
 * 2. Look for ONE sentence in the work item that both names the restricted thing and
 *    performs the restricted act. Same-sentence evidence keeps false positives low and
 *    gives us an exact-substring quote for free.
 */

type Rule =
  | { kind: 'FREEZE'; object: string; anchors: string[]; nouns: string[] }
  | { kind: 'ROUTE'; subject: string; head: string; channel: string; channelKw: string[] }
  | { kind: 'GATE'; subject: string; head: string; condition: string; conditionKw: string[] }
  | { kind: 'NO_NEW'; subject: string; head: string }
  | { kind: 'FORBID'; phrase: string; tokens: string[] };

const REF_PREFIX = /^\s*[A-Z][A-Z0-9]{1,9}-\d{1,5}\s*[:\-–—]\s*/;
const FREEZE_RE = /^(?:the\s+)?(.+?)\s+(?:is|are)\s+(?:now\s+)?(frozen|deprecated|read[- ]only|end[- ]of[- ]life|sunset)\b/i;
const ROUTE_RE =
  /^(?:all\s+)?(.+?)\s+(?:must|shall|should)\s+(?:always\s+)?(?:go|be\s+routed|flow|pass|run|be\s+processed)\s+(?:through|via)\s+(?:the\s+)?(.+?)\.?$/i;
const ONLY_VIA_RE = /^(?:all\s+)?(.+?)\s+(?:only|exclusively)\s+(?:via|through)\s+(?:the\s+)?(.+?)\.?$/i;
const GATE_RE = /\bno\s+new\s+(.+?)\s+without\s+(?:a\s+|an\s+)?(.+?)\.?$/i;
const NO_NEW_RE = /\bno\s+new\s+(.+?)\.?$/i;
const FORBID_RE = /\b(?:must\s+not|do\s+not|don't|never|cannot|may\s+not|shall\s+not)\s+(.+?)\.?$/i;

const ADD_VERBS = new Set([
  'add', 'create', 'creat', 'new', 'introduce', 'introduc', 'implement', 'expose', 'expos', 'extend',
  'build', 'integrate', 'integrat', 'launch', 'onboard', 'adopt', 'ship', 'enable',
]);
const BYPASS = new Set(['bypass', 'directly', 'direct', 'skip', 'skipp', 'circumvent', 'around']);
const SYNONYMS: Record<string, string[]> = {
  vendor: ['vendor', 'provider', 'supplier', 'saas'],
  provider: ['vendor', 'provider', 'supplier', 'saas'],
  supplier: ['vendor', 'provider', 'supplier'],
  endpoint: ['endpoint', 'route', 'api'],
  library: ['library', 'dependency', 'package', 'lib'],
  database: ['database', 'db', 'datastore'],
};

const BASE_ACTIONS: SuggestedAction[] = ['COMMENT', 'LINK', 'MARK_SUPERSEDED', 'DISMISS'];

export function parseRules(decisionText: string): Rule[] {
  const body = decisionText.replace(REF_PREFIX, '');
  const clauses = body
    .split(/;|\s[—–]\s|\.\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const rules: Rule[] = [];
  let freeze: Extract<Rule, { kind: 'FREEZE' }> | null = null;

  for (const clause of clauses) {
    const f = FREEZE_RE.exec(clause);
    if (f?.[1]) {
      freeze = { kind: 'FREEZE', object: f[1].trim(), anchors: keywords(f[1]), nouns: [] };
      rules.push(freeze);
      continue;
    }
    const r = ROUTE_RE.exec(clause) ?? ONLY_VIA_RE.exec(clause);
    if (r?.[1] && r[2]) {
      const subject = r[1].trim();
      rules.push({ kind: 'ROUTE', subject, head: headNoun(subject), channel: r[2].trim(), channelKw: keywords(r[2]) });
      continue;
    }
    const g = GATE_RE.exec(clause);
    if (g?.[1] && g[2]) {
      const subject = g[1].trim();
      rules.push({ kind: 'GATE', subject, head: headNoun(subject), condition: g[2].trim(), conditionKw: keywords(g[2]) });
      continue;
    }
    const n = NO_NEW_RE.exec(clause);
    if (n?.[1]) {
      // "no new endpoints" next to a freeze scopes the freeze; on its own it is a rule.
      if (freeze) freeze.nouns.push(headNoun(n[1]));
      else rules.push({ kind: 'NO_NEW', subject: n[1].trim(), head: headNoun(n[1]) });
      continue;
    }
    const fb = FORBID_RE.exec(clause);
    if (fb?.[1]) {
      const tokens = keywords(fb[1]);
      if (tokens.length >= 2) rules.push({ kind: 'FORBID', phrase: fb[1].trim(), tokens });
    }
  }
  return rules;
}

function headNoun(phrase: string): string {
  const kw = keywords(phrase);
  return kw[kw.length - 1] ?? phrase.toLowerCase();
}

function hasHead(tokens: Set<string>, head: string): boolean {
  return (SYNONYMS[head] ?? [head]).some((s) => tokens.has(s));
}

/** Object anchors: every token containing a digit (v1, s3…) is mandatory; plus ≥ half of all anchors. */
function hasAnchors(tokens: Set<string>, anchors: string[]): boolean {
  if (anchors.length === 0) return false;
  if (!anchors.filter((a) => /\d/.test(a)).every((a) => tokens.has(a))) return false;
  const hits = anchors.filter((a) => tokens.has(a) || (SYNONYMS[a] ?? []).some((s) => tokens.has(s))).length;
  return hits >= Math.max(1, Math.ceil(anchors.length / 2));
}

const anyOf = (tokens: Set<string>, set: Set<string>): boolean => [...tokens].some((t) => set.has(t));

interface Evidence {
  sentence: string;
  inSummary: boolean;
}

function evidenceSentences(input: JudgeInput): Evidence[] {
  const out: Evidence[] = [];
  if (input.issueSummary.trim()) out.push({ sentence: input.issueSummary.trim(), inSummary: true });
  for (const s of sentences(input.issueDescription)) out.push({ sentence: s, inSummary: false });
  return out;
}

export class HeuristicJudge implements Judge {
  readonly name = 'heuristic';

  judge(input: JudgeInput): JudgeVerdict {
    const rules = parseRules(input.decisionText);
    const decisionQuote = input.decisionText.trim();
    const evidence = evidenceSentences(input);
    const allTokens = new Set(words(`${input.issueSummary}\n${input.issueDescription}`));
    let related = false;

    for (const rule of rules) {
      for (const ev of evidence) {
        const t = new Set(words(ev.sentence));
        const boost = ev.inSummary ? 0.05 : 0;
        switch (rule.kind) {
          case 'FREEZE': {
            if (!hasAnchors(t, rule.anchors)) break;
            related = true;
            const addsNoun = rule.nouns.some((n) => hasHead(t, n)) && anyOf(t, ADD_VERBS);
            if (anyOf(t, ADD_VERBS) || addsNoun) {
              return this.contradicts(
                decisionQuote,
                ev.sentence,
                0.85 + boost,
                `The decision freezes "${rule.object}", but this work item adds to it.`,
              );
            }
            break;
          }
          case 'ROUTE': {
            if (!hasHead(t, rule.head)) break;
            related = true;
            if (anyOf(t, BYPASS) || /without\s+going\s+through/i.test(ev.sentence)) {
              return this.contradicts(
                decisionQuote,
                ev.sentence,
                0.85 + boost,
                `The decision requires ${rule.subject} to go through ${rule.channel}, but this work item bypasses it.`,
              );
            }
            break;
          }
          case 'GATE': {
            if (!hasHead(t, rule.head)) break;
            related = true;
            const satisfied = rule.conditionKw.length > 0 && rule.conditionKw.every((k) => allTokens.has(k));
            if (anyOf(t, ADD_VERBS) && !satisfied) {
              return this.contradicts(
                decisionQuote,
                ev.sentence,
                0.8 + boost,
                `The decision bans new ${rule.subject} without ${rule.condition}; this work item adds one and does not mention ${rule.condition}.`,
              );
            }
            break;
          }
          case 'NO_NEW': {
            if (!hasHead(t, rule.head)) break;
            related = true;
            if (anyOf(t, ADD_VERBS)) {
              return this.contradicts(
                decisionQuote,
                ev.sentence,
                0.75 + boost,
                `The decision says no new ${rule.subject}, but this work item introduces one.`,
              );
            }
            break;
          }
          case 'FORBID': {
            const hits = rule.tokens.filter((k) => t.has(k)).length;
            if (hits > 0) related = true;
            if (hits === rule.tokens.length) {
              return this.contradicts(
                decisionQuote,
                ev.sentence,
                0.75 + boost,
                `The decision forbids "${rule.phrase}", and this work item does it.`,
              );
            }
            break;
          }
        }
      }
    }

    return {
      verdict: related ? 'ALIGNED' : 'UNRELATED',
      confidence: related ? 0.6 : 0.5,
      decisionQuote,
      issueQuote: '',
      rationale: related
        ? 'The work item touches the same subject but does not perform the restricted act.'
        : 'No overlap with the restriction in this decision.',
      suggestedActions: [],
    };
  }

  private contradicts(decisionQuote: string, issueQuote: string, confidence: number, rationale: string): JudgeVerdict {
    return {
      verdict: 'CONTRADICTS',
      confidence: Math.min(0.95, Math.round(confidence * 100) / 100),
      decisionQuote,
      issueQuote,
      rationale,
      suggestedActions: [...BASE_ACTIONS],
    };
  }
}
