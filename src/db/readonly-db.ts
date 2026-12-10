import { assertSelectOnly } from '../safety/sql-validator';
import type { DbConfig } from '../config/env';

/**
 * Read-only PostgreSQL adapter.
 *
 * Protection layers (in order of strength):
 *   1. The DB account itself MUST be SELECT-only (verified by verifyPrivileges()).
 *   2. Session default: default_transaction_read_only=on (set via connection options).
 *   3. Every query runs inside BEGIN TRANSACTION READ ONLY ... ROLLBACK.
 *   4. statement_timeout + lock_timeout limit load and locking.
 *   5. SQL lexical validator (assertSelectOnly) rejects non-SELECT text before sending.
 *   6. Only parameterised queries; values are never interpolated.
 */

export interface MinimalClient {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
  release(): void;
}

export interface ClientFactory {
  connect(): Promise<MinimalClient>;
  end(): Promise<void>;
}

export class DbNotSelectOnlyError extends Error {
  constructor(public readonly writableTables: string[], public readonly isSuperuser: boolean) {
    super(
      `DB account is not SELECT-only (superuser=${isSuperuser}, writable tables=${writableTables.length}). ` +
        'Refusing to run. Use a dedicated SELECT-only account.',
    );
    this.name = 'DbNotSelectOnlyError';
  }
}

export interface PrivilegeReport {
  currentUser: string;
  isSuperuser: boolean;
  canCreateDb: boolean;
  canCreateRole: boolean;
  writableTables: string[];
  sessionReadOnly: boolean;
  selectOnly: boolean;
}

/** Internal statements issued by the adapter itself (not user SQL). */
const TX_BEGIN = 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY';
const TX_ROLLBACK = 'ROLLBACK';

export async function createPgFactory(cfg: DbConfig): Promise<ClientFactory> {
  // Lazy import so unit tests and environments without a DB do not load pg.
  const { Pool } = await import('pg');
  const pool = new Pool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    ssl: cfg.ssl ? { rejectUnauthorized: true } : false,
    max: 1, // single connection: no parallel load on the rehearsal DB
    application_name: 'phbidv2-qa-readonly',
    options: `-c default_transaction_read_only=on -c statement_timeout=${cfg.statementTimeoutMs} -c lock_timeout=5000 -c idle_in_transaction_session_timeout=60000`,
    connectionTimeoutMillis: 10000,
  });
  return {
    connect: async () => {
      const c = await pool.connect();
      return { query: (t, p) => c.query(t, p as any[]), release: () => c.release() };
    },
    end: () => pool.end(),
  };
}

export class ReadOnlyDb {
  private verified = false;

  constructor(
    private readonly factory: ClientFactory,
    private readonly opts: { requireSelectOnly: boolean } = { requireSelectOnly: true },
  ) {}

  /** Inspect the connected role's privileges. Uses catalog SELECTs only. */
  async verifyPrivileges(): Promise<PrivilegeReport> {
    const client = await this.factory.connect();
    try {
      await client.query(TX_BEGIN);
      const role = await client.query(
        `SELECT current_user AS u, r.rolsuper, r.rolcreatedb, r.rolcreaterole, current_setting('transaction_read_only') AS ro
           FROM pg_roles r WHERE r.rolname = current_user`,
      );
      const writable = await client.query(
        `SELECT n.nspname || '.' || c.relname AS t
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE c.relkind IN ('r','p')
            AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'
            AND (has_table_privilege(c.oid,'INSERT') OR has_table_privilege(c.oid,'UPDATE')
                 OR has_table_privilege(c.oid,'DELETE') OR has_table_privilege(c.oid,'TRUNCATE'))
          ORDER BY 1 LIMIT 200`,
      );
      await client.query(TX_ROLLBACK);
      const r = role.rows[0] ?? {};
      const report: PrivilegeReport = {
        currentUser: String(r.u ?? 'unknown'),
        isSuperuser: Boolean(r.rolsuper),
        canCreateDb: Boolean(r.rolcreatedb),
        canCreateRole: Boolean(r.rolcreaterole),
        writableTables: writable.rows.map((x) => String(x.t)),
        sessionReadOnly: String(r.ro) === 'on',
        selectOnly: false,
      };
      report.selectOnly =
        !report.isSuperuser && !report.canCreateDb && !report.canCreateRole && report.writableTables.length === 0;
      return report;
    } catch (e) {
      await client.query(TX_ROLLBACK).catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  async ensureSafe(): Promise<PrivilegeReport | undefined> {
    if (this.verified) return undefined;
    const rep = await this.verifyPrivileges();
    if (!rep.selectOnly && this.opts.requireSelectOnly) {
      throw new DbNotSelectOnlyError(rep.writableTables, rep.isSuperuser);
    }
    this.verified = true;
    return rep;
  }

  /** Run a validated SELECT inside a READ ONLY transaction that is always rolled back. */
  async select<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    assertSelectOnly(sql); // throws BEFORE any connection is opened
    await this.ensureSafe();
    const client = await this.factory.connect();
    try {
      await client.query(TX_BEGIN);
      const res = await client.query(sql, params);
      return res.rows as T[];
    } finally {
      await client.query(TX_ROLLBACK).catch(() => undefined);
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.factory.end();
  }
}
