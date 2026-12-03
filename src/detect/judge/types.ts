import type { JudgeVerdict } from '../../types';

export interface JudgeInput {
  decisionText: string;
  issueSummary: string;
  issueDescription: string;
}

export interface Judge {
  readonly name: string;
  judge(input: JudgeInput): JudgeVerdict;
}

/**
 * Hard rule from CLAUDE.md §7.3: both quotes must be exact substrings of the inputs,
 * otherwise the verdict is discarded. Applies to every judge implementation.
 */
export function quotesAreGrounded(input: JudgeInput, v: JudgeVerdict): boolean {
  if (!v.decisionQuote || !v.issueQuote) return false;
  const issueText = `${input.issueSummary}\n${input.issueDescription}`;
  return input.decisionText.includes(v.decisionQuote) && issueText.includes(v.issueQuote);
}
