import { test as base, expect, type TestInfo } from '@playwright/test';
import { BrowserReadOnlyGuard } from '../safety/browser-guard';
import { getConfig, getRoleCredentials, type AppConfig, type RoleKey } from '../config/env';
import { matchVerifiedEndpoint } from '../api/endpoint-allowlist';
import { ReadOnlyViolationError } from '../api/readonly-api-client';
import { ATT } from '../reporting/annotations';
import { block } from './status';

export function guardOptionsFrom(cfg: AppConfig) {
  const authExceptions = cfg.guard.authPostApproved ? cfg.guard.authExceptions : [];
  return {
    frontendBaseUrl: cfg.frontendBaseUrl,
    apiBaseUrl: cfg.apiBaseUrl,
    extraAllowedOrigins: cfg.guard.extraAllowedOrigins,
    unverifiedGet: cfg.guard.unverifiedGet,
    isVerifiedApiGet: (method: string, url: string) => Boolean(matchVerifiedEndpoint(method, url, cfg.apiBaseUrl)),
    authExceptions,
  };
}

type Fixtures = {
  appConfig: AppConfig;
  guard: BrowserReadOnlyGuard;
  /** Resolve credentials for a role or BLOCK the test. Does not log in. */
  requireRole: (role: RoleKey) => { username: string; password: string };
};

/**
 * Project test object. Every browser context gets the read-only guard BEFORE any page exists.
 * The built-in `request` fixture is disabled (it bypasses browser routing); use ReadOnlyApiClient.
 */
export const test = base.extend<Fixtures>({
  appConfig: async ({}, use) => {
    await use(getConfig());
  },

  guard: async ({ appConfig }, use, testInfo) => {
    const guard = new BrowserReadOnlyGuard(guardOptionsFrom(appConfig));
    await use(guard);
    await attachGuardLog(guard, testInfo);
  },

  context: async ({ context, guard }, use) => {
    await guard.install(context);
    await use(context);
  },

  request: async ({}, use) => {
    void use;
    throw new ReadOnlyViolationError('The built-in `request` fixture is disabled in this framework. Use ReadOnlyApiClient (GET/HEAD allowlist).');
  },

  requireRole: async ({ appConfig }, use, testInfo) => {
    await use((role: RoleKey) => {
      const creds = getRoleCredentials(role);
      if (!creds) block(testInfo, `credentials for role "${role}" not configured`);
      if (!appConfig.guard.authPostApproved || appConfig.guard.authExceptions.length === 0) {
        block(testInfo, 'auth POST exception not approved/configured (AUTH_POST_APPROVED, AUTH_POST_EXCEPTIONS)');
      }
      return creds!;
    });
  },
});

async function attachGuardLog(guard: BrowserReadOnlyGuard, info: TestInfo): Promise<void> {
  if (guard.events.length === 0 && Object.values(guard.summary()).every((v) => v === 0)) return;
  const blocked = guard.blocked().map((e) => ({ method: e.method, url: e.url, category: e.category }));
  await info.attach(ATT.guardLog, {
    body: JSON.stringify({ summary: guard.summary(), blocked, events: guard.events }, null, 2),
    contentType: 'application/json',
  });
}

export { expect };
