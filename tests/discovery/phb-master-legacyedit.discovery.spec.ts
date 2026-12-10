import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials } from '../../src/config/env';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/**
 * PHB-MASTER-LEGACYEDIT (legacy DEMO, READ-ONLY context; follow-up of LEGACYPROBE, user request 2026-12-03).
 * For used master rows, clicks Edit and ACCEPTS the "sudah digunakan, yakin untuk mengedit?" confirm, then records which
 * fields of the Edit form are editable (disabled/readonly) and the page's edit/save JS. The form is closed with Batal;
 * Simpan is never clicked and any save POST stays BLOCKED by the guard. Output: legacyedit.json + legacyedit-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const ONLY_SYS = process.env.PROBE_SYS;
const TARGETS: Array<{ sys: LegacySystem; page: string; name: string }> = [
  { sys: 'darat', page: '/adminprahu/masterprovinsi', name: 'Jawa Timur' },
  { sys: 'darat', page: '/adminprahu/masterkota', name: 'Kota Surabaya' },
  { sys: 'darat', page: '/adminprahu/masterKemasan', name: 'KARDUS' },
  { sys: 'laut', page: '/adminprahu/masterkemasan', name: 'KARDUS' },
  { sys: 'laut', page: '/adminprahu/pelayaran', name: 'MERATUS' },
];
const out: Record<string, unknown> = { at: new Date().toISOString(), results: [] as unknown[] };
const save = () => fs.writeFileSync(path.join(DIR, `legacyedit${ONLY_SYS ? '-' + ONLY_SYS : ''}.json`), JSON.stringify(out, null, 1));

test('PHB-MASTER-LEGACYEDIT', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-LEGACYEDIT', { module: 'Legacy: field yang bisa diedit setelah master dipakai (read-only)', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(30 * 60_000);
  const creds = getRoleCredentials('platform_admin'); if (!creds) block(info, 'no creds');
  for (const sys of (ONLY_SYS ? [ONLY_SYS] : ['darat', 'laut']) as LegacySystem[]) {
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    if (!(await legacyLogin(page, sys, baseUrl, creds!)).ok) { (out.results as unknown[]).push({ sys, error: 'login' }); continue; }
    const log: string[] = [];
    page.on('response', async (r) => { if (r.request().method() === 'POST' && !/search|ceklogin|cdn-cgi/.test(r.url())) log.push(`${r.status()} ${new URL(r.url()).pathname} ${r.request().postData()?.slice(0, 120) ?? ''} => ${(await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)}`); });
    page.on('dialog', async (d) => { log.push(`DIALOG ${d.type()} ACCEPTED: ${d.message()}`); await d.accept().catch(() => undefined); });
    for (const t of TARGETS.filter((x) => x.sys === sys)) {
      const rec: Record<string, unknown> = { ...t };
      try {
        await page.goto(new URL(t.page, baseUrl).toString(), { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(3000);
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
        if (!(await row.count())) { rec.rowFound = false; (out.results as unknown[]).push(rec); save(); continue; }
        const btns = row.locator('button:visible, a[onclick]:visible, a.btn:visible, .btn:visible');
        rec.editOnclick = await btns.nth(0).getAttribute('onclick');
        // page JS of the edit function(s)
        rec.js = await page.evaluate(() => Object.keys(window).filter((k) => /edit|simpan|update|cek|check/i.test(k) && typeof (window as any)[k] === 'function').map((k) => `${k}: ${String((window as any)[k]).slice(0, 2500)}`));
        const l0 = log.length; const g0 = guard.events.length;
        await btns.nth(0).click({ timeout: 5000 }).catch((e) => { rec.editClickErr = String(e).slice(0, 120); });
        await page.waitForTimeout(3500);
        // swal confirm (not native) -> click OK / Ya
        const ok = page.locator('.swal2-confirm:visible, .swal-button--confirm:visible, .confirm:visible').first();
        if (await ok.count()) { rec.swalText = (await page.locator('.swal2-popup:visible, .swal-modal:visible').first().textContent().catch(() => ''))?.replace(/\s+/g, ' ').trim(); await ok.click().catch(() => undefined); await page.waitForTimeout(3000); }
        rec.log = log.slice(l0);
        rec.form = await page.evaluate(() => {
          const m = [...document.querySelectorAll('.modal.show, .modal.in, .modal[style*="block"]')].filter((e) => (e as HTMLElement).offsetParent !== null || getComputedStyle(e).display === 'block').pop();
          if (!m) return { url: location.pathname, fields: [...document.querySelectorAll('main input, main select, .content input, .content select, form input, form select')].filter((e) => (e as HTMLInputElement).type !== 'hidden' && (e as HTMLElement).offsetParent !== null).map((e) => { const i = e as HTMLInputElement; return { name: i.name, id: i.id, type: i.type, value: i.value, disabled: i.disabled, readonly: i.readOnly, visible: true }; }), buttons: [] as string[], title: document.title };
          return {
            title: (m.querySelector('.modal-title, h4, h5')?.textContent ?? '').trim(),
            fields: [...m.querySelectorAll('input, select, textarea')].filter((e) => (e as HTMLInputElement).type !== 'hidden').map((e) => {
              const i = e as HTMLInputElement; const lab = i.closest('.form-group, .row, div')?.querySelector('label')?.textContent?.replace(/\s+/g, ' ').trim();
              return { label: lab, name: i.name, id: i.id, type: i.type, value: i.value, disabled: i.disabled, readonly: i.readOnly, visible: i.offsetParent !== null };
            }),
            buttons: [...m.querySelectorAll('button')].map((b) => `${(b.textContent ?? '').trim()}|disabled=${(b as HTMLButtonElement).disabled}|${b.getAttribute('onclick') ?? ''}`),
          };
        });
        await page.screenshot({ path: path.join(DIR, `legacyedit-${sys}-${t.name.replace(/\W+/g, '_')}.png`) }).catch(() => undefined);
        const batal = page.locator('.modal:visible button, .modal:visible a.btn').filter({ hasText: /^\s*(Batal|Close|Tutup)\s*$/ }).first();
        if (await batal.count()) await batal.click().catch(() => undefined); else await page.keyboard.press('Escape');
        await page.waitForTimeout(800);
        rec.blockedPosts = guard.events.slice(g0).filter((e: any) => e.action === 'block' && e.method === 'POST').map((e: any) => new URL(e.url).pathname);
      } catch (e) { rec.error = String(e).slice(0, 300); }
      (out.results as unknown[]).push(rec); save();
    }
    await context.close();
  }
  declareStatus(info, 'PASSED', 'discovery (legacy read-only; edit form opened, never saved)');
});
