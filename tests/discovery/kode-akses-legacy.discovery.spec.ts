/**
 * Read-only sweep of the LEGACY systems for "kode akses" (QC-025 / RH-14): which page/table holds it, and is it per
 * penugasan or per sopir? Logs in fresh (approved login POST), visits every internal menu link (GET only, guard on).
 *   npx playwright test --project=discovery tests/discovery/kode-akses-legacy.discovery.spec.ts --reporter=list --output=/tmp/pw-kodeakses-leg
 * Output: data/extracts/discovery-kode-akses-legacy.json (labels, table headers and counts only; no code values).
 */
import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials, type RoleKey } from '../../src/config/env';

const OUT = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'discovery-kode-akses-legacy.json');
const RE = /kode\s*akses|access\s*code|kode\s*login|kode\s*sopir|kode\s*tracking/i;
const result: Record<string, unknown> = {};

for (const sys of ['darat', 'laut'] as LegacySystem[]) {
  for (const role of ['platform_admin', 'transporter'] as RoleKey[]) {
    test(`legacy kode akses: ${sys} ${role}`, async ({ browser }) => {
      test.setTimeout(900_000);
      const creds = getRoleCredentials(role);
      test.skip(!creds, `no credentials for ${role}`);
      const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
      const page = await context.newPage();
      const key = `${sys}:${role}`;
      try {
        const li = await legacyLogin(page, sys, baseUrl, creds!);
        if (!li.ok) { result[key] = { login: 'failed', landing: li.landing }; return; }
        const origin = new URL(baseUrl).origin;
        const links: string[] = await page.evaluate((o) =>
          [...new Set([...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href)
            .filter((h) => h.startsWith(o) && !/logout|keluar|hapus|delete|batal|#$/i.test(h)))], origin);
        const pages: Array<Record<string, unknown>> = [];
        for (const href of links.slice(0, 80)) {
          const r = await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => null);
          if (!r) continue;
          await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
          await page.waitForTimeout(1500);
          const d = await page.evaluate((src) => {
            // eslint-disable-next-line
            const re = new RegExp(src, 'i');
            const lines = document.body.innerText.split('\n').map((x) => x.trim()).filter((x) => re.test(x));
            const tables = [...document.querySelectorAll('table')].map((t) => {
              const hs = [...t.querySelectorAll('th')].map((h) => (h.textContent ?? '').trim().replace(/\s+/g, ' '));
              const idx = hs.findIndex((h) => re.test(h));
              if (idx < 0) return null;
              const rows = [...t.querySelectorAll('tbody tr')].map((tr) => (tr.querySelectorAll('td')[idx]?.textContent ?? '').trim());
              return { headers: hs.slice(0, 16), column: hs[idx], rows: rows.length, filled: rows.filter((x) => x && x !== '-').length };
            }).filter(Boolean);
            const inputs = [...document.querySelectorAll('input,select,textarea')].map((e) => `${e.getAttribute('name') ?? e.id}`).filter((n) => re.test(n) || /akses|access/i.test(n));
            return { title: document.title, lines: [...new Set(lines)].slice(0, 8), tables, inputs };
          }, RE.source).catch(() => null);
          if (!d) continue;
          if (d.lines.length || d.tables.length || d.inputs.length) pages.push({ path: new URL(page.url()).pathname, ...d });
        }
        result[key] = { login: 'ok', landing: li.landing, linksVisited: Math.min(links.length, 80), hits: pages,
          blockedNonGet: guard.blocked().filter((e) => e.method !== 'GET').map((e) => `${e.method} ${new URL(e.url).pathname}`) };
      } finally {
        console.log(key, JSON.stringify(result[key], null, 1));
        const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
        fs.writeFileSync(OUT, JSON.stringify({ ...prev, [key]: result[key] }, null, 2));
        await context.close();
      }
    });
  }
}
