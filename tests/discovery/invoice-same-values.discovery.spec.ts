import fs from 'node:fs';
import { test, type Page } from '@playwright/test';
import { test as v2test } from '../../src/fixtures/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials } from '../../src/config/env';
import { openV2Session } from '../../src/fixtures/v2-session';

// Fill "Buat Invoice" with the SAME DPP / PPN / PPh in legacy Laut, legacy Darat and V2; read the totals; NEVER save.
const OUT = '/tmp/qa-probe/same-values.json';
const EXTRA = '2180000';
const rd = () => (fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {});
const wr = (k: string, v: unknown) => fs.writeFileSync(OUT, JSON.stringify({ ...rd(), [k]: v }, null, 1));
const priceBlock = async (page: Page, from: string) => { const t = (await page.locator('body').innerText()).replace(/\s+/g, ' '); const i = t.indexOf(from); return t.slice(i, i + 700); };

for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  test(`legacy ${sys}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const c = sys === 'laut' ? getRoleCredentials('transporter')! : { username: process.env.PHBID_TRANSPORTER_DARAT_USERNAME!, password: process.env.PHBID_TRANSPORTER_DARAT_PASSWORD! };
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    const posts: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET') posts.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    if (!(await legacyLogin(page, sys, baseUrl, c)).ok) throw new Error('login');
    await page.goto(new URL(sys === 'laut' ? 'order/buatinvoice/1470' : 'home/buatinvoice/2673', baseUrl).toString());
    await page.waitForTimeout(3000);
    const sfx = sys === 'laut' ? '' : '_1';
    const setNum = async (name: string, v: string) => { const l = page.locator(`#${name}`).first(); await l.click(); await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace'); await l.pressSequentially(v, { delay: 30 }); await l.press('Tab'); };
    if (sys === 'darat') {
      await page.getByText('Tambah Biaya Lainnya').first().click();
      await page.waitForTimeout(800);
      await page.getByRole('textbox', { name: 'Masukkan Nama Biaya' }).last().fill('QA-TEST biaya lainnya');
      const nil = page.getByRole('textbox', { name: 'Harga' }).last();
      await nil.click(); await nil.pressSequentially(EXTRA, { delay: 20 }); await nil.dispatchEvent('keyup'); await nil.dispatchEvent('change');
    }
    if ((await page.locator(`#ppn${sfx}`).first().inputValue()) !== '1,1') await setNum(`ppn${sfx}`, '1,1');
    if ((await page.locator(`#pph${sfx}`).first().inputValue()) !== '2') await setNum(`pph${sfx}`, '2');
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.waitForTimeout(1500);
    const items = await page.getByRole("textbox", { name: "Harga" }).evaluateAll((e) => e.map((x) => (x as HTMLInputElement).value));
    wr(sys, { items, ppn: await page.locator(`#ppn${sfx}`).first().inputValue(), pph: await page.locator(`#pph${sfx}`).first().inputValue(), screen: await priceBlock(page, 'INFORMASI HARGA'), nonGet: posts });
    await page.screenshot({ path: `data/extracts/invoice-same-values-legacy-${sys}.png`, fullPage: true });
    await context.close();
  });
}

v2test('v2', async ({ browser }) => {
  v2test.setTimeout(300_000);
  const s = await openV2Session(browser, 'transporter');
  if ('error' in s) throw new Error(s.error);
  const page = s.page;
  await page.goto('/vendor-portal/order/96d77c8f-98a8-50ab-bfdf-f5551d3b5216/proses-invoice/buat-invoice');
  await page.waitForTimeout(5000);
  const before = 0;
  const opts: string[] = [];
  const info = { opts }; const nameIdx = -1; const priceIdx = -1;
  await page.waitForTimeout(1500);
  wr('v2', { inputsBefore: before, rowInputs: info, nameIdx, priceIdx, screen: await priceBlock(page, 'Informasi Harga'), writes: s.writes.map((w) => `${w.method} ${w.path}`) });
  await page.screenshot({ path: 'data/extracts/invoice-same-values-v2.png', fullPage: true });
  await s.close();
});
