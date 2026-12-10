import { test } from '../../src/fixtures/test';
import type { Browser } from '@playwright/test';
import { addFinding, block, notExecuted, notExecutedReadOnly, tagTest } from '../../src/fixtures/status';
import { REHEARSAL_SCENARIOS } from '../../src/scenarios/rehearsal-catalog';
import { IMPLEMENTATIONS } from '../../src/scenarios/rehearsal-impl';
import { getRoleCredentials, type RoleKey } from '../../src/config/env';
import { openV2Session, type V2Session } from '../../src/fixtures/v2-session';
import { ANN } from '../../src/reporting/annotations';
import { MUTATION_IMPLEMENTATIONS } from '../../src/scenarios/mutation-impl';
import { isStagingHost } from '../../src/safety/readonly-policy';

/**
 * Rehearsal scenarios RH-01..RH-29 (guide §3).
 *
 * Gate order (no gate is bypassed to obtain a Passed status):
 *   1. REQUIRES_MUTATION        -> NOT_EXECUTED_READ_ONLY, unless STAGING_WRITE_APPROVED=true, the API host is staging and a
 *      mutation implementation exists (user approval 2026-11-25: writes allowed on staging only)
 *   2. CONDITIONAL (side effect unverified) -> BLOCKED
 *   3. role credentials / auth exception / GET log mode missing -> BLOCKED
 *   4. automation not implemented -> NOT_EXECUTED
 *   5. run the implementation (read-only); an assertion failure is FAILED, never silently passed
 *
 * V2 sessions: one fresh login per role per run, shared by the scenarios of that run (saved sessions go stale).
 * Document notes (e.g. "perilaku saat ini") are emitted as clarification findings, never as bugs.
 */
const sessions = new Map<RoleKey, V2Session>();
const writeSessions = new Map<RoleKey, V2Session>();

async function getWriteSession(browser: Browser, info: Parameters<typeof block>[0], role: RoleKey): Promise<V2Session> {
  const cached = writeSessions.get(role);
  if (cached) return noteAccount(info, cached);
  const s = await openV2Session(browser, role, { writes: true });
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  if (!sess.loginOk) {
    await sess.close();
    block(info, `write session login for ${role} not established (ended at ${sess.landingPath})`);
  }
  writeSessions.set(role, sess);
  return noteAccount(info, sess);
}

/** Guide §5 "Akun dan organisasi": role + organisation name, never username or password. */
function noteAccount(info: Parameters<typeof block>[0], s: V2Session): V2Session {
  info.annotations.push({ type: ANN.account, description: JSON.stringify({ role: s.role, organization: s.organization() ?? null }) });
  return s;
}

async function getSession(browser: Browser, info: Parameters<typeof block>[0], role: RoleKey): Promise<V2Session> {
  const cached = sessions.get(role);
  if (cached) return noteAccount(info, cached);
  const s = await openV2Session(browser, role);
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  if (!sess.loginOk) {
    addFinding(info, { rootCauseKey: `login-not-established-${role}`, classification: 'AUTH_ISSUE', title: `Login ${role} tidak berhasil (HTTP ${sess.loginStatus ?? 'tanpa respons'}, halaman akhir ${sess.landingPath})`, references: [`AUTH-LOGIN-${role}`], source: 'runtime' });
    await sess.close();
    block(info, `login for ${role} not established (ended at ${sess.landingPath})`);
  }
  sessions.set(role, sess);
  return noteAccount(info, sess);
}

test.afterAll(async () => {
  for (const s of [...sessions.values(), ...writeSessions.values()]) await s.close().catch(() => undefined);
  sessions.clear();
  writeSessions.clear();
});

test.describe('Rehearsal (guide §3)', () => {
  for (const s of REHEARSAL_SCENARIOS) {
    test(`${s.id} ${s.name}`, async ({ appConfig, browser }, info) => {
      tagTest(info, s.id, { module: s.module, layers: s.layers, roles: s.roles });
      test.setTimeout(420_000);

      for (const n of s.documentNotes ?? []) {
        addFinding(info, { rootCauseKey: n.rootCauseKey, classification: n.kind, title: n.text, expected: s.expectedResult, references: [s.id], source: 'document' });
      }
      const mutImpl = Object.prototype.hasOwnProperty.call(MUTATION_IMPLEMENTATIONS, s.id) ? MUTATION_IMPLEMENTATIONS[s.id] : undefined;
      const writesOk = appConfig.guard.stagingWriteApproved && isStagingHost(appConfig.apiBaseUrl);
      if (s.readOnly === 'REQUIRES_MUTATION' && !(mutImpl && writesOk)) notExecutedReadOnly(info, s.readOnlyNotes);
      if (s.readOnly === 'CONDITIONAL') block(info, `side effect of a step not yet verified: ${s.readOnlyNotes}`);

      const missing = s.roles.filter((r) => !getRoleCredentials(r));
      const reasons: string[] = [];
      if (missing.length) reasons.push(`credentials not configured for role(s): ${missing.join(', ')}`);
      if (!appConfig.guard.authPostApproved || appConfig.guard.authExceptions.length === 0) reasons.push('auth POST exception not approved (login/refresh side effects unknown)');
      if (appConfig.guard.unverifiedGet !== 'log') reasons.push('GUARD_UNVERIFIED_GET=log not configured (V2 pages need unverified API GETs)');
      if (reasons.length) block(info, reasons.join(' | '));

      if (s.readOnly === 'REQUIRES_MUTATION' && mutImpl) {
        await mutImpl({ info, session: (role) => getSession(browser, info, role), writeSession: (role) => getWriteSession(browser, info, role) });
        return;
      }
      const impl = s.implemented ? IMPLEMENTATIONS[s.id] : undefined;
      if (!impl) notExecuted(info, 'automated check not implemented yet');

      await impl!({ info, session: (role) => getSession(browser, info, role) });
    });
  }
});
