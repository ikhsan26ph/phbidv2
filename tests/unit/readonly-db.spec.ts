import { test, expect } from '@playwright/test';
import { DbNotSelectOnlyError, ReadOnlyDb, type ClientFactory } from '../../src/db/readonly-db';
import { SqlNotReadOnlyError } from '../../src/safety/sql-validator';

/** Fake pg factory: records every statement; never touches a real database. */
function fakeFactory(opts: { writable?: string[]; superuser?: boolean; failOn?: RegExp } = {}) {
  const log: string[] = [];
  let connects = 0;
  let released = 0;
  const factory: ClientFactory = {
    connect: async () => {
      connects++;
      return {
        query: async (text: string) => {
          log.push(text.replace(/\s+/g, ' ').trim());
          if (opts.failOn?.test(text)) throw new Error('boom');
          if (text.includes('pg_roles')) return { rows: [{ u: 'qa_ro', rolsuper: !!opts.superuser, rolcreatedb: false, rolcreaterole: false, ro: 'on' }] };
          if (text.includes('has_table_privilege')) return { rows: (opts.writable ?? []).map((t) => ({ t })) };
          return { rows: [{ count: '42' }] };
        },
        release: () => {
          released++;
        },
      };
    },
    end: async () => undefined,
  };
  return { factory, log, stats: () => ({ connects, released }) };
}

test('non-SELECT SQL is rejected before any connection is opened', async () => {
  const f = fakeFactory();
  const db = new ReadOnlyDb(f.factory);
  await expect(db.select('DELETE FROM orders')).rejects.toThrow(SqlNotReadOnlyError);
  await expect(db.select('SELECT 1; DROP TABLE x')).rejects.toThrow(SqlNotReadOnlyError);
  expect(f.stats().connects).toBe(0);
  expect(f.log).toEqual([]);
});

test('SELECT runs inside READ ONLY transaction and is always rolled back', async () => {
  const f = fakeFactory();
  const db = new ReadOnlyDb(f.factory);
  const rows = await db.select<{ count: string }>('SELECT count(*) AS count FROM t WHERE a = $1', [1]);
  expect(rows[0].count).toBe('42');
  const userIdx = f.log.findIndex((s) => s.startsWith('SELECT count(*) AS count FROM t'));
  expect(f.log[userIdx - 1]).toMatch(/^BEGIN TRANSACTION .*READ ONLY$/);
  expect(f.log[userIdx + 1]).toBe('ROLLBACK');
  // privilege verification happened first, also read-only + rolled back
  expect(f.log[0]).toMatch(/READ ONLY/);
  expect(f.log.some((s) => s.includes('has_table_privilege'))).toBe(true);
  expect(f.stats().connects).toBe(f.stats().released);
});

test('account with write privileges is refused; user SQL never executed', async () => {
  const f = fakeFactory({ writable: ['public.orders'] });
  const db = new ReadOnlyDb(f.factory, { requireSelectOnly: true });
  await expect(db.select('SELECT 1')).rejects.toThrow(DbNotSelectOnlyError);
  expect(f.log).not.toContain('SELECT 1');
});

test('superuser is refused', async () => {
  const f = fakeFactory({ superuser: true });
  const db = new ReadOnlyDb(f.factory);
  await expect(db.select('SELECT 1')).rejects.toThrow(DbNotSelectOnlyError);
});

test('rollback + release happen even when the query fails', async () => {
  const f = fakeFactory({ failOn: /FROM broken/ });
  const db = new ReadOnlyDb(f.factory);
  await expect(db.select('SELECT * FROM broken')).rejects.toThrow('boom');
  expect(f.log[f.log.length - 1]).toBe('ROLLBACK');
  expect(f.stats().connects).toBe(f.stats().released);
});

test('verifyPrivileges reports select-only account', async () => {
  const f = fakeFactory();
  const rep = await new ReadOnlyDb(f.factory).verifyPrivileges();
  expect(rep).toMatchObject({ currentUser: 'qa_ro', selectOnly: true, sessionReadOnly: true, writableTables: [] });
});
