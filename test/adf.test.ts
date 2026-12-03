import { describe, expect, it } from 'vitest';
import { adfToPlainText, type AdfNode } from '../src/harvest/adf';

const doc = (...content: AdfNode[]): AdfNode => ({ type: 'doc', content });
const p = (...content: AdfNode[]): AdfNode => ({ type: 'paragraph', content });
const t = (text: string): AdfNode => ({ type: 'text', text });

describe('adfToPlainText', () => {
  it('returns empty string for missing input', () => {
    expect(adfToPlainText(undefined)).toBe('');
    expect(adfToPlainText(null)).toBe('');
  });

  it('separates paragraphs with newlines', () => {
    expect(adfToPlainText(doc(p(t('First.')), p(t('Second.'))))).toBe('First.\nSecond.');
  });

  it('keeps inline marks text contiguous', () => {
    expect(adfToPlainText(doc(p(t('v1 REST API is '), t('frozen'), t('.'))))).toBe('v1 REST API is frozen.');
  });

  it('renders mentions and dates inside task items', () => {
    const task: AdfNode = {
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { state: 'TODO' },
          content: [
            { type: 'mention', attrs: { id: 'acc-1', text: '@Priya' } },
            t(' send partner migration guide by '),
            { type: 'date', attrs: { timestamp: String(Date.UTC(2026, 11, 15)) } },
          ],
        },
      ],
    };
    expect(adfToPlainText(doc(task))).toBe('@Priya send partner migration guide by 2026-12-15');
  });

  it('treats decision items as separate lines', () => {
    const decisions: AdfNode = {
      type: 'decisionList',
      content: [
        { type: 'decisionItem', attrs: { state: 'DECIDED' }, content: [t('DEC-07: v1 is frozen.')] },
        { type: 'decisionItem', attrs: { state: 'DECIDED' }, content: [t('DEC-08: Refunds go via Ledger.')] },
      ],
    };
    expect(adfToPlainText(doc(decisions))).toBe('DEC-07: v1 is frozen.\nDEC-08: Refunds go via Ledger.');
  });
});
