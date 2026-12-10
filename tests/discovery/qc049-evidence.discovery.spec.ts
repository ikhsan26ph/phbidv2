import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';
import { captureEvidence } from '../../src/evidence/evidence';

/**
 * DISC-QC049 (2026-11-25): evidence for ORDL00001172 (legacy Laut ID 1172 "Order Selesai", V2 "Proses Pengiriman").
 * GET only: legacy order detail + V2 order detail + V2 Penugasan Tracking list, for the order and a comparison order
 * (ORDL00001176, same day, legacy Order Selesai, V2 Selesai). Output: data/extracts/discovery-qc049.json + screenshots.
 */
const CODES = (process.env.QC049_CODES ?? 'ORDL00001172,ORDL00001176').split(',').filter(Boolean);

test('DISC-QC049 status order selesai legacy vs V2', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC049', { module: 'Order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(600_000);
  const root = path.resolve(__dirname, '../../data/extracts');
  const v2 = JSON.parse(fs.readFileSync(path.join(root, 'v2-orders.json'), 'utf8')) as Array<Record<string, string>>;
  const legacy = JSON.parse(fs.readFileSync(path.join(root, 'legacy-laut-order.json'), 'utf8')) as Array<Record<string, unknown>>;
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  const { context, baseUrl } = await newLegacyContext(browser, 'laut');
  let s: V2Session | undefined;
  const rows: Array<Record<string, unknown>> = [];
  const lines = (t: string, from: string, n: number) => { const i = t.indexOf(from); return i < 0 ? [] : t.slice(i, i + 3000).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, n); };
  try {
    const lp = await context.newPage();
    const li = await legacyLogin(lp, 'laut', baseUrl, creds!);
    if (!li.ok) block(info, `legacy laut login failed (${li.landing})`);
    const o = await openV2Session(browser, 'platform_admin');
    if ('error' in o) block(info, o.error);
    s = o as V2Session;
    if (!s.loginOk) block(info, `V2 login failed (${s.landingPath})`);
    for (const code of CODES) {
      const ord = v2.find((x) => x.orderCode === code)!;
      const l = legacy.find((x) => String(x.ID) === String(ord.legacyId))!;
      // legacy detail
      await lp.goto(new URL('/order/orderdetail/' + String(l.ID2), baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await lp.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      await lp.evaluate(() => document.querySelectorAll('.collapse, .tab-pane, [style*="display: none"]').forEach((e) => { e.classList.add('show', 'active'); (e as HTMLElement).style.display = 'block'; }));
      const lt = await lp.evaluate(() => document.body.innerText);
      await captureEvidence(lp, info, `QC049-legacy-detail-${code}`, { fullPage: true });
      // V2 detail
      await s.page.goto(`/order/${ord.id}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await s.page.getByText('Data Barang', { exact: true }).first().waitFor({ timeout: 30_000 }).catch(() => undefined);
      await settle(s.page, 2000);
      const vt = await s.page.evaluate(() => document.body.innerText);
      await captureEvidence(s.page, info, `QC049-v2-detail-${code}`, { fullPage: true });
      // V2 Penugasan Tracking list, searched by order code (search box only, no submit of forms)
      await s.page.goto('/penugasan-tracking', { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await settle(s.page, 2500);
      // filter panel (opening it and applying a filter = GET list request; guard blocks anything else)
      let searched = false;
      let filterFields: string[] = [];
      const filterBtn = s.page.getByRole('button', { name: 'Filter', exact: true }).first();
      if (await filterBtn.count()) {
        await filterBtn.click();
        await settle(s.page, 1500);
        filterFields = await s.page.evaluate(() => Array.from(document.querySelectorAll('label, input[placeholder]')).map((e) => (e as HTMLElement).innerText?.trim() || (e as HTMLInputElement).placeholder || '').filter(Boolean).slice(0, 30));
        const idBox = s.page.locator('input[placeholder*="ID Order" i], input[placeholder*="Order" i]').first();
        if (await idBox.count()) {
          await idBox.fill(code);
          await captureEvidence(s.page, info, `QC049-v2-penugasan-filter-${code}`, { fullPage: false });
          const apply = s.page.getByRole('button', { name: /Terapkan/i }).first();
          if (await apply.count()) { await apply.click(); await settle(s.page, 3000); searched = true; }
        }
      }
      info.annotations.push({ type: 'qc049-filter-fields', description: JSON.stringify(filterFields) });
      const pt = await s.page.evaluate(() => document.body.innerText);
      await captureEvidence(s.page, info, `QC049-v2-penugasan-${code}`, { fullPage: true });
      rows.push({
        code, legacyId: l.ID, legacyNo: l.ID_Order, v2Status: ord.status, legacyStatusList: l.Status,
        legacyStatusDetail: lines(lt, 'Status', 3), legacyTracking: l.Info_Tracking_Kontainer,
        legacyTrackingSection: lines(lt, 'Tracking', 30),
        v2Header: lines(vt, 'Jenis Pengiriman dan Rute', 6), v2Tracking: lines(vt, 'Tracking', 30),
        penugasanSearched: searched, filterFields, penugasanHits: pt.split('\n').filter((x) => x.includes(code)).length,
        penugasanRows: pt.split('\n').map((x) => x.trim()).filter((x) => x.includes(code) || /DOORING|Dooring|Selesai|SELESAI/.test(x)).slice(0, 20),
      });
    }
    fs.writeFileSync(path.join(root, 'discovery-qc049.json'), JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 2));
    declareStatus(info, 'PASSED', 'evidence recorded');
  } finally {
    await context.close();
    await s?.close();
  }
});
