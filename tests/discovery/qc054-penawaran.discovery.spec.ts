import fs from 'node:fs';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * QC-054 follow-up (read-only, legacy admin): scan the legacy lelang detail pages (GET only, same-origin
 * fetch of the page HTML; no clicks) and record the "TRANSPORTER PENERIMA LELANG" rows
 * (no, transporter name, tanggal terkirim, status harga) for every lelang in the legacy list extract.
 * Output: data/extracts/qc054-legacy-peserta.json
 * QC054_LIMIT=n limits lelang per system (for a dry run).
 */
const LIMIT = Number(process.env.QC054_LIMIT ?? 0);
const CONC = 6;

function ids(sys: LegacySystem): number[] {
  const f = sys === 'darat' ? 'data/extracts/legacy-darat-lelang.json' : 'data/extracts/legacy-laut-lelang.json';
  const rows = JSON.parse(fs.readFileSync(f, 'utf8')) as Array<Record<string, unknown>>;
  const out = rows.map((r) => Number(r.ID));
  return LIMIT ? out.slice(0, LIMIT) : out;
}

test('QC-054: legacy lelang peserta + status harga', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC054-PENAWARAN', { module: 'Migrasi akun', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(3 * 3600_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  const result: Record<string, unknown> = {};
  for (const sys of ['darat', 'laut'] as LegacySystem[]) {
    const { context, baseUrl, guard } = await newLegacyContext(browser, sys);
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login failed`);
      const list = ids(sys);
      const tmpl = sys === 'darat' ? '/home/detaillelang/' : '/lelang/detaillistLelang/';
      const rows = await page.evaluate(async ({ list, tmpl, conc }) => {
        const out: Record<string, unknown> = {};
        let i = 0;
        const worker = async () => {
          while (i < list.length) {
            const id = list[i++];
            try {
              const r = await fetch(tmpl + id, { credentials: 'same-origin' });
              const html = await r.text();
              const doc = new DOMParser().parseFromString(html, 'text/html');
              const txt = doc.body?.innerText ?? doc.body?.textContent ?? '';
              const m = /Penawaran\s*:\s*(\d+) dari (\d+)/.exec(txt);
              const tables = [...doc.querySelectorAll('table')].filter((t) => /Transporter/.test(t.textContent ?? '') && /Status Harga/.test(t.textContent ?? ''));
              const peserta = tables.flatMap((t) => [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim())));
              out[id] = { status: r.status, finalUrl: r.url.replace(location.origin, ''), penawaran: m ? `${m[1]} dari ${m[2]}` : null, peserta };
            } catch (e) { out[id] = { error: String(e) }; }
          }
        };
        await Promise.all(Array.from({ length: conc }, worker));
        return out;
      }, { list, tmpl, conc: CONC });
      result[sys] = { count: list.length, rows, blocked: [...new Set(guard.blocked().map((e) => `${e.method} ${new URL(e.url).pathname} [${e.category}]`))] };
    } finally {
      await context.close();
    }
  }
  fs.writeFileSync('data/extracts/qc054-legacy-peserta.json', JSON.stringify({ at: new Date().toISOString(), result }, null, 1));
});
