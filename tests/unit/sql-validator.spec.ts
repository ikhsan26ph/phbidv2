import { test, expect } from '@playwright/test';
import { assertSelectOnly, SqlNotReadOnlyError, validateSelectOnly } from '../../src/safety/sql-validator';

test.describe('SQL SELECT-only validator (synthetic queries)', () => {
  const allowed = [
    'SELECT 1',
    'select count(*) as count from orders',
    'SELECT count(*) FROM "order" WHERE status = $1;',
    "SELECT * FROM t WHERE note = 'please delete; drop table x'",
    'SELECT CASE WHEN a > 1 THEN 1 ELSE 0 END FROM t',
    'WITH x AS (SELECT id FROM a) SELECT count(*) FROM x',
    '(SELECT 1) UNION ALL (SELECT 2)',
    'SELECT "update", "delete" FROM t -- comment with DROP TABLE',
    'SELECT /* insert into x */ 1',
    "SELECT $$ DELETE FROM x $$ AS literal",
    "SELECT E'it\\'s ; update' AS s",
  ];
  for (const sql of allowed) {
    test(`allows: ${sql.slice(0, 60)}`, () => {
      const r = validateSelectOnly(sql);
      expect(r.reasons).toEqual([]);
      expect(r.ok).toBe(true);
    });
  }

  const rejected: Array<[string, RegExp]> = [
    ['INSERT INTO t VALUES (1)', /must start with SELECT|INSERT/],
    ['UPDATE t SET a = 1', /UPDATE/],
    ['DELETE FROM t', /DELETE/],
    ['TRUNCATE t', /TRUNCATE/],
    ['DROP TABLE t', /DROP/],
    ['ALTER TABLE t ADD c int', /ALTER/],
    ['CREATE TABLE x (a int)', /CREATE/],
    ['GRANT SELECT ON t TO u', /GRANT/],
    ['SELECT 1; DELETE FROM t', /multiple statements/],
    ['SELECT 1; SELECT 2', /multiple statements/],
    ['WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d', /DELETE/],
    ['WITH u AS (UPDATE t SET a=1 RETURNING *) SELECT 1', /UPDATE/],
    ['SELECT * INTO newtable FROM t', /INTO/],
    ['SELECT * FROM t FOR UPDATE', /row-locking|UPDATE/],
    ['SELECT * FROM t FOR SHARE', /row-locking/],
    ['SELECT * FROM t FOR NO KEY UPDATE', /row-locking|UPDATE/],
    ['SELECT pg_sleep(10)', /pg_sleep/],
    ['SELECT pg_terminate_backend(123)', /pg_terminate_backend/],
    ["SELECT set_config('x','y',false)", /set_config/],
    ["SELECT nextval('seq')", /nextval/],
    ["SELECT lo_import('/etc/passwd')", /lo_import/],
    ["SELECT * FROM dblink('h','DELETE FROM t')", /dblink/],
    ['COPY t TO STDOUT', /must start|COPY/],
    ['EXPLAIN ANALYZE DELETE FROM t', /must start|ANALYZE|DELETE/],
    ['CALL proc()', /must start|CALL/],
    ['DO $$ BEGIN DELETE FROM t; END $$', /must start|DO/],
    ['SET ROLE admin', /must start|SET/],
    ['BEGIN; DELETE FROM t; COMMIT', /must start|multiple/],
    ['SELECT 1 /* unterminated', /unterminated/],
    ["SELECT 'unterminated", /unterminated/],
    ['', /empty/],
    ['   ', /empty/],
  ];
  for (const [sql, reason] of rejected) {
    test(`rejects: ${sql.slice(0, 60) || '<empty>'}`, () => {
      const r = validateSelectOnly(sql);
      expect(r.ok).toBe(false);
      expect(r.reasons.join(' | ')).toMatch(reason);
    });
  }

  test('assertSelectOnly throws SqlNotReadOnlyError', () => {
    expect(() => assertSelectOnly('DELETE FROM t')).toThrow(SqlNotReadOnlyError);
    expect(() => assertSelectOnly('SELECT 1')).not.toThrow();
  });
});
