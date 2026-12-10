export type ReconStatus =
  | 'MATCHED'
  | 'MISSING'
  | 'MISMATCHED'
  | 'DUPLICATE'
  | 'APPROVED_EXCLUSION'
  | 'UNEXPLAINED_DIFFERENCE'
  | 'UNABLE_TO_VALIDATE';

export const RECON_STATUSES: ReconStatus[] = [
  'MATCHED',
  'MISSING',
  'MISMATCHED',
  'DUPLICATE',
  'APPROVED_EXCLUSION',
  'UNEXPLAINED_DIFFERENCE',
  'UNABLE_TO_VALIDATE',
];

/**
 * DOCUMENT_ONLY = figures copied from the guide PDF (not verified by this framework).
 * MEASURED      = figures obtained by this framework from a verified read-only source.
 */
export type EvidenceLevel = 'DOCUMENT_ONLY' | 'MEASURED' | 'NONE';

export interface AggregateExclusion {
  count: number;
  reason: string;
  /** true only when BA/PO (or an authorised owner) explicitly approved the exclusion. */
  approved: boolean;
  approvedBy?: string;
  reference?: string;
  /** whether the excluded records are identified per row (needed for record-level validation) */
  detailedPerRecord: boolean;
}

export interface AggregateInput {
  entity: string;
  legacy: number | null;
  legacyBreakdown?: Array<{ source: string; count: number }>;
  v2: number | null;
  exclusions?: AggregateExclusion[];
  evidenceLevel: EvidenceLevel;
  sourceRef: string;
}

export interface AggregateResult {
  entity: string;
  legacy: number | null;
  v2: number | null;
  difference: number | null;
  status: ReconStatus;
  approvedExcluded: number;
  documentedUnapproved: number;
  unexplained: number | null;
  evidenceLevel: EvidenceLevel;
  sourceRef: string;
  notes: string[];
}

export interface RecordFieldRule<L, R> {
  name: string;
  legacy: (r: L) => unknown;
  v2: (r: R) => unknown;
  normalize?: (v: unknown) => unknown;
}

export interface KeyMapping<L, R> {
  entity: string;
  /** Must be true AND carry evidence before real data may be compared. */
  verified: boolean;
  verificationEvidence?: string;
  legacyKey: (r: L) => string | null | undefined;
  v2Key: (r: R) => string | null | undefined;
  fields: Array<RecordFieldRule<L, R>>;
}

export interface RecordExclusion {
  key: string;
  reason: string;
  approved: boolean;
}

export interface RecordReconItem {
  key: string | null;
  status: ReconStatus;
  side?: 'legacy' | 'v2' | 'both';
  legacyCount?: number;
  v2Count?: number;
  fieldDiffs?: Array<{ field: string; legacy: unknown; v2: unknown }>;
  note?: string;
}

export interface RecordReconResult {
  entity: string;
  blockedReason?: string;
  items: RecordReconItem[];
  summary: Record<ReconStatus, number>;
}
