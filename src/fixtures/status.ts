import { test, type TestInfo } from '@playwright/test';
import { ANN } from '../reporting/annotations';
import type { ExecutionStatus } from '../scenarios/types';
import type { Finding } from '../reporting/findings';

export function tagTest(info: TestInfo, id: string, meta: { module?: string; layers?: string[]; roles?: string[] } = {}): void {
  info.annotations.push({ type: ANN.id, description: id });
  info.annotations.push({ type: ANN.meta, description: JSON.stringify(meta) });
}

export function declareStatus(info: TestInfo, status: ExecutionStatus, reason?: string): void {
  info.annotations.push({ type: ANN.status, description: JSON.stringify({ status, reason }) });
}

export function addFinding(info: TestInfo, finding: Finding): void {
  info.annotations.push({ type: ANN.finding, description: JSON.stringify(finding) });
}

/** Stop the test as BLOCKED (external condition). Never counted as Passed or Failed. */
export function block(info: TestInfo, reason: string): never {
  declareStatus(info, 'BLOCKED', reason);
  test.skip(true, `BLOCKED: ${reason}`);
  throw new Error('unreachable');
}

/** Stop the test because executing it would require a data mutation. */
export function notExecutedReadOnly(info: TestInfo, reason: string): never {
  declareStatus(info, 'NOT_EXECUTED_READ_ONLY', reason);
  test.skip(true, `NOT_EXECUTED_READ_ONLY: ${reason}`);
  throw new Error('unreachable');
}

/** Stop the test because the automated check has not been implemented yet. */
export function notExecuted(info: TestInfo, reason: string): never {
  declareStatus(info, 'NOT_EXECUTED', reason);
  test.skip(true, `NOT_EXECUTED: ${reason}`);
  throw new Error('unreachable');
}
