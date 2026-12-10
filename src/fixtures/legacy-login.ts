import type { Page } from '@playwright/test';
import type { LegacySystem } from './legacy';

/**
 * Logs in to a legacy system through its own login form (POST /user/do_login/ or /user/dologin/,
 * allowed only via AUTH_POST_EXCEPTIONS). Returns true when the browser left the login page.
 * Saved legacy sessions were observed to become invalid between runs (suspected session-id regeneration),
 * so extraction tests log in fresh (one login per system per run) instead of reusing storage state.
 */
export async function legacyLogin(page: Page, sys: LegacySystem, baseUrl: string, creds: { username: string; password: string }): Promise<{ ok: boolean; landing: string }> {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.locator('#email').fill(creds.username);
  await page.locator('#password').fill(creds.password);
  await page.locator('button[type=submit]').first().click();
  await page.waitForURL((u) => !/\/user\/login\/?$/.test(u.pathname), { timeout: 25_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  const landing = new URL(page.url()).pathname;
  void sys;
  return { ok: !/\/user\/login\/?$/.test(landing) && !/do_?login/.test(landing), landing };
}
