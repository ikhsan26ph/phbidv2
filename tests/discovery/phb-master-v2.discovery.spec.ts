import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page, Response } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig, getRoleCredentials } from '../../src/config/env';

/**
 * PHB-MASTER-V2 (read-only, staging, platform_admin) — spec check PHB001/002/003, steps 2 + 3.
 * Step 2: structure of /master/provinsi, /master/kota, /master/kemasan, /master/pelayaran:
 *   list headers/rows/info, buttons, filter panel, Riwayat, Tambah form fields, Edit form fields (opened, never saved).
 * Step 3: removal of non Provinsi/Kota wilayah masters: sidebar, direct URLs, API GETs.
 * Session is read-only (guard blocks every non-GET), so nothing can be saved even if a button is clicked by mistake.
 * Output: data/extracts/phb-master/v2.json + screenshots.
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const OUT = path.join(DIR, process.env.PHB_ONLY_MASTERS ? 'v2-masters.json' : 'v2.json');
const MASTERS = ['provinsi', 'kota', 'kemasan', 'pelayaran'];
const REMOVED_URLS = [
  '/master/kecamatan', '/master/kecamatan/tambah', '/master/kelurahan', '/master/kelurahan/tambah',
  '/master/desa', '/master/district', '/master/districts', '/master/wilayah', '/master/negara',
  '/master/provinsi/tambah', '/master/kota/tambah', '/master/waktu-perjalanan',
];
const API_PROBES = [
  '/provinces?page=1&limit=1', '/city?page=1&limit=1',
  '/districts?page=1&limit=1', '/district?page=1&limit=1', '/kecamatan?page=1&limit=1', '/kecamatans?page=1&limit=1',
  '/kelurahans?page=1&limit=1', '/kelurahan?page=1&limit=1', '/villages?page=1&limit=1', '/subdistricts?page=1&limit=1',
  '/waktu-perjalanan?page=1&limit=1', '/kemasans?page=1&limit=1', '/pelayarans?page=1&limit=1',
];

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(DIR, `v2-${name}.png`), fullPage: true }).catch(() => undefined);
}

/** Visible form controls in the main content (not the sidebar/header). */
async function formFields(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('[role=dialog]') ?? document.querySelector('form') ?? document.querySelector('main') ?? document.body;
    const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const labelOf = (el: Element) => {
      const id = el.getAttribute('id');
      const byFor = id ? root.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      if (byFor) return (byFor.textContent ?? '').trim();
      let p: Element | null = el.parentElement;
      for (let i = 0; i < 4 && p; i++, p = p.parentElement) {
        const l = p.querySelector('label');
        if (l) return (l.textContent ?? '').trim();
      }
      return el.getAttribute('aria-label') ?? '';
    };
    const ctrls = [...root.querySelectorAll('input, select, textarea, [role=combobox], button[role=switch], [role=radio], [role=checkbox]')].filter(vis);
    return {
      labels: [...root.querySelectorAll('label')].filter(vis).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()),
      controls: ctrls.map((el) => ({
        tag: el.tagName.toLowerCase(), type: el.getAttribute('type') ?? el.getAttribute('role') ?? '', name: el.getAttribute('name') ?? '',
        label: labelOf(el), placeholder: el.getAttribute('placeholder') ?? '', required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
        disabled: el.hasAttribute('disabled'), value: (el as HTMLInputElement).value ?? (el.textContent ?? '').trim().slice(0, 80),
        checked: el.getAttribute('aria-checked') ?? (el as HTMLInputElement).checked ?? null,
        options: el.tagName === 'SELECT' ? [...(el as HTMLSelectElement).options].map((o) => o.text).slice(0, 50) : undefined,
      })),
      buttons: [...root.querySelectorAll('button')].filter(vis).map((b) => (b.textContent ?? '').trim() || b.getAttribute('aria-label') || b.getAttribute('title') || '').filter(Boolean),
      text: (root as HTMLElement).innerText.slice(0, 2500),
    };
  });
}

async function listInfo(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector('main') ?? document.body;
    const t = main.querySelector('table');
    const rows = t ? [...t.querySelectorAll('tbody tr')].filter((r) => (r.textContent ?? '').trim()) : [];
    return {
      heading: [...main.querySelectorAll('h1,h2,h3')].map((h) => (h.textContent ?? '').trim()).filter(Boolean).slice(0, 6),
      breadcrumb: (main.querySelector('nav[aria-label*=read], [class*=breadcrumb]')?.textContent ?? '').trim(),
      headers: t ? [...t.querySelectorAll('thead th')].map((h) => (h.textContent ?? '').trim()) : [],
      rowCount: rows.length,
      rows: rows.slice(0, 3).map((r) => [...r.querySelectorAll('td')].map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim())),
      rowActions: rows[0] ? [...rows[0].querySelectorAll('button, a, [role=switch]')].map((b) => `${b.tagName.toLowerCase()}:${((b.textContent ?? '').trim() || b.getAttribute('aria-label') || b.getAttribute('title') || b.getAttribute('href') || '').slice(0, 40)}`) : [],
      info: (main as HTMLElement).innerText.match(/Menampilkan[^\n]*/)?.[0],
      buttons: [...main.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim() || b.getAttribute('aria-label') || '').filter((x) => x && x.length < 40),
      inputs: [...main.querySelectorAll('input')].map((i) => `${i.type}:${i.placeholder}`),
      contentLinks: [...main.querySelectorAll('a[href]')].filter((a) => !a.closest('aside')).map((a) => `${(a.textContent ?? '').trim()}|${new URL((a as HTMLAnchorElement).href).pathname}`).filter((x) => /master/.test(x)),
      selects: [...main.querySelectorAll('select')].map((s) => [...s.options].map((o) => o.text).join('/')),
    };
  });
}

function apiRecorder(page: Page, sink: unknown[]) {
  const on = async (r: Response) => {
    if (!r.url().includes('/api/') || /notifications|system\/status|auth\/|setting\/site|me\/organization/.test(r.url())) return;
    const info: Record<string, unknown> = { m: r.request().method(), url: r.url().replace(/^https:\/\/[^/]+/, ''), st: r.status() };
    try {
      const j = await r.json();
      const d = Array.isArray(j?.data) ? j.data : Array.isArray(j?.data?.items) ? j.data.items : null;
      info.total = j?.meta?.totalData ?? j?.meta?.total ?? (d ? d.length : undefined);
      info.keys = d?.[0] ? Object.keys(d[0]) : j?.data && typeof j.data === 'object' ? Object.keys(j.data) : undefined;
      info.first = d?.[0] ? JSON.stringify(d[0]).slice(0, 500) : undefined;
    } catch { /* not json */ }
    sink.push(info);
  };
  page.on('response', on);
  return () => page.off('response', on);
}

async function clickByText(page: Page, re: RegExp): Promise<boolean> {
  const loc = page.locator('button:not(aside *):not(header *), a:not(aside *):not(header *)').filter({ hasText: re }).first();
  if (!(await loc.count())) return false;
  await loc.click({ timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(2000);
  return true;
}

async function master(v: V2Session, name: string) {
  const page = v.page;
  const r: Record<string, unknown> = { name };
  const apis: unknown[] = [];
  const stop = apiRecorder(page, apis);
  await page.goto(`/master/${name}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await settle(page, 2500);
  r.final = new URL(page.url()).pathname;
  r.list = await listInfo(page);
  await shot(page, `${name}-list`);

  // Filter panel
  if (await clickByText(page, /^\s*Filter\s*$/)) {
    r.filter = await page.evaluate(() => {
      const pop = document.querySelector('[role=dialog], [data-radix-popper-content-wrapper], [role=menu]') as HTMLElement | null;
      if (pop) return pop.innerText.slice(0, 1500);
      const ap = [...document.querySelectorAll('button')].find((b) => /Terapkan/.test(b.textContent ?? ''));
      let c: HTMLElement | null = ap ?? null;
      for (let i = 0; i < 5 && c && !/Reset/.test(c.innerText); i++) c = c.parentElement;
      for (let i = 0; i < 2 && c; i++) c = c.parentElement;
      return c ? c.innerText.slice(0, 1500) : null;
    });
    // open comboboxes inside the filter to read the options
    const combos = page.locator('[role=combobox]:not(aside *):not(header *)');
    const opts: string[][] = [];
    for (let i = 0; i < Math.min(await combos.count(), 4); i++) {
      await combos.nth(i).click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(800);
      opts.push(await page.locator('[role=option]').allInnerTexts().catch(() => []));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
    r.filterOptions = opts;
    await shot(page, `${name}-filter`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }

  // Riwayat
  await page.goto(`/master/${name}`, { waitUntil: 'domcontentloaded' }); await settle(page, 1500);
  if (await clickByText(page, /Riwayat/)) {
    await page.waitForTimeout(2000);
    r.riwayat = { url: new URL(page.url()).pathname, ...(await formFields(page)) };
    await shot(page, `${name}-riwayat`);
    await page.keyboard.press('Escape');
  }

  // Tambah form (opened only)
  await page.goto(`/master/${name}`, { waitUntil: 'domcontentloaded' }); await settle(page, 1500);
  if (await clickByText(page, /Tambah/) || (await page.goto(`/master/${name}/tambah`, { waitUntil: 'domcontentloaded' }).then(() => true).catch(() => false))) {
    await settle(page, 1500);
    r.tambah = { url: new URL(page.url()).pathname, ...(await formFields(page)) };
    // read options of comboboxes (e.g. Provinsi for Kota)
    const combos = page.locator('[role=combobox]:not(aside *):not(header *)');
    const copts: Record<string, string[]> = {};
    for (let i = 0; i < Math.min(await combos.count(), 5); i++) {
      await combos.nth(i).click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(1000);
      copts[`combo${i}`] = (await page.locator('[role=option]').allInnerTexts().catch(() => [])).slice(0, 60);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
    (r.tambah as Record<string, unknown>).comboOptions = copts;
    await shot(page, `${name}-tambah`);
  }

  // Edit form of first row (opened only)
  await page.goto(`/master/${name}`, { waitUntil: 'domcontentloaded' }); await settle(page, 1500);
  const row = page.locator('table tbody tr').filter({ hasText: /\S/ }).first();
  const edit = row.locator('button, a').filter({ hasText: /Edit|Ubah/ }).first();
  const editAlt = row.locator('[aria-label*=dit i], [title*=dit i], a[href*=edit], button:has(svg)').first();
  const target = (await edit.count()) ? edit : (await editAlt.count()) ? editAlt : null;
  if (target) {
    await target.click({ timeout: 8000 }).catch(() => undefined);
    await settle(page, 2000);
    r.edit = { url: new URL(page.url()).pathname, ...(await formFields(page)) };
    await shot(page, `${name}-edit`);
  } else {
    r.edit = 'tombol Edit tidak ditemukan di baris pertama';
  }

  // Page size / pagination text
  await page.goto(`/master/${name}`, { waitUntil: 'domcontentloaded' }); await settle(page, 1500);
  r.footer = await page.evaluate(() => ((document.querySelector('main') as HTMLElement)?.innerText ?? '').split('\n').filter((l) => /Menampilkan|per halaman|Baris|Halaman|Tampilkan/i.test(l)).slice(0, 6));
  stop();
  r.apis = apis;
  return r;
}

test('PHB-MASTER-V2', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-V2', { module: 'Spek PHB001-003 master (V2)', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(30 * 60_000);
  if (!getRoleCredentials('platform_admin')) block(info, 'no creds');
  fs.mkdirSync(DIR, { recursive: true });
  const out: Record<string, unknown> = { at: new Date().toISOString(), host: new URL(getConfig().frontendBaseUrl).host };
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  const page = v.page;
  await settle(page, 2500);

  if (process.env.PHB_ONLY_MASTERS) { out.note = 'masters only rerun'; } else {
  // Step 3a: full sidebar incl. group labels
  out.sidebar = await page.evaluate(() => {
    const aside = document.querySelector('aside') ?? document.querySelector('nav');
    return {
      text: (aside as HTMLElement | null)?.innerText.split('\n').map((x) => x.trim()).filter(Boolean),
      links: [...(aside?.querySelectorAll('a[href]') ?? [])].map((a) => `${(a.textContent ?? '').trim()}|${new URL((a as HTMLAnchorElement).href).pathname}`),
    };
  });
  // expand collapsible groups (Master Wilayah / Master Operasional) if present
  for (const g of ['Master Wilayah', 'Master Operasional']) {
    const b = page.locator('aside button, aside [role=button]').filter({ hasText: g }).first();
    if (await b.count()) { await b.click().catch(() => undefined); await page.waitForTimeout(800); }
  }
  out.sidebarExpanded = await page.evaluate(() => [...(document.querySelector('aside')?.querySelectorAll('a[href]') ?? [])].map((a) => `${(a.textContent ?? '').trim()}|${new URL((a as HTMLAnchorElement).href).pathname}`));
  out.headerTabs = await page.evaluate(() => [...document.querySelectorAll('header button, header a, [role=tab]')].map((b) => (b.textContent ?? '').trim()).filter((t) => t && t.length < 30));
  // click header tab "Master Wilayah" to see its submenu
  const tab = page.locator('button, a, [role=tab]').filter({ hasText: /^\s*Master Wilayah\s*$/ }).first();
  if (await tab.count()) {
    await tab.click().catch(() => undefined); await page.waitForTimeout(1500);
    out.masterWilayahMenu = await page.evaluate(() => [...document.querySelectorAll('a[href*="/master/"]')].map((a) => `${(a.textContent ?? '').trim()}|${new URL((a as HTMLAnchorElement).href).pathname}`));
    await shot(page, 'menu-master-wilayah');
  }
  const tab2 = page.locator('button, a, [role=tab]').filter({ hasText: /^\s*Master Operasional\s*$/ }).first();
  if (await tab2.count()) {
    await tab2.click().catch(() => undefined); await page.waitForTimeout(1500);
    out.masterOperasionalMenu = await page.evaluate(() => [...document.querySelectorAll('a[href*="/master/"]')].map((a) => `${(a.textContent ?? '').trim()}|${new URL((a as HTMLAnchorElement).href).pathname}`));
    await shot(page, 'menu-master-operasional');
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

  // Step 3b: direct URLs
  const direct: unknown[] = [];
  for (const u of REMOVED_URLS) {
    const apis: unknown[] = [];
    const stop = apiRecorder(page, apis);
    const resp = await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((e) => String(e));
    await settle(page, 2000);
    stop();
    const body = (await page.locator('main').innerText().catch(() => '')) || (await page.locator('body').innerText().catch(() => ''));
    direct.push({ url: u, http: typeof resp === 'string' ? resp.slice(0, 80) : resp?.status(), final: new URL(page.url()).pathname, title: await page.title(), body: body.replace(/\s+/g, ' ').slice(0, 300), apis });
    await shot(page, `url${u.replace(/\//g, '_')}`);
  }
  out.directUrls = direct;
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

  // Step 3c: API GETs with the app's own token (GET only)
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  const auth = v.authHeader();
  out.apiProbes = await page.evaluate(async ({ api, auth, paths }) => {
    const res: unknown[] = [];
    for (const p of paths) {
      try {
        const r = await fetch(api + p, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
        const t = await r.text();
        let total: unknown; try { const j = JSON.parse(t); total = j?.meta?.totalData ?? j?.meta?.total ?? (Array.isArray(j?.data) ? j.data.length : undefined); } catch { /* */ }
        res.push({ path: p, st: r.status, total, body: t.slice(0, 250) });
      } catch (e) { res.push({ path: p, error: String(e).slice(0, 120) }); }
    }
    return res;
  }, { api, auth, paths: API_PROBES });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

  }
  // Step 2: each master page
  const ms: Record<string, unknown> = {};
  for (const m of MASTERS) {
    ms[m] = await master(v, m).catch((e) => ({ error: String(e).slice(0, 300) }));
    out.masters = ms;
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  }
  out.blocked = v.guard.events.filter((e: any) => e.action === 'block').map((e: any) => `${e.method} ${new URL(e.url).pathname}`);
  out.writes = v.writes.map((w) => `${w.method} ${w.path} ${w.status}`);
  out.failures = v.failures;
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  await v.close();
  declareStatus(info, 'PASSED', 'discovery');
});
