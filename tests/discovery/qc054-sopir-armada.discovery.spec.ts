import fs from 'node:fs';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, tagTest } from '../../src/fixtures/status';

/**
 * QC-054 follow-up (navigation + GET only, V2 admin, no clicks):
 *  A. sopir/armada: for every penugasan of orders that belonged to a lost transporter account
 *     (data/extracts/qc054-sopir-targets.json), open /penugasan-tracking/<id> and keep the detail JSON
 *     (armada, sopir, armadaMuat/sopirMuat, armadaBongkar/sopirBongkar, nomorKontainer, vendor).
 *  B. penawaran status: for the Laut/Darat lelang in qc054-v2-targets.json, keep the full GET /api/lelang/<id> data
 *     (all keys) so INPUT_HARGA vs INPUT_PENAWARAN can be explained.
 * Output: data/extracts/qc054-sopir-armada-v2.json, data/extracts/qc054-lelang-full-v2.json
 */
test('QC-054: V2 penugasan sopir/armada + full lelang detail', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC054-SOPIR', { module: 'Migrasi akun', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(3600_000);
  const targets = JSON.parse(fs.readFileSync('data/extracts/qc054-sopir-targets.json', 'utf8')) as Array<any>;
  const lelang = [...new Set((JSON.parse(fs.readFileSync('data/extracts/qc054-v2-targets.json', 'utf8')) as Array<any>).map((t) => t.v2Id as string))];
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  const pen: Record<string, unknown> = {};
  const lel: Record<string, unknown> = {};
  try {
    if (!sess.loginOk) block(info, `login not established (${sess.landingPath})`);
    const { page } = sess;
    const grab = async (url: string, re: RegExp) => {
      const got: Record<string, unknown> = {};
      const on = async (r: import('@playwright/test').Response) => {
        const p = new URL(r.url()).pathname;
        if (r.request().method() === 'GET' && re.test(p)) got[p] = { status: r.status(), body: await r.json().catch(() => null) };
      };
      page.on('response', on);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
      await settle(page, 3500);
      page.off('response', on);
      return got;
    };
    const save = () => {
      fs.writeFileSync('data/extracts/qc054-sopir-armada-v2.json', JSON.stringify({ at: new Date().toISOString(), pen }, null, 1));
      fs.writeFileSync('data/extracts/qc054-lelang-full-v2.json', JSON.stringify({ at: new Date().toISOString(), lel }, null, 1));
    };
    for (const t of targets) for (const p of t.penugasan) { pen[p.id] = await grab(`/penugasan-tracking/${p.id}`, /penugasan-tracking\/[^/]+\/detail$/); save(); }
    for (const id of lelang) { lel[id] = await grab(`/lelang/${id}`, new RegExp(`/api/lelang/${id}`)); save(); }
  } finally {
    fs.writeFileSync('data/extracts/qc054-sopir-armada-v2.json', JSON.stringify({ at: new Date().toISOString(), pen }, null, 1));
    fs.writeFileSync('data/extracts/qc054-lelang-full-v2.json', JSON.stringify({ at: new Date().toISOString(), lel }, null, 1));
    await sess.context.close();
  }
});
