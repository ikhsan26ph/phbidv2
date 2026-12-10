import fs from 'node:fs';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * QC-059 follow-up (read-only, legacy admin): where do surat jalan / POD live in legacy?
 * Opens (GET navigation, no clicks) order/penugasan pages and records text lines + links/images/iframes
 * matching surat jalan / POD / dokumen keywords. Output: data/extracts/qc059-sj-pod.json
 * Extra paths: QC059_PATHS="darat:/x,laut:/y"
 */
const KW = /surat\s*jalan|\bSJ\b|\bPOD\b|proof|tanda\s*terima|bukti|dokumen|upload|berkas|file/i;
const PAGES: Array<[LegacySystem, string]> = [
  ['laut', '/order/uploaddokumen/1467'],
  ['laut', '/order/uploaddokumen/1032'],
  ['laut', '/order/uploaddokumen/1321'],
  ['laut', '/order/uploaddokumen/224'],
  ['darat', '/home/detailpenugasan/1896'],
  ['darat', '/home/detailpenugasan/1500'],
  ['darat', '/home/lihatdatatrackingpenugasan/1896'],
  ...((process.env.QC059_PATHS ?? '').split(',').filter(Boolean).map((x) => x.split(':') as [LegacySystem, string])),
];

test('QC-059: legacy surat jalan / POD location', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC059-SJPOD', { module: 'Penugasan', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(900_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  const out: Record<string, unknown>[] = [];
  for (const sys of ['laut', 'darat'] as LegacySystem[]) {
    const list = PAGES.filter(([s]) => s === sys);
    if (!list.length) continue;
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login failed`);
      for (const [, p] of list) {
        await page.goto(baseUrl.replace(/\/$/, '') + p, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
        await page.waitForTimeout(2500);
        const r = await page.evaluate((kw) => {
          const re = new RegExp(kw, 'i');
          const text = document.body?.innerText ?? '';
          const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
          const hits = lines.map((l, i) => (re.test(l) ? lines.slice(Math.max(0, i - 1), i + 3).join(' | ') : null)).filter(Boolean);
          const els = [...document.querySelectorAll('a[href],img[src],iframe[src],embed[src],object[data]')].map((e) => ({ tag: e.tagName, label: (e.textContent ?? '').trim().slice(0, 80), url: e.getAttribute('href') ?? e.getAttribute('src') ?? e.getAttribute('data') }))
            .filter((e) => e.url && !/^javascript|^#/.test(e.url) && (re.test(e.label) || re.test(e.url ?? '') || /assets|uploads|\.pdf|\.jpe?g|\.png/i.test(e.url ?? '')) && !/logo|icon|favicon|\/img\/|\/images\//i.test(e.url ?? ''));
          return { title: document.title, finalPath: location.pathname, hits: [...new Set(hits)].slice(0, 60), els: els.slice(0, 80), textHead: text.slice(0, 4000) };
        }, KW.source);
        out.push({ sys, path: p, ...r });
      }
    } finally {
      await context.close();
    }
  }
  fs.writeFileSync('data/extracts/qc059-sj-pod.json', JSON.stringify({ at: new Date().toISOString(), out }, null, 1));
});
