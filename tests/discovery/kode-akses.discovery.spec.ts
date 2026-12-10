/**
 * Read-only sweep: where does "kode akses" appear in V2, per role? (QC-025 / RH-14)
 *   npx playwright test --project=discovery tests/discovery/kode-akses.discovery.spec.ts --reporter=list --output=/tmp/pw-kodeakses
 * For each role: visit every internal menu link, look for the label in page text, and scan JSON keys of every
 * API GET response seen while the pages load. Output: data/extracts/discovery-kode-akses.json (values not stored).
 */
import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { getConfig, type RoleKey } from '../../src/config/env';

const ROLES: RoleKey[] = ['platform_admin', 'shipper_a', 'transporter'];
const TEXT_RE = /kode\s*akses|access\s*code/i;
const KEY_RE = /kode_?akses|kodeakses|access_?code|accesscode|akses_?kode/i;
const OUT = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'discovery-kode-akses.json');

test.describe.configure({ mode: 'serial' });
const result: Record<string, unknown> = {};

for (const role of ROLES) {
  test(`kode akses sweep: ${role}`, async ({ browser }) => {
    test.setTimeout(900_000);
    const s = await openV2Session(browser, role);
    if ('error' in s) throw new Error(s.error);
    if (!s.loginOk) throw new Error(`login failed ${s.landingPath}`);
    const page = s.page;
    const apiOrigin = new URL(getConfig().apiBaseUrl).origin;
    const apiHits: Record<string, { keys: string[]; sampleShape?: string }> = {};
    const apiSeen = new Set<string>();
    page.on('response', async (r) => {
      const u = new URL(r.url());
      if (u.origin !== apiOrigin || r.request().method() !== 'GET') return;
      apiSeen.add(u.pathname);
      const j = await r.json().catch(() => null);
      if (!j) return;
      const keys = new Set<string>();
      const walk = (v: any, pre: string, d: number) => {
        if (d > 7 || !v || typeof v !== 'object') return;
        const items = Array.isArray(v) ? v.slice(0, 3) : [v];
        for (const it of items) {
          if (!it || typeof it !== 'object') continue;
          for (const [k, x] of Object.entries(it)) {
            if (KEY_RE.test(k)) keys.add(pre + k + (x === null || x === '' ? ' (kosong)' : ` (${typeof x})`));
            walk(x, `${pre}${k}.`, d + 1);
          }
        }
      };
      walk(j, '', 0);
      if (keys.size) apiHits[u.pathname] = { keys: [...(apiHits[u.pathname]?.keys ?? []), ...keys].filter((k, i, a) => a.indexOf(k) === i) };
    });
    await settle(page, 2000);
    const links: string[] = await page.evaluate(() =>
      [...new Set([...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? '')
        .filter((h) => h.startsWith('/') && !h.startsWith('//') && !/logout|keluar/i.test(h)))],
    );
    const pages: Array<{ path: string; labels: string[] }> = [];
    for (const href of links) {
      try {
        await page.goto(href, { waitUntil: 'domcontentloaded' });
        await settle(page, 2500);
        const labels = (await page.evaluate(() => document.body.innerText)).split('\n').map((x) => x.trim()).filter((x) => /kode\s*akses|access\s*code/i.test(x));
        pages.push({ path: href, labels: [...new Set(labels)].slice(0, 10) });
      } catch (e) {
        pages.push({ path: href, labels: [`ERROR ${String(e).split('\n')[0]}`] });
      }
    }
    void TEXT_RE;
    result[role] = {
      landing: s.landingPath,
      pagesVisited: pages.length,
      pagesWithLabel: pages.filter((p) => p.labels.length && !p.labels[0].startsWith('ERROR')),
      pageErrors: pages.filter((p) => p.labels[0]?.startsWith('ERROR')).map((p) => p.path),
      apiEndpointsSeen: apiSeen.size,
      apiFieldHits: apiHits,
      blocked: s.guard.blocked().filter((e) => !e.url.includes('/cdn-cgi/')).map((e) => `${e.method} ${new URL(e.url).pathname} [${e.category}]`),
    };
    console.log(role, JSON.stringify(result[role], null, 1));
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
    await s.close();
  });
}
