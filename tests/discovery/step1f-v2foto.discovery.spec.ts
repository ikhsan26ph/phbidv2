import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP1F (step 1, GET only): V2 penugasan detail for the legacy photo samples; records events[].fotos and images/third-party origins on the page. */
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const IDS = ['6a611f4f-a3d1-57ea-ac70-d95ef4311292', '6957b1ff-04c3-5641-b5f4-918c17a7eafb', '3c28047c-363c-5c93-8857-7df2cbf1733a'];
test('STEP1F-V2FOTO', async ({ browser }, info) => {
  tagTest(info, 'STEP1F-V2FOTO', { module: 'V2 / foto penugasan', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as Exclude<typeof s, { error: string }>;
  const ev: Record<string, unknown> = {};
  v.page.on('response', async (r) => { const u = new URL(r.url()); if (/\/events$/.test(u.pathname)) { try { ev[u.pathname] = await r.json(); } catch { /* */ } } });
  const out: unknown[] = [];
  for (const id of IDS) {
    const from = v.guard.events.length;
    await v.page.goto(`/penugasan-tracking/${id}`, { waitUntil: 'domcontentloaded' });
    await settle(v.page, 4000);
    const j = ev[`/api/penugasan-tracking/${id}/events`] as { data?: unknown } | undefined;
    const arr = Array.isArray(j?.data) ? (j!.data as Array<Record<string, unknown>>) : [];
    out.push({ id, raw: arr, events: arr.map((e) => ({ status: e.status ?? e.tahapan ?? e.type ?? e.event, at: e.createdAt ?? e.waktu ?? e.at, fotos: e.fotos, keys: Object.keys(e) })),
      rawIfNotArray: arr.length ? undefined : JSON.stringify(j).slice(0, 1500),
      text: (await v.page.evaluate(() => (document.querySelector('main') ?? document.body).innerText)).slice(0, 1500),
      imgs: await v.page.evaluate(() => [...document.querySelectorAll('main img[src]')].map((i) => (i as HTMLImageElement).src).slice(0, 20)),
      blocked: v.guard.events.slice(from).filter((e) => e.action === 'block' && !/openstreetmap|cloudflareinsights/.test(e.url)).map((e) => `${e.method} ${e.url.slice(0, 150)} ${e.category}`).slice(0, 20) });
  }
  await v.close();
  fs.writeFileSync(path.join(DIR, 'step1f-v2foto.json'), JSON.stringify(out, null, 2));
  declareStatus(info, 'PASSED', 'recorded');
});
