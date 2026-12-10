import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
import type { RoleKey } from '../../src/config/env';
// GET only API probe. V2_ROLE, V2_GETS ('|' separated), V2_OUT
test('v2 api probe', async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await openV2Session(browser, (process.env.V2_ROLE ?? 'transporter') as RoleKey);
  if ('error' in s) throw new Error(s.error);
  const out: any[] = [];
  for (const p of (process.env.V2_GETS ?? '').split('|').filter(Boolean)) { const r = await apiGet(s, p); out.push({ p, status: r.status, json: r.json }); }
  fs.writeFileSync(`/tmp/qa-probe/${process.env.V2_OUT ?? 'api'}.json`, JSON.stringify(out, null, 1));
  await s.close();
});
