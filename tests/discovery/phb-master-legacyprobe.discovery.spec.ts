import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials } from '../../src/config/env';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/**
 * PHB-MASTER-LEGACYPROBE (legacy DEMO, READ-ONLY context; user approval 2026-12-03 "lanjutkan" for the legacy edit/hapus check).
 * For used and unused master rows, clicks Edit and then Hapus and records what legacy does. Only the usage-CHECK POSTs
 * (docheckprovinsidata / docheckkotadata / kemasancek) are allowed, passed at run time in READ_POST_EXCEPTIONS; every
 * other POST (save, delete) stays BLOCKED by the guard, so nothing is changed even if a confirm is clicked.
 * Confirm dialogs are cancelled. Output: legacyprobe.json + screenshots legacyprobe-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const ONLY_SYS = process.env.PROBE_SYS;
const TARGETS: Array<{ sys: LegacySystem; page: string; name: string; note: string }> = [
  { sys: 'darat', page: '/adminprahu/masterprovinsi', name: 'Jawa Timur', note: 'provinsi dipakai (punya kota + order)' },
  { sys: 'darat', page: '/adminprahu/masterprovinsi', name: 'test', note: 'provinsi tanpa kota' },
  { sys: 'darat', page: '/adminprahu/masterkota', name: 'Kota Surabaya', note: 'kota dipakai order/lelang' },
  { sys: 'darat', page: '/adminprahu/masterkota', name: 'kota abv', note: 'kota (kemungkinan tidak dipakai)' },
  { sys: 'darat', page: '/adminprahu/masterKemasan', name: 'KARDUS', note: 'kemasan detail=ada' },
  { sys: 'darat', page: '/adminprahu/masterKemasan', name: 'Plastik Tebal', note: 'kemasan detail=kosong' },
  { sys: 'laut', page: '/adminprahu/masterkemasan', name: 'KARDUS', note: 'kemasan Laut' },
  { sys: 'laut', page: '/adminprahu/pelayaran', name: 'MERATUS', note: 'pelayaran dipakai order Laut' },
  { sys: 'laut', page: '/adminprahu/pelayaran', name: 'AUTOTEST-FIXTURE-PELAYARAN-01', note: 'pelayaran uji (kemungkinan tidak dipakai)' },
];
const out: Record<string, unknown> = { at: new Date().toISOString(), results: [] as unknown[] };
const save = () => fs.writeFileSync(path.join(DIR, `legacyprobe${ONLY_SYS ? '-' + ONLY_SYS : ''}.json`), JSON.stringify(out, null, 1));

async function visibleDialogText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const sel = '.swal2-popup, .swal-modal, .sweet-alert, .modal.show, .modal.in, [role=dialog], .bootbox, .alert:not(.d-none)';
    return [...document.querySelectorAll(sel)].filter((e) => (e as HTMLElement).offsetParent !== null || getComputedStyle(e).display !== 'none').map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' || ').slice(0, 800);
  });
}
async function cancelAll(page: Page) {
  for (const re of [/^\s*(Batal|Tidak|Cancel|Kembali|Tutup|Close|No)\s*$/i]) {
    const b = page.locator('button:visible, a.btn:visible').filter({ hasText: re }).last();
    if (await b.count()) { await b.click({ timeout: 3000 }).catch(() => undefined); await page.waitForTimeout(600); }
  }
  await page.keyboard.press('Escape').catch(() => undefined); await page.waitForTimeout(500);
}

test('PHB-MASTER-LEGACYPROBE', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-LEGACYPROBE', { module: 'Legacy: perilaku edit/hapus master dipakai (read-only + cek)', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(30 * 60_000);
  const creds = getRoleCredentials('platform_admin'); if (!creds) block(info, 'no creds');
  for (const sys of (ONLY_SYS ? [ONLY_SYS] : ['darat', 'laut']) as LegacySystem[]) {
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    if (!(await legacyLogin(page, sys, baseUrl, creds!)).ok) { (out.results as unknown[]).push({ sys, error: 'login' }); continue; }
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    const resp: string[] = [];
    page.on('response', async (r) => { if (r.request().method() === 'POST' && !/search|ceklogin|cdn-cgi/.test(r.url())) resp.push(`${r.status()} ${new URL(r.url()).pathname} ${r.request().postData()?.slice(0, 120) ?? ''} => ${(await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)}`); });
    page.on('dialog', async (d) => { resp.push(`DIALOG ${d.type()}: ${d.message()}`); await d.dismiss().catch(() => undefined); });
    for (const t of TARGETS.filter((x) => x.sys === sys)) {
      const rec: Record<string, unknown> = { ...t };
      try {
        await page.goto(new URL(t.page, baseUrl).toString(), { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(3000);
        // filter by name if a filter box exists
        const flt = page.locator('button:visible, a:visible').filter({ hasText: /^\s*Filter\s*$/ }).first();
        if (await flt.count()) { await flt.click().catch(() => undefined); await page.waitForTimeout(800); }
        const box = page.locator('input[name^=nama]:visible, input[placeholder*="Nama" i]:visible').first();
        if (await box.count()) { await box.fill(t.name); await box.press('Enter').catch(() => undefined); await page.waitForTimeout(800); const go = page.locator('button:visible').filter({ hasText: /^\s*(Filter|Cari|Terapkan)\s*$/ }).last(); if (await go.count()) await go.click().catch(() => undefined); await page.waitForTimeout(2500); }
        await page.evaluate((nm) => {
          document.querySelectorAll('[data-qa-row]').forEach((e) => e.removeAttribute('data-qa-row'));
          const leaf = [...document.querySelectorAll('td, div, span, p')].filter((e) => e.children.length === 0 && (e.textContent ?? '').trim() === nm && (e as HTMLElement).offsetParent !== null && !e.closest('form, .card-header, [class*=filter]')).pop();
          let p: HTMLElement | null = leaf ? (leaf as HTMLElement).parentElement : null;
          while (p && p.querySelectorAll('button, a[onclick], .btn').length < 2) p = p.parentElement;
          p?.setAttribute('data-qa-row', '1');
        }, t.name);
        const row = page.locator('[data-qa-row]').last();
        rec.rowFound = (await row.count()) > 0;
        if (!rec.rowFound) { (out.results as unknown[]).push(rec); save(); continue; }
        rec.rowText = ((await row.textContent()) ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
        const btns = row.locator('button:visible, a[onclick]:visible, a.btn:visible, .btn:visible');
        rec.buttons = await btns.evaluateAll((bs) => bs.map((b) => `${(b.textContent ?? '').trim()}|${b.getAttribute('onclick') ?? ''}|${b.className}`.slice(0, 160)));
        // EDIT
        let g0 = guard.events.length; let r0 = resp.length;
        await btns.nth(0).click({ timeout: 5000 }).catch((e) => { rec.editClickErr = String(e).slice(0, 120); });
        await page.waitForTimeout(2500);
        rec.edit = { dialog: await visibleDialogText(page), posts: resp.slice(r0), blocked: guard.events.slice(g0).filter((e: any) => e.action === 'block' && e.method === 'POST').map((e: any) => new URL(e.url).pathname) };
        await page.screenshot({ path: path.join(DIR, `legacyprobe-${sys}-${t.name.replace(/\W+/g, '_')}-edit.png`) }).catch(() => undefined);
        await cancelAll(page);
        // HAPUS (last button)
        g0 = guard.events.length; r0 = resp.length;
        const n = await btns.count();
        if (n >= 2) {
          await btns.nth(n - 1).click({ timeout: 5000 }).catch((e) => { rec.hapusClickErr = String(e).slice(0, 120); });
          await page.waitForTimeout(2500);
          rec.hapus = { dialog: await visibleDialogText(page), posts: resp.slice(r0), blocked: guard.events.slice(g0).filter((e: any) => e.action === 'block' && e.method === 'POST').map((e: any) => new URL(e.url).pathname) };
          await page.screenshot({ path: path.join(DIR, `legacyprobe-${sys}-${t.name.replace(/\W+/g, '_')}-hapus.png`) }).catch(() => undefined);
          await cancelAll(page);
          rec.afterCancelBlocked = guard.events.slice(g0).filter((e: any) => e.action === 'block' && e.method === 'POST').map((e: any) => new URL(e.url).pathname);
        }
      } catch (e) { rec.error = String(e).slice(0, 300); }
      (out.results as unknown[]).push(rec); save();
    }
    out[`${sys}-allowedPosts`] = guard.events.filter((e: any) => e.action === 'allow' && e.method === 'POST').map((e: any) => `${e.category} ${new URL(e.url).pathname}`);
    save();
    await context.close();
  }
  declareStatus(info, 'PASSED', 'discovery (legacy read-only + usage checks)');
});
