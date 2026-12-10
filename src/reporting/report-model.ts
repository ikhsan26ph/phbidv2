import type { ExecutionStatus } from '../scenarios/types';
import type { AggregateResult } from '../reconciliation/types';
import {
  AUTOMATION_CLASSES,
  BLOCKER_CLASSES,
  CLARIFICATION_CLASSES,
  TICKET_CLASSES,
  applyRegistry,
  mergeFindings,
  type Finding,
  type FindingRegistry,
  type MergedFinding,
} from './findings';
import { redact } from '../safety/redact';

export const EXECUTION_STATUSES: ExecutionStatus[] = ['PASSED', 'PARTIAL', 'FAILED', 'BLOCKED', 'NOT_EXECUTED', 'NOT_EXECUTED_READ_ONLY'];

export interface EvidenceRef {
  name: string;
  path: string;
}

export interface TestRecord {
  id: string;
  title: string;
  project: string;
  file: string;
  status: ExecutionStatus;
  playwrightStatus: string;
  reason?: string;
  durationMs: number;
  module?: string;
  layers?: string[];
  roles?: string[];
  evidence: EvidenceRef[];
  findings: Finding[];
  errors: string[];
  guardSummary?: Record<string, number>;
  guardBlocked?: Array<{ method: string; url: string; category: string }>;
}

export interface ReconciliationRow extends AggregateResult {
  /** status of comparing the MEASURED V2 count with the document V2 figure */
  measuredV2?: number | null;
  measurementStatus: 'MEASURED' | 'NOT_MEASURED';
  measurementNote?: string;
}

export interface BlockerItem {
  reason: string;
  references: string[];
}

export interface RunReport {
  meta: {
    generatedAt: string;
    startedAt: string;
    durationMs: number;
    environment: Record<string, string>;
    playwrightVersion: string;
    readOnlyPolicy: string;
  };
  totals: Record<ExecutionStatus, number> & { TOTAL: number };
  byProject: Record<string, Record<ExecutionStatus, number>>;
  tests: TestRecord[];
  reconciliation: ReconciliationRow[];
  findings: MergedFinding[];
  ticketRecommendations: MergedFinding[];
  clarifications: MergedFinding[];
  blockers: BlockerItem[];
  automationIssues: MergedFinding[];
}

function zero(): Record<ExecutionStatus, number> {
  return Object.fromEntries(EXECUTION_STATUSES.map((s) => [s, 0])) as Record<ExecutionStatus, number>;
}

export function buildReport(input: {
  tests: TestRecord[];
  reconciliation: ReconciliationRow[];
  environment: Record<string, string>;
  startedAt: string;
  durationMs: number;
  playwrightVersion: string;
  /** Stable QC ids + reviewed §5 fields; mutated when new root causes appear. */
  registry?: FindingRegistry;
}): RunReport {
  const totals = { ...zero(), TOTAL: 0 };
  const byProject: Record<string, Record<ExecutionStatus, number>> = {};
  for (const t of input.tests) {
    totals[t.status]++;
    totals.TOTAL++;
    (byProject[t.project] ??= zero())[t.status]++;
  }

  const raw = mergeFindings(input.tests.flatMap((t) => t.findings));
  const merged = input.registry ? applyRegistry(raw, input.registry) : raw;

  const blockerMap = new Map<string, Set<string>>();
  for (const t of input.tests.filter((x) => x.status === 'BLOCKED')) {
    const r = t.reason ?? 'unspecified';
    for (const part of r.split(' | ')) {
      (blockerMap.get(part) ?? blockerMap.set(part, new Set()).get(part)!).add(t.id);
    }
  }
  for (const f of merged.filter((m) => BLOCKER_CLASSES.includes(m.classification))) {
    const k = `[${f.classification}] ${f.title}`;
    const s = blockerMap.get(k) ?? new Set<string>();
    f.references.forEach((r) => s.add(r));
    blockerMap.set(k, s);
  }

  const report: RunReport = {
    meta: {
      generatedAt: new Date().toISOString(),
      startedAt: input.startedAt,
      durationMs: input.durationMs,
      environment: input.environment,
      playwrightVersion: input.playwrightVersion,
      readOnlyPolicy:
        'All checks are read-only. Mutating scenarios are reported as NOT_EXECUTED_READ_ONLY. Non-GET browser requests and unverified API GETs are blocked.',
    },
    totals,
    byProject,
    tests: input.tests,
    reconciliation: input.reconciliation,
    findings: merged,
    ticketRecommendations: merged.filter((m) => TICKET_CLASSES.includes(m.classification)),
    clarifications: merged.filter((m) => CLARIFICATION_CLASSES.includes(m.classification)),
    blockers: [...blockerMap.entries()]
      .map(([reason, refs]) => ({ reason, references: [...refs].sort() }))
      .sort((a, b) => b.references.length - a.references.length),
    automationIssues: merged.filter((m) => AUTOMATION_CLASSES.includes(m.classification)),
  };
  // Final safety net: redact everything before it leaves memory.
  return redact(report);
}
