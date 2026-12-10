/**
 * Finding classification and root-cause merging.
 * A Failed/Blocked test is NOT automatically a bug; tests must classify explicitly.
 */

export type FindingClassification =
  | 'CONFIRMED_BUG'
  | 'LIKELY_BUG'
  | 'AUTOMATION_ISSUE'
  | 'LOCATOR_ISSUE'
  | 'TEST_DATA_ISSUE'
  | 'ENVIRONMENT_ISSUE'
  | 'AUTH_ISSUE'
  | 'DEPENDENCY_ISSUE'
  | 'PRECONDITION_ISSUE'
  | 'EXPECTED_BEHAVIOR_CLARIFICATION'
  | 'BA_PO_CLARIFICATION'
  | 'KNOWN_ISSUE_PER_DOCUMENT'
  | 'MIGRATION_DIFFERENCE_PENDING'
  | 'BLOCKED_EXTERNAL'
  | 'INCONCLUSIVE';

/** Severity scale from the guide §5 ("Tingkat"). */
export type Severity = 'Kritis' | 'Tinggi' | 'Sedang' | 'Rendah';

export interface Finding {
  rootCauseKey: string;
  classification: FindingClassification;
  title: string;
  actual?: string;
  expected?: string;
  /** Only set when supported by impact evidence. */
  severity?: Severity;
  severityEvidence?: string;
  /** USULAN = proposed by QA (needs user approval), DISETUJUI = approved. Only set via the registry. */
  severityStatus?: 'USULAN' | 'DISETUJUI';
  references: string[]; // test / scenario ids
  account?: string; // account & organisation label, never a password
  /** Guide §5 "Langkah": short steps to reproduce. */
  steps?: string;
  evidence?: string[]; // evidence file names
  /** Evidence that is not a screenshot (document section, data file). */
  evidenceNote?: string;
  source: 'runtime' | 'document' | 'analysis';
  notes?: string;
}

export interface MergedFinding extends Finding {
  id: string; // QC-001...
  occurrences: number;
}

/**
 * Persistent finding registry (docs/findings-registry.json): keeps QC ids stable across runs and holds the
 * guide §5 fields that are reviewed by people (steps, severity proposal/approval, account/evidence fallbacks).
 * An id is never reused: new root causes get `nextId`.
 */
export interface RegistryEntry {
  id: string;
  steps?: string;
  account?: string;
  expected?: string;
  actual?: string;
  evidenceNote?: string;
  severity?: Severity;
  severityStatus?: 'USULAN' | 'DISETUJUI';
  severityReason?: string;
}
export interface FindingRegistry {
  nextId: number;
  entries: Record<string, RegistryEntry>;
}

/** Applies stable ids and registry fields; registers unknown root causes (mutates `registry`). */
export function applyRegistry(merged: MergedFinding[], registry: FindingRegistry): MergedFinding[] {
  for (const m of merged) {
    const key = m.rootCauseKey.trim().toLowerCase();
    let e = registry.entries[key];
    if (!e) {
      e = { id: `QC-${String(registry.nextId).padStart(3, '0')}` };
      registry.nextId++;
      registry.entries[key] = e;
    }
    m.id = e.id;
    m.steps = m.steps ?? e.steps;
    m.account = m.account ?? e.account;
    m.expected = m.expected || e.expected;
    m.actual = m.actual || e.actual;
    m.evidenceNote = m.evidenceNote ?? e.evidenceNote;
    if (!m.severity && e.severity) {
      m.severity = e.severity;
      m.severityStatus = e.severityStatus ?? 'USULAN';
      m.severityEvidence = e.severityReason;
    }
  }
  return [...merged].sort((a, b) => a.id.localeCompare(b.id));
}

/** Guide §5 "Nomor uji": RH-17 -> 17; other ids (MIG-*, AUTH-*) unchanged. */
export function testNumbers(refs: string[]): string {
  return refs.map((r) => (/^RH-(\d+)$/.exec(r) ? String(Number(r.slice(3))) : r)).join(', ');
}

export function severityLabel(f: Finding): string {
  if (!f.severity) return 'belum ditetapkan';
  return f.severityStatus === 'USULAN' ? `${f.severity} (usulan)` : f.severity;
}

export const TICKET_CLASSES: FindingClassification[] = ['CONFIRMED_BUG', 'LIKELY_BUG'];
export const CLARIFICATION_CLASSES: FindingClassification[] = [
  'BA_PO_CLARIFICATION',
  'EXPECTED_BEHAVIOR_CLARIFICATION',
  'KNOWN_ISSUE_PER_DOCUMENT',
  'MIGRATION_DIFFERENCE_PENDING',
];
export const BLOCKER_CLASSES: FindingClassification[] = [
  'ENVIRONMENT_ISSUE',
  'AUTH_ISSUE',
  'TEST_DATA_ISSUE',
  'DEPENDENCY_ISSUE',
  'PRECONDITION_ISSUE',
  'BLOCKED_EXTERNAL',
];
export const AUTOMATION_CLASSES: FindingClassification[] = ['AUTOMATION_ISSUE', 'LOCATOR_ISSUE'];

/** Priority order when merged occurrences disagree (first wins). */
const CLASS_PRECEDENCE: FindingClassification[] = [
  'CONFIRMED_BUG',
  'LIKELY_BUG',
  'KNOWN_ISSUE_PER_DOCUMENT',
  'MIGRATION_DIFFERENCE_PENDING',
  'BA_PO_CLARIFICATION',
  'EXPECTED_BEHAVIOR_CLARIFICATION',
  'AUTH_ISSUE',
  'ENVIRONMENT_ISSUE',
  'DEPENDENCY_ISSUE',
  'TEST_DATA_ISSUE',
  'PRECONDITION_ISSUE',
  'BLOCKED_EXTERNAL',
  'LOCATOR_ISSUE',
  'AUTOMATION_ISSUE',
  'INCONCLUSIVE',
];
const SEVERITY_ORDER: Severity[] = ['Kritis', 'Tinggi', 'Sedang', 'Rendah'];

export function mergeFindings(findings: Finding[]): MergedFinding[] {
  const groups = new Map<string, Finding[]>();
  for (const f of findings) {
    const key = f.rootCauseKey.trim().toLowerCase();
    const g = groups.get(key);
    if (g) g.push(f);
    else groups.set(key, [f]);
  }
  const merged: MergedFinding[] = [];
  for (const [, list] of groups) {
    const first = list[0];
    const classification = [...list].sort(
      (a, b) => CLASS_PRECEDENCE.indexOf(a.classification) - CLASS_PRECEDENCE.indexOf(b.classification),
    )[0].classification;
    const withSeverity = list.filter((f) => f.severity && f.severityEvidence);
    const sev = withSeverity.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity!) - SEVERITY_ORDER.indexOf(b.severity!))[0];
    merged.push({
      ...first,
      classification,
      severity: sev?.severity,
      severityEvidence: sev?.severityEvidence,
      references: [...new Set(list.flatMap((f) => f.references))].sort(),
      evidence: [...new Set(list.flatMap((f) => f.evidence ?? []))],
      account: [...new Set(list.map((f) => f.account).filter(Boolean))].join('; ') || undefined,
      steps: list.find((f) => f.steps)?.steps,
      notes: [...new Set(list.map((f) => f.notes).filter(Boolean))].join(' | ') || undefined,
      id: '',
      occurrences: list.length,
    });
  }
  merged.sort((a, b) => CLASS_PRECEDENCE.indexOf(a.classification) - CLASS_PRECEDENCE.indexOf(b.classification) || a.rootCauseKey.localeCompare(b.rootCauseKey));
  merged.forEach((m, i) => (m.id = `QC-${String(i + 1).padStart(3, '0')}`));
  return merged;
}
