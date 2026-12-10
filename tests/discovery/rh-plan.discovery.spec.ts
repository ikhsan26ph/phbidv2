import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/**
 * DISC-RH-PLAN: structure needed to tighten RH-07/11/12/15/24 and to fill guide §5 "Akun dan organisasi".
 * GET navigation and reading only; no button other than the menu links is clicked. Output: labels and
 * request paths (no values except the organisation name and whether a labelled field is empty).
 * Result is also written to data/extracts/discovery-rh-plan.json (git-ignored).
 */
const EXTRACTS = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const rows = (f: string): Record<string, unknown>[] => JSON.parse(fs.readFileSync(path.join(EXTRACTS, f), 'utf8'));

/** "Label: value" pairs in the page, value reduced to filled/empty/length (no business data). */
const fields = (page: Page, pattern: string) =>
  page.evaluate((p) => {
    const re = new RegExp(p, 'i');
    const lines = document.body.innerText.split('\n').map((x) => x.trim()).filter(Boolean);
    const out: { label: string; next: string; filled: boolean }[] = [];
    lines.forEach((l, i) => {
      if (l.length < 40 && re.test(l)) {
        const inline = l.includes(':') ? l.split(':').slice(1).join(':').trim() : '';
        const v = inline || lines[i + 1] || '';
        out.push({ label: l.split(':')[0].slice(0, 40), next: v.length > 60 ? `<${v.length} chars>` : v.replace(/\d/g, '#'), filled: !!v && v !== '-' });
      }
    });
    return out.slice(0, 40);
  }, pattern);

const headings = (page: Page) => page.evaluate(() => [...document.querySelectorAll('h1,h2,h3,h4')].map((h) => (h.textContent ?? '').trim().slice(0, 50)).filter(Boolean).slice(0, 30));

function apiCalls(s: V2Session, from: number): string[] {
  const api = new URL(getConfig().apiBaseUrl).origin;
  return [...new Set(s.guard.events.slice(from).filter((e) => e.url.startsWith(api)).map((e) => `${e.method} ${new URL(e.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>')} ${e.action}`))];
}

async function visit(s: V2Session, p: string, wait = 3000): Promise<{ finalPath: string; headings: string[]; api: string[]; notFound: boolean }> {
  const from = s.guard.events.length;
  await s.page.goto(p, { waitUntil: 'domcontentloaded' });
  await settle(s.page, wait);
  const text = await s.page.evaluate(() => document.body.innerText);
  return { finalPath: new URL(s.page.url()).pathname, headings: await headings(s.page), api: apiCalls(s, from), notFound: /Halaman Tidak Tersedia/.test(text) };
}

test('DISC-RH-PLAN admin + transporter + shipper structure', async ({ browser }, info) => {
  tagTest(info, 'DISC-RH-PLAN', { module: 'Navigasi', layers: ['UI', 'API'], roles: ['platform_admin', 'transporter', 'shipper_a'] });
  test.setTimeout(600_000);
  if (getConfig().guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');
  const out: Record<string, unknown> = {};
  const orders = rows('v2-orders.json');
  const darat = new Map(rows('legacy-darat-order.json').map((r) => [String(r.decryptedID), r]));
  const custom = orders.filter((o) => o.legacySource === 'DARAT' && /^(SNO|SMD|SMP)\//.test(String(darat.get(String(o.legacyId))?.nomor_lelang ?? ''))).slice(0, 1)[0];
  const normalDarat = orders.find((o) => o.legacySource === 'DARAT' && o.noLelang && o.status === 'SELESAI');
  const laut = orders.find((o) => o.legacySource === 'LAUT' && o.status === 'SELESAI');

  for (const role of ['platform_admin', 'transporter', 'shipper_a'] as const) {
    const r = await openV2Session(browser, role);
    if ('error' in r) block(info, r.error);
    const s = r as V2Session;
    try {
      if (!s.loginOk) block(info, `login ${role} not established (${s.landingPath})`);
      await settle(s.page, 2500);
      const o: Record<string, unknown> = { landingPath: s.landingPath, organization: s.organization() ?? null };
      o.menu = await s.page.evaluate(() => [...document.querySelectorAll('aside a[href], nav a[href]')].map((a) => `${(a.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)} -> ${a.getAttribute('href')}`));
      if (role === 'platform_admin') {
        // RH-24 targets and RH-15 invoice list as seen by a role that has access
        const menu = o.menu as string[];
        const wanted = menu.filter((m) => /consignee|pengaturan|setting|vendor|transporter|invoice|keuangan|finance/i.test(m));
        const visits: Record<string, unknown> = {};
        for (const m of wanted.slice(0, 14)) {
          const href = m.split(' -> ')[1];
          if (href?.startsWith('/')) visits[m] = await visit(s, href);
        }
        o.menuVisits = visits;
        // RH-11 custom vs normal order detail
        if (custom) o.customOrderDetail = { code: custom.orderCode, ...(await visit(s, `/order/${custom.id}`, 3500)), fields: await fields(s.page, 'lelang|tipe|jenis|metode|langsung|custom|order') };
        if (normalDarat) o.normalOrderDetail = { code: normalDarat.orderCode, ...(await visit(s, `/order/${normalDarat.id}`, 3500)), fields: await fields(s.page, 'lelang|tipe|jenis|metode|langsung|custom|order') };
        // RH-07 labels for pengirim / penerima / barang / armada (Darat FTL and Laut FCL)
        if (normalDarat) {
          await visit(s, `/order/${normalDarat.id}`, 3500);
          o.rh07Darat = await fields(s.page, 'pengirim|penerima|barang|armada|kendaraan|nopol|polisi|truk|muatan');
        }
        if (laut) {
          await visit(s, `/order/${laut.id}`, 3500);
          o.rh07Laut = await fields(s.page, 'pengirim|penerima|barang|armada|kontainer|container|kapal|muatan');
        }
      }
      out[role] = o;
    } finally {
      await s.close();
    }
  }
  const body = JSON.stringify(out, null, 2);
  fs.writeFileSync(path.join(EXTRACTS, 'discovery-rh-plan.json'), body);
  await info.attach(ATT.discovery, { body, contentType: 'application/json' });
  declareStatus(info, 'PASSED', 'structure recorded in data/extracts/discovery-rh-plan.json');
});
