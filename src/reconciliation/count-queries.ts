/**
 * Count queries used by the aggregate reconciliation (tests/migration).
 *
 * STATUS: EMPTY. The V2 schema (table names, soft-delete columns, org scoping) and the
 * legacy data sources have NOT been inspected, so no query can be written without guessing.
 *
 * Add an entry only after the schema is verified (e.g. via information_schema with the
 * SELECT-only account) and record how it was verified. Every SQL string is still passed
 * through the SELECT-only validator and a READ ONLY transaction at runtime.
 */
export interface CountQuery {
  entity: string; // must match MIGRATION_BASELINE[].entity
  side: 'v2';
  sql: string; // must return a single row with a numeric column "count"
  verified: boolean;
  verificationEvidence: string;
}

export const V2_COUNT_QUERIES: CountQuery[] = [];
