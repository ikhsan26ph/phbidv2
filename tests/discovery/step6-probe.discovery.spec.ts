import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/** STEP6-PROBE (GET only): does legacy Darat have an order-level tracking page, and how are penugasan linked from it? */
test('STEP6-PROBE', async ({ browser }, info) => {
  tagTest(info, 'STEP6-PROBE', { module: 'Legacy Darat / tracking per order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(5 * 60_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no creds');
  const { context, baseUrl } = await newLegacyContext(browser, 'darat');
  const page = await context.newPage();
  if (!(await legacyLogin(page, 'darat', baseUrl, creds!)).ok) block(info, 'login');
  const out: unknown[] = [];
  const posts: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST') posts.push(`${r.url()} ${(r.postData() ?? '').slice(0, 300)}`); });
  await page.goto(new URL('/home/penugasantracking', baseUrl).href, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  const inputs = await page.evaluate(() => [...document.querySelectorAll('input, select')].filter((i) => (i as HTMLElement).offsetParent).map((i) => `${i.tagName} type=${i.getAttribute('type')} name=${i.getAttribute('name')} id=${i.id} ph=${i.getAttribute('placeholder')}`));
  const btns = await page.evaluate(() => [...document.querySelectorAll('button, input[type=submit], a.btn')].filter((b) => (b as HTMLElement).offsetParent).map((b) => (b.textContent ?? (b as HTMLInputElement).value ?? '').trim()).filter(Boolean).slice(0, 30));
  await page.getByRole('button', { name: 'Filter' }).first().click().catch(() => undefined);
  await page.waitForTimeout(1500);
  const inputs2 = await page.evaluate(() => [...document.querySelectorAll('input, select')].filter((i) => (i as HTMLElement).offsetParent).map((i) => `${i.tagName} type=${i.getAttribute('type')} name=${i.getAttribute('name')} id=${i.id} ph=${i.getAttribute('placeholder')}`));
  const btns2 = await page.evaluate(() => [...document.querySelectorAll('button, input[type=submit], a.btn')].filter((b) => (b as HTMLElement).offsetParent).map((b) => (b.textContent ?? (b as HTMLInputElement).value ?? '').trim()).filter((t) => t && !/Action Menu/.test(t)).slice(0, 30));
  const p0 = posts.length;
  const box = page.locator('input[type=text], input[type=search], input:not([type])').filter({ visible: true }).first();
  if (await box.count()) { await box.fill('20260109-20902'); await box.press('Enter').catch(() => undefined); }
  await page.waitForTimeout(3000);
  const rows = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].slice(0, 6).map((tr) => ({ t: (tr.textContent ?? '').replace(/\s+/g, ' ').slice(0, 200), l: [...tr.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href).filter((h) => /lihatdatatracking/.test(h)) })));
  out.push({ inputs, btns, inputs2, btns2, postsAfterSearch: posts.slice(p0), rows });
  await context.close();
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step6-probe.json'), JSON.stringify(out, null, 2));
  declareStatus(info, 'PASSED', 'probe');
});
