import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/**
 * STEP7-INVOICE (user plan 2026-11-26, step 7). Read-only: GET list only, NO PDF (Lihat/Download Invoice not clicked).
 * For each invoice sample in step2-sampel.csv: V2 /monitoring-invoice filtered by No. Invoice, then by ID Order
 * (to find other invoices of the same order, e.g. biaya tambahan). Captures list API JSON + row text.
 * Output: data/extracts/invoice-check.json
 */
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const ONLY = (process.env.INVOICE_NO ?? '').split(',').filter(Boolean);
type Row = Record<string, string>;
function readCsv(file: string): Row[] {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const split = (l: string) => { const o: string[] = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
  const h = split(head);
  return lines.map((l) => Object.fromEntries(split(l).map((x, i) => [h[i], x])));
}

async function filterBy(v: V2Session, placeholder: string, value: string) {
  const page = v.page;
  for (let attempt = 1; attempt <= 2; attempt++) {
    await page.goto('/monitoring-invoice', { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
    await settle(page, 2000);
    await page.getByRole('button', { name: /^Filter\b/ }).first().click({ timeout: 15_000 }).catch(() => undefined);
    const box = page.getByPlaceholder(placeholder, { exact: true }).first();
    if (!(await box.isVisible().catch(() => false))) { await page.getByRole('button', { name: /^Filter\b/ }).first().click().catch(() => undefined); }
    await box.fill('').catch(() => undefined);
    await box.fill(value).catch(() => undefined);
    await page.waitForTimeout(700);
    const key = placeholder.includes('Invoice') ? 'nomorInvoice=' : 'orderCode';
    const respP = page.waitForResponse((r) => r.request().method() === 'GET' && /\/api\/monitoring-invoice\?/.test(r.url()) && r.url().includes(encodeURIComponent(value).slice(0, 8)), { timeout: 30_000 }).catch(() => null);
    await page.getByRole('button', { name: 'Terapkan' }).first().click({ timeout: 10_000 }).catch(() => undefined);
    const resp = await respP;
    let json: unknown = null;
    if (resp) { try { json = await resp.json(); } catch { /* */ } }
    await page.getByRole('button', { name: /^Filter\b/ }).first().click().catch(() => undefined);
    await settle(page, 1500);
    const rows = await page.locator('tbody tr').filter({ hasText: value }).allInnerTexts().catch(() => []);
    if (rows.length || attempt === 2) return { attempt, query: resp ? resp.url().split('?')[1] : null, status: resp?.status() ?? null, key, json, rows: rows.map((t) => t.replace(/\s+/g, ' ').trim()) };
  }
  return null;
}

test('STEP7-INVOICE', async ({ browser }, info) => {
  tagTest(info, 'STEP7-INVOICE', { module: 'Migrasi / step 7 invoice', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(2 * 60 * 60_000);
  let rows = readCsv(path.join(DIR, 'step2-sampel.csv')).filter((r) => r.menu === 'Invoice');
  if (ONLY.length) rows = rows.filter((r) => ONLY.includes(r.no));
  const EXTRA = (process.env.INVOICE_EXTRA_ORDERS ?? '').split(',').filter(Boolean);
  if (EXTRA.length) rows = EXTRA.map((c) => ({ no: `extra-${c}`, menu: 'Invoice', v2Code: c, legacyId: '' }));
  const OUT = process.env.INVOICE_OUT ?? 'invoice-check.json';
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  if (!v.loginOk) block(info, 'login');
  const errs: string[] = [];
  v.page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const out: unknown[] = [];
  for (const r of rows) {
    const e0 = errs.length, f0 = v.failures.length;
    const byNo = r.legacyId ? await filterBy(v, 'Masukkan No. Invoice', r.legacyId.replace(/ \([DL]\d+\)$/, '')) : null;
    const byOrder = await filterBy(v, 'Masukkan ID Order', r.v2Code);
    out.push({ ...r, byNo, byOrder, pageErrors: errs.slice(e0), apiFailures: v.failures.slice(f0) });
    fs.writeFileSync(path.join(DIR, OUT), JSON.stringify(out, null, 1));
  }
  await v.close();
  declareStatus(info, 'PASSED', `${out.length} invoice dicek (list saja, tanpa PDF)`);
});
