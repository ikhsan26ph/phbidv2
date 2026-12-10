import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import type { RoleKey } from '../../src/config/env';

/**
 * DISC-FORMS (writes BLOCKED): maps the create/edit forms needed by the mutation scenarios
 * (RH-03/04/10/17-20/26/29). Opens pages, clicks only "Buat/Tambah/Edit"-type buttons that open a form,
 * dumps fields (label, name, placeholder, type, options) and screenshots. Nothing is submitted; any non-GET
 * the page attempts is blocked by the guard and recorded.
 * Output (git-ignored): data/extracts/discovery-forms-<role>.json + screenshots in data/extracts/forms/
 */
const OUT = path.resolve(__dirname, '../../data/extracts');
const SHOTS = path.join(OUT, 'forms');
const TARGETS: Record<string, string[]> = {
  platform_admin: (process.env.FORMS_ADMIN ?? '/order,/lelang,/master/barang,/master/consignee,/setting/sistem,/manajemen-vendor,/monitoring-invoice').split(','),
  shipper_a: (process.env.FORMS_SHIPPER ?? '/order,/master/barang').split(','),
  transporter: (process.env.FORMS_TRANSPORTER ?? '/vendor-portal/monitoring-invoice').split(','),
};
const OPENER = new RegExp(process.env.FORMS_OPENER ?? '^\\s*(\\+\\s*)?(Buat|Tambah|Create|Add|Edit|Ubah)\\b', 'i');

async function dumpForm(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('[role=dialog]') ?? document.querySelector('main') ?? document.body;
    const labelOf = (el: Element) => {
      const id = el.getAttribute('id');
      const l = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      if (l) return (l.textContent ?? '').trim();
      let p: Element | null = el.parentElement;
      for (let i = 0; i < 4 && p; i++, p = p.parentElement) {
        const lab = p.querySelector('label');
        if (lab && (lab.textContent ?? '').trim()) return (lab.textContent ?? '').trim();
      }
      return '';
    };
    const fields = [...root.querySelectorAll('input, select, textarea, [role=combobox], button[role=combobox]')].map((el) => ({
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute('type'),
      name: el.getAttribute('name'),
      id: el.getAttribute('id'),
      placeholder: el.getAttribute('placeholder'),
      role: el.getAttribute('role'),
      label: labelOf(el).slice(0, 80),
      text: el.tagName === 'BUTTON' ? (el.textContent ?? '').trim().slice(0, 80) : undefined,
      value: (el as HTMLInputElement).value?.slice(0, 80),
      disabled: (el as HTMLInputElement).disabled,
      options: el.tagName === 'SELECT' ? [...(el as HTMLSelectElement).options].slice(0, 40).map((o) => `${o.value}=${o.text.trim()}`) : undefined,
    }));
    const buttons = [...root.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim()).filter(Boolean).slice(0, 60);
    const headings = [...root.querySelectorAll('h1,h2,h3,h4,[role=dialog] [class*=title]')].map((h) => (h.textContent ?? '').trim()).filter(Boolean).slice(0, 20);
    const text = (root as HTMLElement).innerText.slice(0, 3000);
    return { inDialog: Boolean(document.querySelector('[role=dialog]')), url: location.pathname + location.search, headings, buttons, fields, text };
  });
}

for (const role of (process.env.FORMS_ROLES ?? 'platform_admin,shipper_a,transporter').split(',') as RoleKey[]) {
  test(`DISC-FORMS-${role}`, async ({ browser }, info) => {
    tagTest(info, `DISC-FORMS-${role}`, { module: 'Discovery / forms', layers: ['UI'], roles: [role] });
    test.setTimeout(1_200_000);
    fs.mkdirSync(SHOTS, { recursive: true });
    const opened = await openV2Session(browser, role);
    if ('error' in opened) block(info, opened.error);
    const s = opened as V2Session;
    if (!s.loginOk) { await s.close(); block(info, `login failed (${s.landingPath})`); }
    const out: Record<string, unknown> = { role, at: new Date().toISOString(), landing: s.landingPath, pages: [] as unknown[] };
    try {
      const page = s.page;
      await settle(page, 1500);
      out.menu = await page.evaluate(() => [...new Set([...document.querySelectorAll('aside a[href], nav a[href]')].map((a) => `${a.getAttribute('href')} | ${(a.textContent ?? '').trim()}`))]);
      out.header = await page.evaluate(() => [...document.querySelectorAll('header button, header [role=combobox], header select')].map((b) => (b.textContent ?? '').trim().slice(0, 80)));
      for (const p of TARGETS[role] ?? []) {
        const rec: Record<string, unknown> = { path: p };
        (out.pages as unknown[]).push(rec);
        await page.goto(p, { waitUntil: 'domcontentloaded' });
        await settle(page, 2500);
        rec.landed = new URL(page.url()).pathname;
        rec.page = await dumpForm(page);
        await page.screenshot({ path: path.join(SHOTS, `${role}${p.replace(/\//g, '_')}.png`), fullPage: true }).catch(() => undefined);
        const names = [...new Set(await page.locator('button, a').evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()).filter(Boolean)))];
        const openers = names.filter((n) => OPENER.test(n)).slice(0, 4);
        rec.openers = openers;
        rec.forms = [];
        for (const name of openers) {
          await page.goto(p, { waitUntil: 'domcontentloaded' });
          await settle(page, 2000);
          const el = page.locator('button, a').filter({ hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).first();
          if (!(await el.isVisible().catch(() => false))) continue;
          await el.click({ timeout: 10_000 }).catch(() => undefined);
          await page.waitForTimeout(3000);
          await settle(page, 1500);
          const f = await dumpForm(page);
          (rec.forms as unknown[]).push({ opener: name, ...f });
          await page.screenshot({ path: path.join(SHOTS, `${role}${p.replace(/\//g, '_')}__${name.replace(/[^a-z0-9]+/gi, '-').slice(0, 30)}.png`), fullPage: true }).catch(() => undefined);
          await page.keyboard.press('Escape').catch(() => undefined);
        }
      }
      out.blockedWrites = s.guard.blockedMutations().map((e) => `${e.method} ${e.url}`);
      out.attemptedWrites = s.writes.map((w) => ({ method: w.method, path: w.path, body: w.body?.slice(0, 500) }));
      fs.writeFileSync(path.join(OUT, `discovery-forms-${role}.json`), JSON.stringify(out, null, 2));
      declareStatus(info, 'PASSED', 'recorded');
    } finally {
      await s.close();
    }
  });
}

/** DISC-API-PROBE (GET only): full payload shapes of a few endpoints needed by RH-17..22/26/29 (written to data/extracts, git-ignored). */
const PROBES: Record<string, string[]> = {
  platform_admin: (process.env.PROBE_ADMIN ?? '/api/monitoring-invoice?page=1&limit=3,/api/setting/system,/api/setting/site,/api/setting/general,/api/auth/organizations').split(','),
  transporter: (process.env.PROBE_TRANSPORTER ?? '/api/vendor/finance/monitoring-invoice?page=1&limit=3,/api/vendor/finance/monitoring-invoice/metrics,/api/vendor/finance/shipper-options').split(','),
};
for (const role of (process.env.PROBE_ROLES ?? 'platform_admin,transporter').split(',') as RoleKey[]) {
  test(`DISC-API-PROBE-${role}`, async ({ browser }, info) => {
    tagTest(info, `DISC-API-PROBE-${role}`, { module: 'Discovery / API', layers: ['API'], roles: [role] });
    test.setTimeout(600_000);
    const opened = await openV2Session(browser, role);
    if ('error' in opened) block(info, opened.error);
    const s = opened as V2Session;
    if (!s.loginOk) { await s.close(); block(info, `login failed (${s.landingPath})`); }
    const { apiGet } = await import('../../src/scenarios/rehearsal-impl');
    const out: Record<string, unknown> = {};
    try {
      await settle(s.page, 1500);
      for (const p of PROBES[role] ?? []) {
        const r = await apiGet(s, p);
        out[p] = { status: r.status, json: r.json };
        // follow the first id of a list for its detail shape
        const first = Array.isArray(r.json?.data) ? r.json.data[0] : undefined;
        if (first?.id && /monitoring-invoice\?/.test(p)) {
          for (const d of (process.env.PROBE_DETAIL ?? (role === 'transporter' ? '/api/vendor/finance/invoices/{id},/api/vendor/finance/monitoring-invoice/{id}' : '/api/monitoring-invoice/{id},/api/invoices/{id}')).split(',')) {
            const dp = d.replace('{id}', first.id);
            const dr = await apiGet(s, dp);
            out[d] = { status: dr.status, json: dr.json };
          }
        }
      }
      fs.writeFileSync(path.join(OUT, `discovery-api-probe-${role}.json`), JSON.stringify(out, null, 2));
      declareStatus(info, 'PASSED', 'recorded');
    } finally {
      await s.close();
    }
  });
}
