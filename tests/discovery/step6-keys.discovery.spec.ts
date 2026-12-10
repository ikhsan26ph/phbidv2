import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP6-KEYS (GET only): legacy* fields in V2 penugasan detail / events responses. */
test('STEP6-KEYS', async ({ browser }, info) => {
  tagTest(info, 'STEP6-KEYS', { module: 'V2 / penugasan legacy keys', layers: ['API'], roles: ['platform_admin'] });
  test.setTimeout(5 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as Exclude<typeof s, { error: string }>;
  const got: Record<string, unknown> = {};
  v.page.on('response', async (r) => { const u = new URL(r.url()); if (/penugasan-tracking\/[^/]+\/(detail|events)$/.test(u.pathname)) { try { got[u.pathname.split('/').pop()!] = await r.json(); } catch { /* */ } } });
  await v.page.goto('/penugasan-tracking/6a611f4f-a3d1-57ea-ac70-d95ef4311292', { waitUntil: 'domcontentloaded' });
  await settle(v.page, 4000);
  const legacy: string[] = [];
  const walk = (o: unknown, p: string) => { if (o && typeof o === 'object') for (const [k, val] of Object.entries(o as Record<string, unknown>)) { const q = `${p}.${k}`; if (/legacy/i.test(k)) legacy.push(`${q}=${JSON.stringify(val)}`); walk(val, q); } };
  walk(got, '');
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step6-keys.json'), JSON.stringify({ legacy, detail: got.detail }, null, 2));
  await v.close();
  declareStatus(info, 'PASSED', 'keys');
});
