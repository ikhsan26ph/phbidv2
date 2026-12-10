import fs from 'node:fs';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, tagTest } from '../../src/fixtures/status';

/**
 * QC-054 follow-up (navigation + GET only, V2 admin): for each lelang in data/extracts/qc054-v2-targets.json
 * (legacy lelang where a transporter account missing in V2 was a peserta / input harga), open /lelang/<id> and
 * record data.peserta (vendorId, vendorName, status) + jumlahPenawaran from GET /api/lelang/<id>. No clicks.
 * Output: data/extracts/qc054-v2-peserta.json
 */
test('QC-054: V2 peserta for lelang of missing accounts', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC054-V2PESERTA', { module: 'Migrasi akun', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(3600_000);
  const targets = JSON.parse(fs.readFileSync('data/extracts/qc054-v2-targets.json', 'utf8')) as Array<Record<string, string>>;
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  const out: Record<string, unknown>[] = [];
  try {
    if (!sess.loginOk) block(info, `login not established (${sess.landingPath})`);
    const { page } = sess;
    const seen = new Map<string, unknown>();
    for (const t of targets) {
      if (!seen.has(t.v2Id)) {
        let data: any = null; let status = 0;
        const onResp = async (r: import('@playwright/test').Response) => {
          if (r.request().method() === 'GET' && new URL(r.url()).pathname === `/api/lelang/${t.v2Id}`) { status = r.status(); data = await r.json().catch(() => null); }
        };
        page.on('response', onResp);
        await page.goto(`/lelang/${t.v2Id}`, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
        await settle(page, 4000);
        page.off('response', onResp);
        const d = data?.data ?? {};
        seen.set(t.v2Id, { status, jumlahPeserta: d.jumlahPeserta, jumlahPenawaran: d.jumlahPenawaran, peserta: (d.peserta ?? []).map((p: any) => ({ vendorId: p.vendorId, vendorName: p.vendorName, status: p.status, keys: Object.keys(p) })) });
      }
      out.push({ ...t, v2: seen.get(t.v2Id) });
    }
  } finally {
    fs.writeFileSync('data/extracts/qc054-v2-peserta.json', JSON.stringify({ at: new Date().toISOString(), out }, null, 1));
    await sess.context.close();
  }
});
