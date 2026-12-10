import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
// QC-036 recheck: Invoice Per Periode form up to the price block; NEVER click Simpan (GET only).
const SHIPPER = 'PT. Jaya Sakti Mandiri Abadi';
const BACK = Number(process.env.BACK ?? 2); // months back from current calendar month
const LAST = Number(process.env.LAST ?? 31);
test('qc036 periode', async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await openV2Session(browser, 'transporter');
  if ('error' in s) throw new Error(s.error);
  const page = s.page;
  await page.goto('/vendor-portal/monitoring-invoice'); await page.waitForTimeout(3000);
  await page.getByRole('button', { name: 'Invoice Per Periode', exact: true }).click(); await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Buat Invoice', exact: true }).click(); await page.waitForTimeout(2500);
  await page.locator("button:has-text('Pilih Shipper') >> visible=true").last().click();
  await page.locator("input[placeholder='Cari...']").last().pressSequentially('Jaya Sakti', { delay: 30 }); await page.waitForTimeout(1200);
  await page.locator(`text="${SHIPPER}" >> visible=true`).last().click(); await page.waitForTimeout(1200);
  await page.locator("button:has-text('DD/MM/YYYY - DD/MM/YYYY') >> visible=true").last().click(); await page.waitForTimeout(1000);
  for (let k = 0; k < BACK; k++) {
    await page.evaluate(() => {
      const sp = [...document.querySelectorAll('span')].find((e) => (e as HTMLElement).offsetParent !== null && /^(January|February|March|April|May|June|July|August|September|October|November|December|Januari|Februari|Maret|Mei|Juni|Juli|Agustus|Oktober|Desember)$/.test((e.textContent ?? '').trim()));
      let p: Element | null = sp ?? null;
      for (let i = 0; i < 4 && p; i++) { p = p.parentElement; const c = p?.querySelector('svg'); if (c?.parentElement) { c.parentElement.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); (c.parentElement as HTMLElement).click(); return; } }
    });
    await page.waitForTimeout(800);
  }
  const month = await page.evaluate(() => [...document.querySelectorAll('span')].filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => (e.textContent ?? '').trim()).filter((t) => /^[A-Za-z]{3,}$/.test(t)).slice(0, 3));
  await page.locator('text="1" >> visible=true').first().click();
  await page.locator(`text="${LAST}" >> visible=true`).first().click();
  await page.waitForTimeout(3000);
  const pick = await page.evaluate(() => { const t = document.body.innerText; const i = t.lastIndexOf('Pilih Order'); return t.slice(i, i + 1500).replace(/\s+/g, ' '); });
  await page.screenshot({ path: '/tmp/qa-probe/qc036-periode-pilih.png', fullPage: true });
  await page.getByRole('button', { name: 'Lanjutkan', exact: true }).last().click(); await page.waitForTimeout(4000);
  const price = await page.evaluate(() => { const t = document.body.innerText; const i = t.indexOf('Harga DPP'); return t.slice(Math.max(0, i - 300), i + 300).replace(/\s+/g, ' '); });
  await page.screenshot({ path: '/tmp/qa-probe/qc036-periode-form.png', fullPage: true });
  fs.writeFileSync('/tmp/qa-probe/qc036-periode.json', JSON.stringify({ month, pick, price, writes: s.writes.map((w) => `${w.method} ${w.path}`) }, null, 1));
  await s.close();
});
