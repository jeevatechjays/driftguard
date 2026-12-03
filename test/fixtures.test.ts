import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adfToPlainText, type AdfNode } from '../src/harvest/adf';

const load = (name: string): AdfNode =>
  JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', name), 'utf8')) as AdfNode;

describe('real editor ADF fixture (Phase 0 spike D)', () => {
  const doc = load('spike-decisions-and-task.json');

  it('flattens decisions and the task into separate lines with exact text', () => {
    const lines = adfToPlainText(doc).split('\n');
    expect(lines).toContain('DEC-07: v1 REST API is frozen — no new endpoints; all new work goes to v2.');
    expect(lines).toContain('DEC-08: All refunds must go through the Ledger service.');
    expect(lines.some((l) => l.startsWith('@Jeevananthan Palanisamy send partner migration guide by 2026-'))).toBe(true);
  });

  it('parses the string timestamp on date nodes', () => {
    expect(adfToPlainText(doc)).toMatch(/by \d{4}-\d{2}-\d{2}/);
  });
});
