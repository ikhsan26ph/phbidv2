import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials } from '../../src/config/env';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/**
 * PHB-MASTER-RENAMELEGACY (legacy DEMO Laut). User approval 2026-12-07 ("boleh jalankan saja"):
 * temporarily rename the USED pelayaran AUTOTEST-FIXTURE-PELAYARAN-01, check the name shown on its order
 * (ID 1477, 20261021-26301) and in the order list, then rename it back.
 * RL_PHASE=discover : save POST stays BLOCKED by the guard; records the save URL/body only.
 * RL_PHASE=run      : save URL must be passed at run time in READ_POST_EXCEPTIONS (exact URL); rename -> check -> revert.
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const PHASE = process.env.RL_PHASE ?? 'discover';
const OLD = 'AUTOTEST-FIXTURE-PELAYARAN-01';
const NEW = 'AUTOTEST-FIXTURE-PELAYARAN-01 QARENAME';
const ORDER_ID2 = 'QW9oaVBycml2OHd1bFQzMk1Kd3BLdz09';
const ORDER_NO = '20261021-26301';
const out: Record<string, any> = { at: new Date().toISOString(), phase: PHASE, steps: [] };
const save = () => fs.writeFileSync(path.join(DIR, `renamelegacy-${PHASE}.json`), JSON.stringify(out, null, 1));

async function openEdit(page: Page, baseUrl: string, name: string) {
  await page.goto(new URL('/adminprahu/pelayaran', baseUrl).toString(), { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(3000);
  const flt = page.locator('button:visible, a:visible').filter({ hasText: /^\s*Filter\s*$/ }).first();
  if (await flt.count()) { await flt.click().catch(() => undefined); await page.waitForTimeout(800); }
  const box = page.locator('input[name^=nama]:visible, input[placeholder*="Nama" i]:visible').first();
  if (await box.count()) { await box.fill(name); await box.press('Enter').catch(() => undefined); await page.waitForTimeout(800); const go = page.locator('button:visible').filter({ hasText: /^\s*(Filter|Cari|Terapkan)\s*$/ }).last(); if (await go.count()) await go.click().catch(() => undefined); await page.waitForTimeout(2500); }
  await page.evaluate((nm) => {
    document.querySelectorAll('[data-qa-row]').forEach((e) => e.removeAttribute('data-qa-row'));
    const leaf = [...document.querySelectorAll('td, div, span, p')].filter((e) => e.children.length === 0 && (e.textContent ?? '').trim() === nm && (e as HTMLElement).offsetParent !== null && !e.closest('form, .card-header, [class*=filter]')).pop();
    let p: HTMLElement | null = leaf ? (leaf as HTMLElement).parentElement : null;
    while (p && p.querySelectorAll('button, a[onclick], .btn').length < 2) p = p.parentElement;
    p?.setAttribute('data-qa-row', '1');
  }, name);
  const row = page.locator('[data-qa-row]').last();
  if (!(await row.count())) { await page.screenshot({ path: path.join(DIR, `renamelegacy-norow.png`) }).catch(() => undefined); return false; }
  await row.locator('button:visible, a[onclick]:visible, a.btn:visible, .btn:visible').first().click({ timeout: 5000 });
  await page.waitForTimeout(2500);
  return true;
}

async function renameTo(page: Page, baseUrl: string, from: string, to: string, tag: string) {
  const rec: Record<string, any> = { step: `rename ${from} -> ${to}` };
  if (!(await openEdit(page, baseUrl, from))) { rec.error = 'row not found'; return rec; }
  const hasModal = (await page.locator('.modal:visible').count()) > 0;
  const modal = hasModal ? page.locator('.modal:visible').last() : page.locator('body');
  rec.url = page.url(); rec.hasModal = hasModal;
  rec.visibleInputs = await page.locator('input:visible, select:visible').evaluateAll((es) => es.map((e) => `${e.tagName}:${(e as HTMLInputElement).type}:${e.getAttribute('name')}:${e.id}=${(e as HTMLInputElement).value}`));
  rec.formText = ((await modal.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').slice(0, 400);
  rec.inputs = await modal.locator('input, select').evaluateAll((es) => es.map((e) => `${e.tagName}:${(e as HTMLInputElement).type}:${e.getAttribute('name')}=${(e as HTMLInputElement).value}`));
  out.lastForm = rec; save();
  await page.screenshot({ path: path.join(DIR, `renamelegacy-${tag}-open.png`) }).catch(() => undefined);
  const nameInput = modal.locator('input[name=input_1]:visible, input[name*=nama i]:visible').first();
  await nameInput.fill(to);
  await page.screenshot({ path: path.join(DIR, `renamelegacy-${tag}-form.png`) }).catch(() => undefined);
  await modal.locator('button:visible, input[type=submit]:visible').filter({ hasText: /Simpan/i }).last().click({ timeout: 5000 }).catch(async () => {
    await modal.locator('button[type=submit]:visible, input[type=submit]:visible').last().click({ timeout: 5000 });
  });
  await page.waitForTimeout(4000);
  rec.afterText = ((await page.locator('.swal2-popup:visible, .modal:visible, .alert:visible').allTextContents().catch(() => [])) as string[]).join(' | ').replace(/\s+/g, ' ').slice(0, 300);
  await page.screenshot({ path: path.join(DIR, `renamelegacy-${tag}-after.png`) }).catch(() => undefined);
  const ok = page.locator('.swal2-confirm:visible, button:visible').filter({ hasText: /^\s*(OK|Ok|Tutup)\s*$/ }).first();
  if (await ok.count()) await ok.click().catch(() => undefined);
  return rec;
}

async function snapshot(page: Page, baseUrl: string, tag: string, listResp: string[]) {
  const rec: Record<string, any> = { step: `snapshot ${tag}` };
  await page.goto(new URL(`/order/orderdetail/${ORDER_ID2}`, baseUrl).toString(), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const txt = ((await page.locator('body').textContent()) ?? '').replace(/\s+/g, ' ');
  rec.detailHits = [...txt.matchAll(/.{0,80}(AUTOTEST-FIXTURE-PELAYARAN[^ ]*( QARENAME)?|Pelayaran).{0,80}/g)].map((m) => m[0]).slice(0, 8);
  rec.detailHasNew = txt.includes('QARENAME');
  fs.writeFileSync(path.join(DIR, `renamelegacy-${tag}-detail.txt`), txt);
  rec.detailImgAlts = await page.locator('img[src*="pelayaran"]').evaluateAll((es) => es.map((e) => `${e.getAttribute('alt')}|${e.getAttribute('title')}|${e.parentElement?.textContent?.replace(/\s+/g, ' ').slice(0, 120)}`));
  rec.detailImgs = await page.locator('img[src*="pelayaran"]').evaluateAll((es) => es.map((e) => e.getAttribute('src')));
  await page.screenshot({ path: path.join(DIR, `renamelegacy-${tag}-orderdetail.png`), fullPage: true }).catch(() => undefined);
  const r0 = listResp.length;
  await page.goto(new URL('/order/orderlist', baseUrl).toString(), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  const s = page.locator('input[type=search]:visible, input[name*=search i]:visible, input[placeholder*="Cari" i]:visible').first();
  if (await s.count()) { await s.fill(ORDER_NO); await s.press('Enter').catch(() => undefined); await page.waitForTimeout(5000); }
  fs.writeFileSync(path.join(DIR, `renamelegacy-${tag}-listresp.txt`), listResp.slice(r0).join('\n----\n').slice(0, 400000));
  const found = listResp.slice(r0).flatMap((b) => { try { const j = JSON.parse(b); const arr = Array.isArray(j) ? j : (j.data ?? j.aaData ?? []); return arr.filter((x: any) => String(x.ID) === '1477'); } catch { return []; } });
  rec.listRow = found.map((x: any) => ({ nama_pelayaran: x.nama_pelayaran, pelayaran: x.pelayaran }));
  rec.listRaw = [...listResp.slice(r0).join('\n').matchAll(/"ID":1477,[^}]*?"nama_pelayaran":"([^"]*)"/g)].map((m) => m[1]);
  const ltxt = ((await page.locator('body').textContent()) ?? '').replace(/\s+/g, ' ');
  rec.listTextHit = [...ltxt.matchAll(/.{0,60}AUTOTEST-FIXTURE-PELAYARAN[^ ]*( QARENAME)?.{0,40}/g)].map((m) => m[0]).slice(0, 3);
  await page.screenshot({ path: path.join(DIR, `renamelegacy-${tag}-orderlist.png`) }).catch(() => undefined);
  return rec;
}

test('PHB-MASTER-RENAMELEGACY', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RENAMELEGACY', { module: 'Legacy Laut: ganti nama pelayaran dipakai -> tampilan order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(20 * 60_000);
  const creds = getRoleCredentials('platform_admin'); if (!creds) block(info, 'no creds');
  const { context, guard, baseUrl } = await newLegacyContext(browser, 'laut');
  const page = await context.newPage();
  if (!(await legacyLogin(page, 'laut', baseUrl, creds!)).ok) { out.error = 'login'; save(); block(info, 'login'); }
  const posts: string[] = []; const listResp: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && !/search|login|cdn-cgi/.test(r.url())) posts.push(`${r.method()} ${r.url()} BODY ${(r.postData() ?? '').slice(0, 600)}`); });
  page.on('response', async (r) => { if (/search_order_list/.test(r.url())) listResp.push(await r.text().catch(() => '')); else if (r.request().method() === 'POST' && !/login|cdn-cgi/.test(r.url())) out.steps.push({ resp: `${r.status()} ${new URL(r.url()).pathname} => ${(await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)}` }); });
  page.on('dialog', async (d) => { out.steps.push({ dialog: `${d.type()}: ${d.message()}` }); await d.accept().catch(() => undefined); });
  const blocked = () => guard.events.filter((e: any) => e.action === 'block' && e.method === 'POST').map((e: any) => e.url);
  try {
    if (PHASE === 'peek') {
      out.steps.push(await snapshot(page, baseUrl, 'peek', listResp));
    } else if (PHASE === 'discover') {
      out.steps.push(await renameTo(page, baseUrl, OLD, NEW, 'discover'));
      out.posts = posts; out.blocked = blocked();
    } else {
      out.steps.push(await snapshot(page, baseUrl, 'before', listResp)); save();
      out.steps.push(await renameTo(page, baseUrl, OLD, NEW, 'rename')); save();
      out.steps.push(await snapshot(page, baseUrl, 'after', listResp)); save();
      out.steps.push(await renameTo(page, baseUrl, NEW, OLD, 'revert')); save();
      out.steps.push(await snapshot(page, baseUrl, 'reverted', listResp));
      out.posts = posts; out.blocked = blocked();
    }
  } catch (e) { out.error = String(e).slice(0, 400); out.posts = posts; out.blocked = blocked(); }
  out.allowedPosts = guard.events.filter((e: any) => e.action === 'allow' && e.method === 'POST').map((e: any) => e.url);
  save();
  await context.close();
  declareStatus(info, 'PASSED', `discovery legacy rename (${PHASE})`);
});
