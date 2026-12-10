/**
 * Step-by-step UI explorer for designing the mutation scenarios (QA tool, not a test).
 *   EXPLORE_ROLE=<role> EXPLORE_STEPS=<steps.json> [EXPLORE_WRITES=1] npx playwright test --project=discovery tests/discovery/explore.discovery.spec.ts --reporter=list --output=/tmp/pw-explore
 * Without --writes every non-GET is blocked by the guard (dry run). --writes needs STAGING_WRITE_APPROVED=true and a
 * staging API host (enforced in the guard). Steps: {goto}|{click,nth?}|{clickSel}|{fill,value}|{select,value}|{press}|{wait}|{dump}|{shot}|{api}
 * Output: /tmp/explore/<n>-*.png|json and a summary on stdout.
 */
import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
import type { RoleKey } from '../../src/config/env';

type Step = Record<string, any>;
const role = process.env.EXPLORE_ROLE ?? '';
const stepsFile = process.env.EXPLORE_STEPS ?? '';
const writes = process.env.EXPLORE_WRITES === '1';
const OUT = '/tmp/explore';
fs.mkdirSync(OUT, { recursive: true });

test('EXPLORE', async ({ browser }) => {
  test.skip(!role || !stepsFile, 'set EXPLORE_ROLE and EXPLORE_STEPS');
  test.setTimeout(1_500_000);
  const steps: Step[] = JSON.parse(fs.readFileSync(stepsFile, 'utf8'));
  const s = await openV2Session(browser, role as RoleKey, { writes });
  if ('error' in s) throw new Error(s.error);
  if (!s.loginOk) throw new Error(`login failed ${s.landingPath}`);
  const page = s.page;
  page.setDefaultTimeout(15_000);
  let n = 0;
  const log = (...a: unknown[]) => console.log(`[${n}]`, ...a);
  try {
    for (const st of steps) {
      n++;
      try {
        if (st.goto) { await page.goto(st.goto, { waitUntil: 'domcontentloaded' }); await settle(page, st.settle ?? 2500); log('goto', page.url()); }
        else if (st.click !== undefined) {
          const loc = st.exact === false ? page.getByText(st.click) : page.locator(st.within ?? 'body').getByRole(st.role ?? 'button', { name: st.click, exact: st.exact ?? true });
          await loc.nth(st.nth ?? 0).click({ timeout: st.timeout ?? 15_000 });
          await page.waitForTimeout(st.after ?? 1200); log('click', st.click);
        } else if (st.clickText !== undefined) {
          await page.getByText(st.clickText, { exact: st.exact ?? true }).nth(st.nth ?? 0).click({ timeout: st.timeout ?? 15_000 }); await page.waitForTimeout(st.after ?? 1200); log('clickText', st.clickText);
        } else if (st.clickSel) { await page.locator(st.clickSel).nth(st.nth ?? 0).click(); await page.waitForTimeout(st.after ?? 1200); log('clickSel', st.clickSel); }
        else if (st.fill) { const l = st.label ? page.getByLabel(st.fill, { exact: st.exact ?? false }) : page.locator(st.fill); await l.nth(st.nth ?? 0).fill(String(st.value)); log('fill', st.fill, st.value); }
        else if (st.type) { await page.locator(st.type).nth(st.nth ?? 0).pressSequentially(String(st.value), { delay: 40 }); await page.waitForTimeout(st.after ?? 800); log('type', st.type, st.value); }
        else if (st.select) { const r = await page.locator(st.select).nth(st.nth ?? 0).selectOption(st.value); log('select', st.select, r); await settle(page, 1500); }
        else if (st.press) { await page.keyboard.press(st.press); await page.waitForTimeout(500); log('press', st.press); }
        else if (st.upload) { await page.locator(st.upload).nth(st.nth ?? 0).setInputFiles(st.file); await page.waitForTimeout(st.after ?? 2000); log('upload', st.upload); }
        else if (st.tamper) {
          // modify the JSON body of matching API writes (staging write sessions only)
          if (!writes) throw new Error('tamper needs EXPLORE_WRITES=1');
          const re = new RegExp(st.tamper);
          await page.route((u) => re.test(u.pathname) && /staging/.test(u.hostname), async (route) => {
            const req = route.request();
            if (req.method() === 'GET') return route.fallback();
            const body = JSON.parse(req.postData() ?? '{}');
            Object.assign(body, st.set ?? {});
            console.log('  TAMPERED', req.method(), new URL(req.url()).pathname, JSON.stringify(st.set));
            await route.continue({ postData: JSON.stringify(body) });
          });
          log('tamper', st.tamper);
        }
        else if (st.wait) { await page.waitForTimeout(st.wait); }
        else if (st.api) { const r = await apiGet(s, st.api); fs.writeFileSync(path.join(OUT, `${n}-api.json`), JSON.stringify(r, null, 2)); log('api', st.api, r.status, JSON.stringify(r.json).slice(0, st.len ?? 600)); }
        else if (st.eval) { const r = await page.evaluate(st.eval); log('eval', JSON.stringify(r).slice(0, st.len ?? 3000)); }
        if (st.dump || st.shot) {
          await page.screenshot({ path: path.join(OUT, `${n}.png`), fullPage: true }).catch(() => undefined);
          if (st.dump) {
            const d = await page.evaluate(() => {
              const scope = document.querySelector('[role=dialog]') ?? document.querySelector('form') ?? document.body;
              const main = (document.querySelector('[role=dialog]') as HTMLElement) ?? (document.querySelector('main') as HTMLElement) ?? document.body;
              const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; };
              return {
                url: location.pathname + location.search,
                dialog: Boolean(document.querySelector('[role=dialog]')),
                text: main.innerText.replace(/\n{2,}/g, '\n').slice(-4000),
                inputs: [...scope.querySelectorAll('input,textarea,select')].filter(vis).map((e) => `${e.tagName.toLowerCase()}#${e.id}[name=${e.getAttribute('name')}][ph=${e.getAttribute('placeholder')}][type=${e.getAttribute('type')}]=${(e as HTMLInputElement).value?.slice(0, 40)}`),
                buttons: [...scope.querySelectorAll('button,[role=option],[role=menuitem]')].filter(vis).map((b) => (b.textContent ?? '').trim().slice(0, 50)).filter(Boolean),
              };
            });
            fs.writeFileSync(path.join(OUT, `${n}-dump.json`), JSON.stringify(d, null, 2));
            log('dump', d.url, 'dialog', d.dialog);
            if (st.dump !== 'quiet') { console.log('  INPUTS', d.inputs.join(' | ').slice(0, 2500)); console.log('  BUTTONS', JSON.stringify(d.buttons).slice(0, 2500)); console.log('  TEXT', d.text.replace(/\s+/g, ' ').slice(-(st.len ?? 1500))); }
          }
        }
      } catch (e) {
        log('ERROR', JSON.stringify(st), String(e).split('\n')[0]);
        await page.screenshot({ path: path.join(OUT, `${n}-error.png`), fullPage: true }).catch(() => undefined);
        if (st.stopOnError !== false) break;
      }
    }
  } finally {
    console.log('WRITES', JSON.stringify(s.writes.map((w) => ({ m: w.method, p: w.path, st: w.status, body: w.body?.slice(0, 1500), resp: w.response?.slice(0, 800) })), null, 1));
    console.log('BLOCKED', JSON.stringify(s.guard.blocked().filter((e) => !e.url.includes('/cdn-cgi/')).map((e) => `${e.method} ${e.url} [${e.category}]`)));
    console.log('API>=400', JSON.stringify(s.failures.map((f) => `${f.method} ${f.path} ${f.status}`)));
    await s.close();
  }
});
