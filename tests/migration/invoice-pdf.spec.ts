import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page, Response } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/**
 * STEP7-INVOICE-PDF ("cetak ulang", user approval 2026-11-27 "oke jalankan dulu"). For each invoice sample:
 * /monitoring-invoice → filter ID Order → row of the invoice → Aksi → **Lihat Invoice** only (GET .../view; server builds the PDF).
 * Never clicks Download / Tandai Lunas / Hapus. Saves the PDF bytes from the API response to data/extracts/step7-pdf/.
 */
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const PDF_DIR = path.join(DIR, 'step7-pdf');
const ONLY = (process.env.INVOICE_NO ?? '').split(',').filter(Boolean);
type Row = Record<string, string>;
function readCsv(file: string): Row[] {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const split = (l: string) => { const o: string[] = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
  const h = split(head);
  return lines.map((l) => Object.fromEntries(split(l).map((x, i) => [h[i], x])));
}

async function openList(page: Page, orderCode: string) {
  await page.goto('/monitoring-invoice', { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
  await settle(page, 2000);
  await page.getByRole('button', { name: /^Filter\b/ }).first().click({ timeout: 15_000 }).catch(() => undefined);
  const box = page.getByPlaceholder('Masukkan ID Order', { exact: true }).first();
  await box.fill(orderCode).catch(() => undefined);
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Terapkan' }).first().click({ timeout: 10_000 }).catch(() => undefined);
  await settle(page, 2000);
  await page.getByRole('button', { name: /^Filter\b/ }).first().click().catch(() => undefined); // close panel
  await settle(page, 800);
}

test('STEP7-INVOICE-PDF', async ({ browser }, info) => {
  tagTest(info, 'STEP7-INVOICE-PDF', { module: 'Migrasi / step 7 PDF invoice (cetak ulang)', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(2 * 60 * 60_000);
  fs.mkdirSync(PDF_DIR, { recursive: true });
  let rows = readCsv(path.join(DIR, 'step2-sampel.csv')).filter((r) => r.menu === 'Invoice');
  if (ONLY.length) rows = rows.filter((r) => ONLY.includes(r.no));
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  if (!v.loginOk) block(info, 'login');
  const page = v.page;
  const out: unknown[] = [];
  for (const r of rows) {
    const rec: Record<string, unknown> = { no: r.no, sys: r.sys, nomorInvoice: r.legacyId, orderCode: r.v2Code, v2Id: r.v2Id };
    const apis: Array<{ m: string; p: string; st: number; ct: string }> = [];
    let pdf: Buffer | null = null;
    const errBodies: string[] = [];
    const onResp = async (resp: Response) => {
      const u = resp.url();
      if (!u.includes('/api/') || /system\/status/.test(u)) return;
      const ct = resp.headers()['content-type'] ?? '';
      apis.push({ m: resp.request().method(), p: new URL(u).pathname.replace(/[0-9a-f-]{36}/g, '<id>'), st: resp.status(), ct });
      if (/pdf|octet/.test(ct) && resp.status() < 400) pdf = await resp.body().catch(() => null);
      else if (resp.status() >= 400) errBodies.push(`${resp.status()} ${(await resp.text().catch(() => '')).slice(0, 300)}`);
    };
    const popups: string[] = [];
    const onPage = async (p: Page) => { popups.push(p.url()); };
    page.on('response', onResp);
    page.context().on('page', onPage);
    try {
      await openList(page, r.v2Code);
      const row = page.locator('tbody tr').filter({ has: page.getByText(r.legacyId, { exact: true }) }).first();
      rec.rowFound = (await row.count()) > 0;
      if (rec.rowFound) {
        const before = await page.evaluate(() => document.body.innerText);
        await row.locator('button[title="Aksi"], button[aria-label="Aksi"]').first().click({ timeout: 10_000 });
        await page.getByText('Lihat Invoice', { exact: true }).first().click({ timeout: 8000 });
        const seen = new Set<string>();
        for (let i = 0; i < 40 && !pdf; i++) {
          await page.waitForTimeout(250);
          const txt = await page.evaluate(() => document.body.innerText);
          for (const l of txt.split('\n').map((x) => x.trim())) if (l && !before.includes(l)) seen.add(l);
        }
        await page.waitForTimeout(1500);
        rec.newText = [...seen].slice(0, 8);
        // PDF opened in a tab as a URL (not via API body)?
        for (const p of page.context().pages()) {
          if (p === page) continue;
          await p.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => undefined);
          popups.push(`now:${p.url()}`);
          await p.close().catch(() => undefined);
        }
      }
    } catch (e) { rec.error = String(e).slice(0, 300); }
    page.off('response', onResp);
    page.context().off('page', onPage);
    rec.apis = apis; rec.errBodies = errBodies; rec.popups = popups;
    if (pdf) { const f = `${r.no}-${r.v2Code}.pdf`; fs.writeFileSync(path.join(PDF_DIR, f), pdf); rec.pdfFile = f; rec.pdfBytes = (pdf as Buffer).length; }
    out.push(rec);
    fs.writeFileSync(path.join(DIR, 'invoice-pdf.json'), JSON.stringify(out, null, 1));
    await page.keyboard.press('Escape').catch(() => undefined);
  }
  await v.close();
  const ok = out.filter((x: any) => x.pdfFile).length;
  declareStatus(info, ok === out.length ? 'PASSED' : 'PARTIAL', `${ok}/${out.length} PDF terbuka`);
});
