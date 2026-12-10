import fs from 'node:fs';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, tagTest } from '../../src/fixtures/status';

/**
 * Status penawaran (V2 admin; GET + clicks on "Penawaran"/"Lihat Penawaran" tabs/buttons only, guard blocks writes):
 * open /lelang/<id>, click the penawaran view, keep every same-origin /api GET JSON seen + visible text.
 * IDs: QC054_LELANG_IDS (V2 lelang ids). Output: data/extracts/qc054-lihat-penawaran.json
 */
test('QC-054: V2 lihat penawaran', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC054-LIHAT-PENAWARAN', { module: 'Lelang', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(30 * 60_000);
  const ids = (process.env.QC054_LELANG_IDS ?? '').split(',').filter(Boolean);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  const out: Record<string, unknown> = {};
  try {
    const { page } = sess;
    for (const id of ids) {
      const apis: Array<{ p: string; st: number; body: unknown }> = [];
      const on = async (r: import('@playwright/test').Response) => {
        const u = new URL(r.url());
        if (r.request().method() === 'GET' && u.pathname.startsWith('/api/') && !/notifications|auth|setting|me\//.test(u.pathname)) apis.push({ p: u.pathname + u.search, st: r.status(), body: await r.json().catch(() => null) });
      };
      page.on('response', on);
      await page.goto(`/lelang/${id}`, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
      await settle(page, 3000);
      const clicked: string[] = [];
      const cands = page.locator('button, a, [role="tab"]').filter({ hasText: /Penawaran/i });
      const n = await cands.count();
      for (let i = 0; i < n; i++) {
        const t = ((await cands.nth(i).innerText().catch(() => '')) || '').trim();
        if (!/^(Lihat )?Penawaran\b|Daftar Penawaran|Riwayat Penawaran/i.test(t) || /kirim|batal|hapus|ubah|tambah|simpan|nego/i.test(t)) continue;
        await cands.nth(i).click({ timeout: 5000 }).catch(() => undefined);
        clicked.push(t);
        await settle(page, 2500);
      }
      const text = (await page.locator('body').innerText().catch(() => '')).slice(0, 8000); const buttons = await page.locator('button, a[href], [role="tab"]').evaluateAll((els) => els.map((e) => ((e as HTMLElement).innerText || '').trim() + ' -> ' + (e.getAttribute('href') ?? '')).filter((x) => x.length > 4));
      page.off('response', on);
      out[id] = { clicked, apis, text, buttons, url: page.url() };
      await page.keyboard.press('Escape').catch(() => undefined);
    }
  } finally {
    fs.writeFileSync('data/extracts/qc054-lihat-penawaran.json', JSON.stringify({ at: new Date().toISOString(), out, blocked: sess.guard?.blocked?.().map((e: any) => `${e.method} ${e.url}`) }, null, 1));
    await sess.context.close();
  }
});
