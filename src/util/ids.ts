import { hash } from './text';

export const driftId = (decisionId: string, issueKey: string): string => `D-${hash(`${decisionId}|${issueKey}`)}`;
export const orphanId = (commitmentId: string, projectKey: string): string => `O-${hash(`${commitmentId}|${projectKey}`)}`;
