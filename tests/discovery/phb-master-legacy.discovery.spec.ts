import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page, Response } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * PHB-MASTER-LEGACY (read-only; list POSTs approved by user 2026-11-27 kemasan/pelayaran, 2026-11-30 provinsi/kota).
 * Legacy Darat/Laut admin: Provinsi, Kota, Kemasan, Pelayaran — menu location, list columns, filter/search, pager,
 * buttons, Tambah + Edit form fields (opened only, never submitted), and the full list data via the page's own list POST.
 * Output: data/extracts/phb-master/legacy.json + screenshots.
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const RE = /provinsi|kota|kemasan|pelayaran/i;

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(DIR, `legacy-${name}.png`), fullPage: true }).catch(() => undefined);
}

async function formOf(page: Page) {
  return page.evaluate(() => {
    const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); const s = getComputedStyle(e as HTMLElement); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden'; };
    const root = [...document.querySelectorAll('.modal.show, .modal.in, [role=dialog], .swal2-popup')].find(vis) ?? document.querySelector('form:not([action*=logout])') ?? document.body;
    const labelOf = (el: Element) => {
      const id = el.getAttribute('id');
      const l = id ? root.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      if (l) return (l.textContent ?? '').replace(/\s+/g, ' ').trim();
      let p: Element | null = el.parentElement;
      for (let i = 0; i < 3 && p; i++, p = p.parentElement) { const x = p.querySelector('label'); if (x) return (x.textContent ?? '').replace(/\s+/g, ' ').trim(); }
      return '';
    };
    return {
      modal: root !== document.body,
      title: (root.querySelector('.modal-title, h4, h3, h2') ?? {}).textContent?.trim(),
      controls: [...root.querySelectorAll('input, select, textarea')].filter((e) => vis(e) || (e as HTMLInputElement).type === 'file').map((el) => ({
        tag: el.tagName.toLowerCase(), type: el.getAttribute('type') ?? '', name: el.getAttribute('name') ?? '', id: el.id, label: labelOf(el),
        placeholder: el.getAttribute('placeholder') ?? '', required: el.hasAttribute('required'), value: (el as HTMLInputElement).value?.slice(0, 80),
        accept: el.getAttribute('accept') ?? '', options: el.tagName === 'SELECT' ? [...(el as HTMLSelectElement).options].map((o) => `${o.value}=${o.text.trim()}`).slice(0, 60) : undefined,
      })),
      buttons: [...root.querySelectorAll('button, input[type=submit], a.btn')].filter(vis).map((b) => ((b.textContent ?? '').trim() || (b as HTMLInputElement).value || b.getAttribute('title') || '').replace(/\s+/g, ' ')).filter(Boolean),
      text: ((root as HTMLElement).innerText ?? '').slice(0, 1500),
    };
  });
}

async function listOf(page: Page) {
  return page.evaluate(() => {
    const t = [...document.querySelectorAll('table')].find((x) => x.querySelector('thead th')) ?? null;
    const rows = t ? [...t.querySelectorAll('tbody tr')] : [];
    return {
      heading: [...document.querySelectorAll('h1,h2,h3,h4,.page-title,.card-title')].map((h) => (h.textContent ?? '').trim()).filter(Boolean).slice(0, 6),
      headers: t ? [...t.querySelectorAll('thead th')].map((h) => (h.textContent ?? '').replace(/\s+/g, ' ').trim()) : [],
      rowCount: rows.length,
      rows: rows.slice(0, 3).map((r) => [...r.querySelectorAll('td')].map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim())),
      rowActions: rows[0] ? [...rows[0].querySelectorAll('button, a, input')].map((b) => `${b.tagName.toLowerCase()}:${((b.textContent ?? '').trim() || b.getAttribute('title') || b.getAttribute('onclick') || b.getAttribute('href') || '').slice(0, 60)}`) : [],
      buttons: [...document.querySelectorAll('.content-wrapper button, .content-wrapper a.btn, main button, .card button, .card a.btn')].map((b) => ((b.textContent ?? '').trim() || b.getAttribute('title') || '').replace(/\s+/g, ' ')).filter((x) => x && x.length < 40),
      inputs: [...document.querySelectorAll('input:not([type=hidden])')].map((i) => `${(i as HTMLInputElement).type}:${i.getAttribute('name') ?? i.id}:${i.getAttribute('placeholder') ?? ''}`),
      selects: [...document.querySelectorAll('select')].map((s) => `${s.getAttribute('name') ?? s.id}:${[...s.options].map((o) => o.text.trim()).slice(0, 12).join('/')}`),
      info: (document.body.innerText.match(/(Menampilkan|Showing)[^\n]*/) ?? [''])[0],
    };
  });
}

async function visit(page: Page, guard: any, baseUrl: string, sys: LegacySystem, label: string, href: string) {
  const r: Record<string, unknown> = { sys, label, path: new URL(href).pathname };
  const posts: Array<Record<string, unknown>> = [];
  const h = async (resp: Response) => {
    if (resp.request().method() !== 'POST' || /ceklogin|cdn-cgi|events/.test(resp.url())) return;
    const body = await resp.text().catch(() => '');
    posts.push({ url: new URL(resp.url()).pathname, st: resp.status(), req: (resp.request().postData() ?? '').slice(0, 400), body });
  };
  page.on('response', h);
  const from = guard.events.length;
  await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(2000);
  r.list = await listOf(page);
  await shot(page, `${sys}-${label}-list`);

  // full data: walk the pager with the page's own "Selanjutnya" link; collect the list POST responses the page makes
  const listPost = posts.find((p) => /search/i.test(String(p.url)));
  if (listPost) {
    r.listPost = { url: listPost.url, req: listPost.req, sample: String(listPost.body).slice(0, 600) };
    const from = posts.indexOf(listPost);
    for (let i = 0; i < 40; i++) {
      const next = page.locator('a, button').filter({ hasText: /Selanjutnya/ }).last();
      if (!(await next.count()) || !(await next.isVisible().catch(() => false))) break;
      const before = posts.length;
      await next.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined); await page.waitForTimeout(800);
      if (posts.length === before) break;
    }
    const rows: Record<string, unknown>[] = [];
    let jumlah: unknown;
    for (const p of posts.slice(from).filter((x) => /search/i.test(String(x.url)))) {
      try { const j = JSON.parse(String(p.body)); jumlah = j.jumlah ?? jumlah; rows.push(...(j.datatbl ?? [])); } catch { /* */ }
    }
    const uniq = [...new Map(rows.map((x) => [String(x.ID), x])).values()];
    r.data = uniq; r.dataMeta = { jumlah, pagesCollected: posts.slice(from).length, reqs: posts.slice(from).map((x) => `${x.url} ${x.req}`) };
  }

  // Tambah form
  const add = page.locator('button, a').filter({ hasText: /Tambah|Add|\+ /i }).first();
  if (await add.count()) {
    const before = page.url();
    await add.click({ timeout: 8000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    r.tambah = { url: new URL(page.url()).pathname, ...(await formOf(page)) };
    await shot(page, `${sys}-${label}-tambah`);
    if (page.url() !== before) { await page.goto(href, { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined); await page.waitForTimeout(1500); }
    else { await page.keyboard.press('Escape'); await page.locator('.modal.show button.close, .modal.in button.close, .modal.show [data-dismiss=modal]').first().click({ timeout: 2000 }).catch(() => undefined); await page.waitForTimeout(800); }
  }

  // Edit form of first row
  const row = page.locator('table tbody tr').filter({ hasText: /\S/ }).first();
  const edit = row.locator('a, button').filter({ hasText: /Edit|Ubah/i }).first();
  const editAlt = row.locator('[title*=dit i], [onclick*=dit i], a[href*=edit i], .fa-edit, .fa-pencil, .btn-warning').first();
  const target = (await edit.count()) ? edit : (await editAlt.count()) ? editAlt : null;
  if (target) {
    await target.click({ timeout: 8000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    r.edit = { url: new URL(page.url()).pathname, ...(await formOf(page)) };
    await shot(page, `${sys}-${label}-edit`);
  } else r.edit = 'tombol Edit tidak ditemukan';

  page.off('response', h);
  r.posts = posts.map((p) => `${p.url} ${p.st}`);
  r.blocked = [...new Set(guard.events.slice(from).filter((e: any) => e.action === 'block' && !/cdn-cgi|events|beacon/.test(e.url)).map((e: any) => `${e.method} ${new URL(e.url).pathname}`))];
  return r;
}

test('PHB-MASTER-LEGACY', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-LEGACY', { module: 'Spek PHB001-003 master (legacy)', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(30 * 60_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no creds');
  fs.mkdirSync(DIR, { recursive: true });
  const out: Record<string, unknown> = { at: new Date().toISOString() };
  for (const sys of ['darat', 'laut'] as LegacySystem[]) {
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    if (!(await legacyLogin(page, sys, baseUrl, creds!)).ok) { out[sys] = { error: 'login' }; continue; }
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    const origin = new URL(baseUrl).origin;
    // menu structure: every link + its parent menu group text
    const menu = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => {
      const grp = a.closest('li.treeview, li.has-sub, li.nav-item.dropdown, li.menu-item-has-children')?.querySelector(':scope > a')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      return { text: (a.textContent ?? '').replace(/\s+/g, ' ').trim(), href: (a as HTMLAnchorElement).href, group: grp };
    }));
    const picks = menu.filter((m) => m.href.startsWith(origin) && RE.test(`${m.text} ${m.href}`) && !/hapus|delete|tambah|edit|logout/i.test(m.href));
    const uniq = [...new Map(picks.map((m) => [new URL(m.href).pathname.toLowerCase(), m])).values()];
    const pages: unknown[] = [];
    for (const m of uniq) {
      const label = (new URL(m.href).pathname.split('/').pop() ?? 'x').toLowerCase();
      pages.push({ menuText: m.text, menuGroup: m.group, ...(await visit(page, guard, baseUrl, sys, label, m.href).catch((e) => ({ error: String(e).slice(0, 200) }))) });
      out[sys] = { menu: uniq, pages };
      fs.writeFileSync(path.join(DIR, 'legacy.json'), JSON.stringify(out, null, 1));
    }
    out[sys] = { menu: uniq, pages };
    fs.writeFileSync(path.join(DIR, 'legacy.json'), JSON.stringify(out, null, 1));
    await context.close();
  }
  declareStatus(info, 'PASSED', 'discovery');
});
