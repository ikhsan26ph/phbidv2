import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/**
 * DISC-QC022: scope of "Data Barang kosong" on Laut orders. Opens /order/<id> (GET only) for connecting and
 * direct Laut samples, records whether "Nama Barang" is shown and the shape (array lengths) of GET /api/order/<id>.
 */
test('DISC-QC022 laut barang scope connecting vs direct', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC022', { module: 'Order', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(900_000);
  const r = await openV2Session(browser, 'platform_admin');
  if ('error' in r) block(info, r.error);
  const s = r as V2Session;
  const root = path.resolve(__dirname, '../../data/extracts');
  const v2 = JSON.parse(fs.readFileSync(path.join(root, 'v2-orders.json'), 'utf8')) as Array<Record<string, string>>;
  const legacy = JSON.parse(fs.readFileSync(path.join(root, 'legacy-laut-order.json'), 'utf8')) as Array<Record<string, unknown>>;
  const byId = new Map(legacy.map((l) => [String(l.ID), l]));
  const laut = v2.filter((o) => o.legacySource === 'LAUT' && byId.has(String(o.legacyId))).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const pick = (tipe: string, n: number) => {
    const list = laut.filter((o) => byId.get(String(o.legacyId))!.tipe_jadwal === tipe);
    return Array.from({ length: Math.min(n, list.length) }, (_, i) => list[Math.floor((i * (list.length - 1)) / Math.max(1, n - 1))]);
  };
  const shape = (j: unknown, depth = 0, out: Record<string, number> = {}, pre = ''): Record<string, number> => {
    if (depth > 4 || !j || typeof j !== 'object') return out;
    for (const [k, v] of Object.entries(j as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        out[pre + k] = v.length;
        if (v[0] && typeof v[0] === 'object') shape(v[0], depth + 1, out, `${pre}${k}[0].`);
      } else if (v && typeof v === 'object') shape(v, depth + 1, out, `${pre}${k}.`);
    }
    return out;
  };
  const rows: Array<Record<string, unknown>> = [];
  try {
    if (!s.loginOk) block(info, `login not established (${s.landingPath})`);
    const only = (process.env.QC022_CODES ?? '').split(',').filter(Boolean);
    const samples = only.length ? laut.filter((o) => only.includes(o.orderCode)) : [...pick('connecting', 12), ...pick('direct', 8)];
    const counts = { connecting: laut.filter((o) => byId.get(String(o.legacyId))!.tipe_jadwal === 'connecting').length, direct: laut.filter((o) => byId.get(String(o.legacyId))!.tipe_jadwal === 'direct').length };
    for (const o of samples) {
      const l = byId.get(String(o.legacyId))!;
      const resp = s.page.waitForResponse((x) => x.request().method() === 'GET' && new URL(x.url()).pathname.endsWith(`/order/${o.id}`), { timeout: 60_000 }).catch(() => null);
      await s.page.goto(`/order/${o.id}`, { waitUntil: 'domcontentloaded' });
      const rsp = await resp;
      await settle(s.page, 2500);
      const text = await s.page.evaluate(() => document.body.innerText);
      const i = text.indexOf('Data Barang');
      const section = i >= 0 ? text.slice(i, i + 1500) : '';
      let api: Record<string, number> = {};
      if (rsp && rsp.ok()) api = shape(await rsp.json().catch(() => null));
      const dom = process.env.QC022_DOM ? await s.page.evaluate(() => {
        const el = Array.from(document.querySelectorAll('*')).find((e) => e.children.length === 0 && (e as HTMLElement).innerText?.trim() === 'Nama Barang');
        let a: Element | null | undefined = el;
        for (let i = 0; i < 4 && a?.parentElement; i++) a = a.parentElement;
        const strip = (e: Element, d: number): string => d > 6 ? '' : `<${e.tagName.toLowerCase()}${e.getAttribute('role') ? ` role=${e.getAttribute('role')}` : ''}${e.className && typeof e.className === 'string' ? ` class="${e.className.slice(0, 50)}"` : ''}>${e.children.length ? Array.from(e.children).slice(0, 4).map((c) => strip(c, d + 1)).join('') : ((e as HTMLElement).innerText ?? '').slice(0, 20).replace(/\d/g, '#')}</${e.tagName.toLowerCase()}>`;
        return a ? strip(a, 0) : null;
      }) : undefined;
      rows.push({ dom,
        orderCode: o.orderCode, status: o.status, tipe: l.tipe_jadwal, transit: l.jumlah_transit, jumlahOrder: l.Jumlah_Order,
        legacyStatus: l.status_order, legacyBarang: l.Deskripsi_Barang,
        uiNamaBarang: (section.match(/Nama Barang/g) ?? []).length, uiKontainerHeaders: (section.match(/Kontainer \d+/g) ?? []).length,
        api, apiStatus: rsp ? rsp.status() : null, apiPath: rsp ? new URL(rsp.url()).pathname : null,
        section: section.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 40).map((x) => x.slice(0, 60)),
        deskripsi: (text.match(/Deskripsi Barang\s*\n\s*:?\s*\n?([^\n]*)/g) ?? []).slice(0, 5),
      });
    }
    const out = { counts, rows };
    fs.writeFileSync(path.join(root, only.length ? 'discovery-qc022-codes.json' : 'discovery-qc022.json'), JSON.stringify(out, null, 2));
    declareStatus(info, 'PASSED', 'recorded');
  } finally {
    await s.close();
  }
});
