const STOPWORDS = new Set(
  `a an the and or but if then else of to in on at by for with from into onto over under via as is are was were be been
  being it its this that these those all any each every some no not nor only own same so than too very can will just
  should must may might shall would could do does did done doing have has had having we our you your they their he she
  i me my us them his her who whom which what when where why how there here up down out off again further once new
  work goes go going get got make made use used using per also about after before between both during through above
  below more most other such`.split(/\s+/),
);

/** Light stemmer: enough to align plural/verb forms (endpoints→endpoint, refunds→refund, integrating→integrat). */
export function stem(word: string): string {
  let w = word;
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ied')) w = w.slice(0, -3) + 'y';
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) w = w.slice(0, -1);
  return w;
}

/** Lowercase word tokens (letters/digits), stemmed. Keeps stopwords — callers decide. */
export function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(stem);
}

/** Content keywords: stemmed, stopwords and 1-char tokens removed, de-duplicated, order kept. */
export function keywords(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (raw.length < 2 || STOPWORDS.has(raw)) continue;
    const s = stem(raw);
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** |A ∩ B| / |A| — how much of A is covered by B. */
export function coverage(a: string[], b: string[]): number {
  if (a.length === 0) return 0;
  const set = new Set(b);
  return a.filter((x) => set.has(x)).length / a.length;
}

/** Split into sentences / lines while keeping each piece an exact substring of the input. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const re = /[^.!?;]+[.!?;]?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null) {
      const s = m[0].trim();
      if (s.length > 0) out.push(s);
    }
  }
  return out;
}

/** FNV-1a 32-bit → base36. Deterministic ids for findings/rows. */
export function hash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export const ISSUE_KEY_RE = /\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/;
