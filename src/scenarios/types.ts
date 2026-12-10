import type { RoleKey } from '../config/env';

export type Layer = 'UI' | 'API' | 'DB';

/**
 * READ_ONLY          – can be verified without creating/changing data.
 * REQUIRES_MUTATION  – the scenario itself creates/changes data -> NOT_EXECUTED_READ_ONLY.
 * CONDITIONAL        – nominally read-only, but a step may have side effects that are not yet
 *                      known (e.g. opening a notification may mark it read). Blocked until verified.
 */
export type ReadOnlyCompat = 'READ_ONLY' | 'REQUIRES_MUTATION' | 'CONDITIONAL';

export type Feasibility = 'AUTOMATABLE' | 'PARTIAL' | 'MANUAL_RECOMMENDED' | 'NOT_FEASIBLE_READ_ONLY';

/**
 * PARTIAL = every check that ran passed, but at least one criterion of the guide could not be checked
 * (reason states which). Never counted as PASSED.
 */
export type ExecutionStatus = 'PASSED' | 'PARTIAL' | 'FAILED' | 'BLOCKED' | 'NOT_EXECUTED' | 'NOT_EXECUTED_READ_ONLY';

export interface DocumentNote {
  /** Text that the guide itself states (e.g. a known current behaviour). */
  text: string;
  kind: 'BA_PO_CLARIFICATION' | 'EXPECTED_BEHAVIOR_CLARIFICATION' | 'KNOWN_ISSUE_PER_DOCUMENT';
  rootCauseKey: string;
}

export interface RehearsalScenario {
  id: string; // RH-01..RH-29
  docNo: number; // number in the guide
  section: string;
  name: string;
  module: string;
  /** Step text as written in the guide (Bahasa Indonesia). */
  steps: string;
  /** Expected result as written in the guide. */
  expectedResult: string;
  roles: RoleKey[];
  /** false when the guide does not state the role explicitly (role is an inference to confirm). */
  roleStatedInDocument: boolean;
  preconditions: string[];
  dataRequirement: string[];
  layers: Layer[];
  readOnly: ReadOnlyCompat;
  readOnlyNotes: string;
  automationFeasibility: Feasibility;
  /** true only once a real automated check exists. All false at initialisation. */
  implemented: boolean;
  openQuestions: string[];
  documentNotes?: DocumentNote[];
}
