import fs from 'node:fs';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, tagTest } from '../../src/fixtures/status';

/**
 * QC-054 impact (navigation + GET only, admin): open V2 order/lelang detail pages for orders whose legacy
 * owner is a transporter account missing in V2, and record the vendor fields the page's API returns.
 * No clicks, no typing. Output: data/extracts/qc054-impact.json
 */
const ORDERS = {
  'ORDD00000515': 'dc8eca6d-8510-56c2-b201-bec9ebfb7e89', // legacy D REGIS BIDDER (ID 191 registrasibidder@)
  'ORDL00000582': 'b7b6f184-ff13-54fd-85a0-4aa13c5de759', // legacy L PT. QC Bidder (tesmentari@)
  'ORDL00001036': '669c08fb-8e44-5c77-bc0d-4af4a06629f1', // legacy L PT Satria Jaya (satria1@)
  'ORDL00001134': '806cfc20-4486-5483-b0ff-4b537cdb6b15', // legacy L PT SID BIDDER (ambiguous)
};
const LELANG = {
  'FTL-NRM-02/161026': '4af323a8-0e38-558e-a052-4fcac99d0e42', // legacy 93 peserta incl. BIDDER + Bidder
};
const VENDOR_KEY = /vendor|transporter|bidder|pemenang|peserta/i;

function pick(j: unknown, depth = 0, path = ''): Array<{ path: string; value: unknown }> {
  if (depth > 6 || j === null || typeof j !== 'object') return [];
  const out: Array<{ path: string; value: unknown }> = [];
  for (const [k, v] of Object.entries(j as Record<string, unknown>)) {
    const p = path ? `${path}.${k}` : k;
    if (VENDOR_KEY.test(k)) {
      out.push({ path: p, value: Array.isArray(v) ? { count: v.length, items: v.slice(0, 200).map((x) => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([kk]) => /id$|^id|nama|name|email|status/i.test(kk))) : x)) } : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([kk]) => /id$|^id|nama|name|email|status/i.test(kk))) : v });
    } else out.push(...pick(v, depth + 1, p));
  }
  return out;
}

test('QC-054 impact: vendor linked to affected orders/lelang', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC054-IMPACT', { module: 'Migrasi akun', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(600_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  const result: Record<string, unknown> = {};
  try {
    if (!sess.loginOk) block(info, `login not established (${sess.landingPath})`);
    const { page } = sess;
    const visit = async (key: string, url: string) => {
      const apis: Array<{ path: string; status: number; vendorFields: unknown }> = [];
      const onResp = async (r: import('@playwright/test').Response) => {
        const u = new URL(r.url());
        if (!u.pathname.startsWith('/api/') || r.request().method() !== 'GET') return;
        if (!/json/.test(r.headers()['content-type'] ?? '')) return;
        const j = await r.json().catch(() => null);
        const f = pick(j);
        if (f.length) apis.push({ path: u.pathname + u.search, status: r.status(), vendorFields: f });
      };
      page.on('response', onResp);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
      await settle(page, 5000);
      page.off('response', onResp);
      const text = (await page.evaluate(() => document.body.innerText).catch(() => '')).replace(/\s+/g, ' ');
      result[key] = { url, apis, textSnippet: text.slice(0, 3000) };
    };
    for (const [code, id] of Object.entries(ORDERS)) await visit(code, `/order/${id}`);
    for (const [code, id] of Object.entries(LELANG)) await visit(code, `/lelang/${id}`);
  } finally {
    fs.writeFileSync('data/extracts/qc054-impact.json', JSON.stringify({ at: new Date().toISOString(), result, blocked: [...new Set(sess.guard.blocked().map((e) => `${e.method} ${new URL(e.url).pathname} [${e.category}]`))] }, null, 1));
    await sess.context.close();
  }
});
