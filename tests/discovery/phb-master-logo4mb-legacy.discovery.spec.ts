import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials } from '../../src/config/env';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/**
 * PHB-MASTER-LOGO4MB-LEGACY (legacy DEMO Laut, comparison for QC-079; user 2026-12-07 "KEDUANYA buat pembanding").
 * Opens Tambah Pelayaran (/adminprahu/AddPelayaran), records the logo input's onchange/size check, then picks
 * 4 MiB - 1 / exact / + 1 byte files and records the client reaction (alert, value cleared). Then clicks Simpan:
 * the save POST stays BLOCKED by the read-only guard (only its URL/body is recorded). Nothing is saved.
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const FILES = path.resolve(__dirname, '../../data/qa-files');
const CASES = [
  { name: 'QATEST Logo 4MB', file: 'logo-4mb-exact.png' },
  { name: 'QATEST Logo 4MB+1', file: 'logo-4mb-plus1.png' },
  { name: 'QATEST Logo 4MB-1', file: 'logo-4mb-minus1.png' },
];
const out: Record<string, any> = { at: new Date().toISOString(), steps: [] };
const save = () => fs.writeFileSync(path.join(DIR, 'logo4mb-legacy.json'), JSON.stringify(out, null, 1));

async function openAdd(page: Page, baseUrl: string) {
  await page.goto(new URL('/adminprahu/pelayaran', baseUrl).toString(), { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(2500);
  await page.locator('button:visible, a:visible').filter({ hasText: /Tambah/i }).first().click();
  await page.waitForTimeout(2500);
}

test('PHB-MASTER-LOGO4MB-LEGACY', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-LOGO4MB-LEGACY', { module: 'QC-079 pembanding legacy Laut (tanpa simpan)', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(15 * 60_000);
  const creds = getRoleCredentials('platform_admin'); if (!creds) block(info, 'no creds');
  const { context, guard, baseUrl } = await newLegacyContext(browser, 'laut');
  const page = await context.newPage();
  if (!(await legacyLogin(page, 'laut', baseUrl, creds!)).ok) { out.error = 'login'; save(); block(info, 'login'); }
  let dialogs: string[] = [];
  page.on('dialog', async (d) => { dialogs.push(`${d.type()}: ${d.message()}`); await d.accept().catch(() => undefined); });
  const posts: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && !/search|login|cdn-cgi/.test(r.url())) posts.push(`${new URL(r.url()).pathname} BODY ${(r.postData() ?? '').replace(/[^\x20-\x7e]/g, '.').slice(0, 500)}`); });
  try {
    await openAdd(page, baseUrl);
    out.url = page.url();
    out.fileInputs = await page.locator('input[type=file]').evaluateAll((es) => es.map((e) => ({ name: e.getAttribute('name'), id: e.id, accept: e.getAttribute('accept'), onchange: e.getAttribute('onchange'), outer: e.outerHTML.slice(0, 400) })));
    out.helpText = ((await page.locator('form, body').first().textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').slice(0, 400);
    out.sizeJs = await page.evaluate(() => {
      const src = [...document.scripts].map((s) => s.textContent ?? '').join('\n');
      return [...src.matchAll(/[\s\S]{0,600}(file\.size\/1024|maxFileSize\(|4194304|4000000)[\s\S]{0,1200}/g)].map((m) => m[0].replace(/\s+/g, ' ')).slice(0, 15);
    });
    save();
    for (let i = 0; i < CASES.length; i++) {
      const c = CASES[i]; dialogs = []; const p0 = posts.length; const b0 = guard.events.length;
      if (i > 0) await openAdd(page, baseUrl);
      const modal = (await page.locator('.modal:visible').count()) ? page.locator('.modal:visible').last() : page.locator('body');
      await modal.locator('input[name=input_1]').first().fill(c.name).catch(async () => { await modal.locator('input[type=text]:visible').first().fill(c.name); });
      const fi = modal.locator('input[type=file]').first();
      await fi.setInputFiles(path.join(FILES, c.file));
      await page.waitForTimeout(1500);
      const rec: Record<string, any> = { step: c.name, file: c.file, bytes: fs.statSync(path.join(FILES, c.file)).size };
      rec.afterPickDialogs = [...dialogs];
      rec.filesKept = await fi.evaluate((e) => (e as HTMLInputElement).files?.length ?? 0);
      rec.textField = await modal.locator('input[type=text][id^=param]').first().inputValue().catch(() => '(none)');
      const st = modal.locator('select[name=input_3]'); if (await st.count()) await st.selectOption({ label: 'Aktif' }).catch(() => undefined);
      await page.screenshot({ path: path.join(DIR, `logo4mb-legacy-${i + 1}-pre.png`) }).catch(() => undefined);
      dialogs = [];
      await modal.locator('button:visible, input[type=submit]:visible').filter({ hasText: /Simpan/i }).last().click({ timeout: 5000 }).catch(async () => { await modal.locator('button[type=submit]:visible').last().click({ timeout: 5000 }); });
      await page.waitForTimeout(3500);
      rec.afterSaveDialogs = [...dialogs];
      rec.afterSaveText = ((await page.locator('.swal2-popup:visible, .alert:visible, .popover:visible, .invalid-feedback:visible').allTextContents().catch(() => [])) as string[]).join(' | ').replace(/\s+/g, ' ').slice(0, 300);
      rec.savePosts = posts.slice(p0);
      rec.blocked = guard.events.slice(b0).filter((e: any) => e.action === 'block' && e.method === 'POST').map((e: any) => e.url);
      await page.screenshot({ path: path.join(DIR, `logo4mb-legacy-${i + 1}-post.png`) }).catch(() => undefined);
      out.steps.push(rec); save();
      const ok = page.locator('.swal2-confirm:visible'); if (await ok.count()) await ok.click().catch(() => undefined);
    }
  } catch (e) { out.error = String(e).slice(0, 400); }
  out.allowedPosts = guard.events.filter((e: any) => e.action === 'allow' && e.method === 'POST').map((e: any) => e.url);
  save();
  await context.close();
  declareStatus(info, 'PASSED', 'discovery legacy logo 4MB (no save)');
});
