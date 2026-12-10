import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP9-ORDER-DATES (GET only): latest 300 admin orders with every scalar field (date fields) to explain dashboard monthly totals. */
test('STEP9-ORDER-DATES', async ({ browser }, info) => {
  tagTest(info, 'STEP9-ORDER-DATES', { module: 'V2 order dates for dashboard check', layers: ['API'], roles: ['platform_admin'] });
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  await v.page.goto('/order'); await settle(v.page, 3000);
  const rows: unknown[] = [];
  for (let pg = 1; pg <= 3; pg++) { const r = await apiGet(v, `/api/order?page=${pg}&limit=100`); rows.push(...((r.json?.data as unknown[]) ?? [])); }
  const scal = rows.map((o: any) => Object.fromEntries(Object.entries(o).filter(([, x]) => x === null || typeof x !== 'object')));
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step9-order-dates.json'), JSON.stringify(scal));
  await v.close();
  declareStatus(info, 'PASSED', `${scal.length}`);
});
