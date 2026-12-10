/** Annotation / attachment protocol between tests and the PHBID reporter. */
export const ANN = {
  id: 'phbid-id',
  status: 'phbid-status',
  meta: 'phbid-meta',
  finding: 'phbid-finding',
  /** "role – organisation" of each account used by a test (never username/password). */
  account: 'phbid-account',
} as const;

export const ATT = {
  reconciliation: 'phbid-reconciliation',
  guardLog: 'phbid-guard-log',
  discovery: 'phbid-discovery',
  connectivity: 'phbid-connectivity',
  evidencePrefix: 'evidence:',
} as const;
