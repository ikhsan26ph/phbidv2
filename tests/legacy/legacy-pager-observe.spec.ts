import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { ATT } from '../../src/reporting/annotations';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials } from '../../src/config/env';

/** LEG-PAGER-<system>: structure (tags/classes/ids/labels only) of the page-size control and pager of the legacy order list. */
const AUTH_DIR = path.resolve(__dirname, '..', '..', '.auth');
const ORDER: Record<LegacySystem, string> = { laut: '/order/orderlist', darat: '/orderlist' };

for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  test(`LEG-PAGER-${sys} pager structure`, async ({ browser }, info) => {
    tagTest(info, `LEG-PAGER-${sys}`, { module: `Legacy ${sys} / Daftar`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(120_000);
    void fs; void AUTH_DIR;
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login not established (${li.landing})`);
      await page.goto(new URL(ORDER[sys], baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(3500);
      const d = await page.evaluate(() => {
        const strip = (h: string) => h.replace(/>[^<]{25,}</g, '>…<').replace(/\s+/g, ' ');
        const info = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && /Menampilkan\s+\d+\s+sampai/.test(e.textContent ?? ''));
        const container = info[0]?.closest('[class*=pagin], [class*=dataTables], div') ?? null;
        const selects = [...document.querySelectorAll('select')].map((s) => ({ id: s.id, name: s.getAttribute('name'), cls: s.className.slice(0, 40), opts: [...s.options].slice(0, 8).map((o) => o.value + '|' + (o.textContent ?? '').trim().slice(0, 15)) })).filter((s) => s.opts.some((o) => /^(10|20|25|50|100)\|/.test(o)) || /limit|length|size/i.test(s.id + (s.name ?? '')));
        const nextCandidates = [...document.querySelectorAll('a, button, li')].filter((e) => /^(next|›|»|>|selanjutnya|berikutnya)$/i.test((e.textContent ?? '').trim()) || /next/i.test(e.className)).slice(0, 5).map((e) => `${e.tagName}.${e.className.slice(0, 40)}#${e.id} text=${(e.textContent ?? '').trim().slice(0, 10)} onclick=${(e.getAttribute('onclick') ?? '').slice(0, 60)}`);
        const pageLinks = [...document.querySelectorAll('[class*=pagin] a, [class*=pagin] li, [class*=pagin] button, .paginate_button')].slice(0, 12).map((e) => `${e.tagName}.${e.className.slice(0, 30)} "${(e.textContent ?? '').trim().slice(0, 6)}" onclick=${(e.getAttribute('onclick') ?? '').slice(0, 50)}`);
        return { infoCount: info.length, containerHtml: container ? strip(container.outerHTML).slice(0, 1200) : null, selects, nextCandidates, pageLinks };
      });
      await info.attach(ATT.discovery, { body: JSON.stringify({ system: sys, ...d }, null, 2), contentType: 'application/json' });
      declareStatus(info, 'PASSED', 'pager structure recorded');
    } finally {
      await context.close();
    }
  });
}
