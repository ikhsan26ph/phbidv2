import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
import type { RoleKey } from '../../src/config/env';
// GET only: save JS chunks loaded on V2 pages, to find routes/actions (no clicks that write).
test('v2 js harvest', async ({ browser }) => {
  test.setTimeout(400_000);
  const s = await openV2Session(browser, (process.env.V2_ROLE ?? 'transporter') as RoleKey);
  if ('error' in s) throw new Error(s.error);
  fs.mkdirSync('/tmp/qa-probe/v2js', { recursive: true });
  s.page.on('response', async (r) => {
    if (r.url().endsWith('.js')) { try { fs.writeFileSync('/tmp/qa-probe/v2js/' + r.url().split('/').pop(), await r.body()); } catch {} }
  });
  for (const p of (process.env.V2_PATHS ?? '').split(',').filter(Boolean)) { await s.page.goto(p); await s.page.waitForTimeout(5000); }
  await s.close();
});
