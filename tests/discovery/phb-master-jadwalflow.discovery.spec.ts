import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
/** PHB-MASTER-JADWALFLOW (READ-ONLY, writes blocked): transporter penawaran detail -> Tambah Jadwal form. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const ID = process.env.PW_ID ?? '';
let page: Page; const out: Record<string, unknown> = {};
const js = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());
async function snap(k: string) {
  out[k] = await page.evaluate(() => { const vis = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('aside, header'); return { url: location.pathname + location.search, headings: [...document.querySelectorAll('h1,h2,h3,h4')].filter(vis).map((h) => (h.textContent ?? '').trim()), labels: [...document.querySelectorAll('label')].filter(vis).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()), buttons: [...new Set([...document.querySelectorAll('button, a')].filter(vis).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60))], inputs: [...document.querySelectorAll('input, textarea')].filter(vis).map((i) => `${(i as HTMLInputElement).type}:${i.getAttribute('placeholder') ?? ''}`) }; });
  fs.writeFileSync(path.join(DIR, 'jadwalflow.json'), JSON.stringify(out, null, 1));
  await page.screenshot({ path: path.join(DIR, `jadwalflow-${k}.png`), fullPage: true }).catch(() => undefined);
}
test('PHB-MASTER-JADWALFLOW', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-JADWALFLOW', { module: 'peta tambah jadwal (read-only)', layers: ['UI'], roles: ['transporter'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'transporter'); if ('error' in s) block(info, s.error); const S = s as V2Session; page = S.page;
  for (const u of [`/vendor-portal/penawaran/${ID}/jadwal`, `/vendor-portal/penawaran/${ID}/jadwal/tambah`]) { await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000); await snap(u.split('/').slice(-2)[0]); }
  await page.goto(`/vendor-portal/penawaran/${ID}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
  const tj = page.locator('button:visible, a:visible').filter({ hasText: /Tambah Jadwal|Input Jadwal/i }).first();
  out.tj = await tj.count();
  if (await tj.count()) { await js(tj); await settle(page, 3000); await snap('tambah-jadwal'); }
  out.writes = S.writes.map((w) => `${w.method} ${w.path}`);
  fs.writeFileSync(path.join(DIR, 'jadwalflow.json'), JSON.stringify(out, null, 1));
  await S.close(); declareStatus(info, 'PASSED', 'discovery (read-only)');
});
