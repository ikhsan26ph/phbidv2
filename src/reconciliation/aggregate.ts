import type { AggregateInput, AggregateResult } from './types';

/**
 * Aggregate (count-level) reconciliation.
 *
 * A difference is NEVER automatically a bug:
 *  - difference fully covered by APPROVED exclusions -> APPROVED_EXCLUSION
 *  - otherwise -> UNEXPLAINED_DIFFERENCE (documented-but-unapproved reasons are listed in notes)
 *  - DUPLICATE / MISSING / MISMATCHED can only be determined at record level.
 */
export function reconcileAggregate(input: AggregateInput): AggregateResult {
  const notes: string[] = [];
  const approved = (input.exclusions ?? []).filter((e) => e.approved);
  const unapproved = (input.exclusions ?? []).filter((e) => !e.approved);
  const approvedExcluded = approved.reduce((s, e) => s + e.count, 0);
  const documentedUnapproved = unapproved.reduce((s, e) => s + e.count, 0);

  const base: AggregateResult = {
    entity: input.entity,
    legacy: input.legacy,
    v2: input.v2,
    difference: null,
    status: 'UNABLE_TO_VALIDATE',
    approvedExcluded,
    documentedUnapproved,
    unexplained: null,
    evidenceLevel: input.evidenceLevel,
    sourceRef: input.sourceRef,
    notes,
  };

  if (input.evidenceLevel === 'DOCUMENT_ONLY') {
    notes.push('Figures come from the guide document only; not verified against a live data source.');
  }

  if (input.legacy === null || input.v2 === null || !Number.isFinite(input.legacy) || !Number.isFinite(input.v2)) {
    notes.push(input.legacy === null ? 'Legacy count not available.' : 'V2 count not available.');
    return base;
  }

  if (input.legacyBreakdown && input.legacyBreakdown.length > 0) {
    const sum = input.legacyBreakdown.reduce((s, b) => s + b.count, 0);
    if (sum !== input.legacy) {
      notes.push(`Legacy breakdown (${sum}) does not add up to legacy total (${input.legacy}).`);
      return base;
    }
  }

  const diff = input.legacy - input.v2;
  base.difference = diff;

  if (diff === 0) {
    base.status = 'MATCHED';
    base.unexplained = 0;
    if (approvedExcluded + documentedUnapproved > 0) {
      notes.push('Counts match although exclusions are declared; record-level check needed (could hide offsetting differences).');
    }
    return base;
  }

  if (diff < 0) {
    base.status = 'UNEXPLAINED_DIFFERENCE';
    base.unexplained = diff;
    notes.push(`V2 has ${-diff} more record(s) than legacy; duplicates or extra records can only be confirmed at record level.`);
    return base;
  }

  const unexplained = diff - approvedExcluded;
  base.unexplained = unexplained;
  if (unexplained === 0) {
    base.status = 'APPROVED_EXCLUSION';
    return base;
  }

  base.status = 'UNEXPLAINED_DIFFERENCE';
  if (documentedUnapproved > 0) {
    notes.push(
      `${documentedUnapproved} record(s) have a documented reason that is NOT yet approved: ` +
        unapproved.map((e) => `${e.count} – ${e.reason}`).join('; '),
    );
    if (documentedUnapproved === unexplained) {
      notes.push('The documented (unapproved) reasons fully account for the difference; BA/PO approval would make this APPROVED_EXCLUSION.');
    }
  }
  if (unapproved.some((e) => !e.detailedPerRecord)) {
    notes.push('Excluded records are not itemised per row; record-level verification not possible yet.');
  }
  return base;
}
