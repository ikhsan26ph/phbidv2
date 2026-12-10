/**
 * SELECT-only SQL validator.
 *
 * This is an ADDITIONAL layer. The primary protection MUST be a database account
 * with SELECT-only privileges plus READ ONLY transactions (see src/db/readonly-db.ts).
 * A lexical validator can never be a complete SQL parser; it is intentionally strict
 * and will reject some harmless queries rather than accept a harmful one.
 */

export interface SqlValidationResult {
  ok: boolean;
  reasons: string[];
  normalized: string;
}

const FORBIDDEN_KEYWORDS = [
  'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'UPSERT', 'TRUNCATE', 'DROP', 'ALTER', 'CREATE', 'GRANT', 'REVOKE',
  'COPY', 'VACUUM', 'ANALYZE', 'ANALYSE', 'CLUSTER', 'REINDEX', 'REFRESH', 'CALL', 'DO', 'LOCK', 'SET', 'RESET',
  'COMMENT', 'SECURITY', 'LISTEN', 'NOTIFY', 'UNLISTEN', 'PREPARE', 'EXECUTE', 'DEALLOCATE', 'DISCARD',
  'IMPORT', 'LOAD', 'CHECKPOINT', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'START', 'ABORT',
  // NOTE: 'END' is intentionally absent (needed for CASE ... END); a standalone END
  // statement is already rejected by the "must start with SELECT/WITH" + single-statement rules.
  'INTO', 'RETURNING', 'NOTHING',
];

const FORBIDDEN_FUNCTIONS = [
  'pg_sleep', 'pg_sleep_for', 'pg_sleep_until', 'pg_terminate_backend', 'pg_cancel_backend', 'pg_reload_conf',
  'pg_rotate_logfile', 'pg_read_file', 'pg_read_binary_file', 'pg_ls_dir', 'pg_stat_file', 'lo_import', 'lo_export',
  'lo_unlink', 'lo_create', 'lo_put', 'lo_from_bytea', 'dblink', 'dblink_exec', 'dblink_connect', 'set_config', 'nextval', 'setval',
  'pg_advisory_lock', 'pg_advisory_xact_lock', 'pg_try_advisory_lock', 'pg_try_advisory_xact_lock',
  'pg_advisory_lock_shared', 'pg_switch_wal', 'pg_create_restore_point', 'pg_logical_emit_message',
  'pg_create_logical_replication_slot', 'pg_drop_replication_slot', 'pg_promote', 'txid_current',
  'query_to_xml', 'query_to_xml_and_xmlschema', 'cursor_to_xml', 'table_to_xml', 'database_to_xml', 'schema_to_xml',
];

/** Replace comments, string literals, dollar-quoted strings and quoted identifiers with placeholders. */
export function stripLiteralsAndComments(sql: string): { text: string; error?: string } {
  let out = '';
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    const next = sql[i + 1];
    // line comment
    if (c === '-' && next === '-') {
      while (i < n && sql[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    // block comment (nestable in Postgres)
    if (c === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') { depth++; i += 2; continue; }
        if (sql[i] === '*' && sql[i + 1] === '/') { depth--; i += 2; continue; }
        i++;
      }
      if (depth > 0) return { text: out, error: 'unterminated block comment' };
      out += ' ';
      continue;
    }
    // single-quoted string (incl. E'' strings: backslash escapes)
    if (c === "'") {
      const isE = /[eE]$/.test(out) && !/[A-Za-z0-9_][eE]$/.test(out);
      i++;
      let closed = false;
      while (i < n) {
        if (isE && sql[i] === '\\') { i += 2; continue; }
        if (sql[i] === "'" && sql[i + 1] === "'") { i += 2; continue; }
        if (sql[i] === "'") { i++; closed = true; break; }
        i++;
      }
      if (!closed) return { text: out, error: 'unterminated string literal' };
      out += " 'S' ";
      continue;
    }
    // quoted identifier
    if (c === '"') {
      i++;
      let closed = false;
      while (i < n) {
        if (sql[i] === '"' && sql[i + 1] === '"') { i += 2; continue; }
        if (sql[i] === '"') { i++; closed = true; break; }
        i++;
      }
      if (!closed) return { text: out, error: 'unterminated quoted identifier' };
      out += ' qident ';
      continue;
    }
    // dollar-quoted string $tag$ ... $tag$
    if (c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        const end = sql.indexOf(tag, i + tag.length);
        if (end === -1) return { text: out, error: 'unterminated dollar-quoted string' };
        i = end + tag.length;
        out += " 'S' ";
        continue;
      }
    }
    out += c;
    i++;
  }
  return { text: out };
}

export function validateSelectOnly(sql: string): SqlValidationResult {
  const reasons: string[] = [];
  if (typeof sql !== 'string' || sql.trim() === '') {
    return { ok: false, reasons: ['empty query'], normalized: '' };
  }
  const stripped = stripLiteralsAndComments(sql);
  if (stripped.error) reasons.push(stripped.error);
  let text = stripped.text.replace(/\s+/g, ' ').trim();

  // allow a single trailing semicolon, nothing else
  text = text.replace(/;\s*$/, '');
  if (text.includes(';')) reasons.push('multiple statements are not allowed');

  const upper = text.toUpperCase();
  if (!/^(SELECT|WITH)\b/.test(upper) && !/^\(\s*SELECT\b/.test(upper)) {
    reasons.push('query must start with SELECT or WITH');
  }

  const words = new Set(upper.match(/[A-Z_][A-Z0-9_]*/g) ?? []);
  for (const kw of FORBIDDEN_KEYWORDS) {
    if (words.has(kw)) reasons.push(`forbidden keyword: ${kw}`);
  }

  // row-locking clauses (write locks even inside SELECT)
  if (/\bFOR\s+(NO\s+KEY\s+)?UPDATE\b|\bFOR\s+(KEY\s+)?SHARE\b/.test(upper)) {
    reasons.push('row-locking clause (FOR UPDATE/SHARE) is not allowed');
  }

  const lower = text.toLowerCase();
  for (const fn of FORBIDDEN_FUNCTIONS) {
    if (new RegExp(`\\b${fn}\\s*\\(`).test(lower)) reasons.push(`forbidden function: ${fn}`);
  }
  if (/\bpg_catalog\s*\.\s*(set_config|pg_sleep|pg_terminate_backend)\b/.test(lower)) {
    reasons.push('forbidden catalog function');
  }

  return { ok: reasons.length === 0, reasons: [...new Set(reasons)], normalized: text };
}

export class SqlNotReadOnlyError extends Error {
  constructor(public readonly reasons: string[]) {
    super(`SQL rejected by read-only validator: ${reasons.join('; ')}`);
    this.name = 'SqlNotReadOnlyError';
  }
}

export function assertSelectOnly(sql: string): void {
  const r = validateSelectOnly(sql);
  if (!r.ok) throw new SqlNotReadOnlyError(r.reasons);
}
