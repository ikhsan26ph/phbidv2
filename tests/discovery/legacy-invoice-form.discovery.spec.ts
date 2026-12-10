import fs from 'node:fs';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials } from '../../src/config/env';

// GET-only page probe on legacy demo. PROBE="laut:path,darat:path" ; PROBE_ROLE=transporter|shipper|admin ; PROBE_OUT=name
function creds(sys: LegacySystem, role: string) {
  if (role === 'admin') return getRoleCredentials('platform_admin')!;
  if (role === 'shipper') return getRoleCredentials(sys === 'laut' ? 'shipper_a' : 'shipper_b')!;
  if (sys === 'laut') return getRoleCredentials('transporter')!;
  return { username: process.env.PHBID_TRANSPORTER_DARAT_USERNAME!, password: process.env.PHBID_TRANSPORTER_DARAT_PASSWORD! };
}
test('legacy page probe (GET)', async ({ browser }) => {
  test.setTimeout(600_000);
  const role = process.env.PROBE_ROLE ?? 'transporter';
  const name = process.env.PROBE_OUT ?? 'probe';
  const targets = (process.env.PROBE ?? '').split(',').filter(Boolean).map((x) => { const i = x.indexOf(':'); return { sys: x.slice(0, i) as LegacySystem, path: x.slice(i + 1) }; });
  const out: any[] = [];
  for (const sys of ['laut', 'darat'] as LegacySystem[]) {
    const mine = targets.filter((t) => t.sys === sys);
    if (!mine.length) continue;
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    const li = await legacyLogin(page, sys, baseUrl, creds(sys, role));
    for (const t of mine) {
      const rec: any = { ...t, role, login: li };
      out.push(rec);
      if (!li.ok) continue;
      await page.goto(new URL(t.path, baseUrl).toString());
      await page.waitForTimeout(4000);
      rec.url = page.url();
      rec.text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      rec.fields = await page.locator('input, select, textarea').evaluateAll((els) => els.map((e) => ({ tag: e.tagName, type: (e as HTMLInputElement).type, id: e.id, name: e.getAttribute('name'), ph: e.getAttribute('placeholder'), val: (e as HTMLInputElement).value?.slice(0, 80), ro: (e as HTMLInputElement).readOnly || (e as HTMLInputElement).disabled, vis: (e as HTMLElement).offsetParent !== null, opts: e.tagName === 'SELECT' ? Array.from((e as HTMLSelectElement).options).slice(0, 15).map((o) => o.text.trim()) : undefined })));
      const slug = t.path.replace(/[^a-z0-9]+/gi, '_');
      fs.writeFileSync(`/tmp/qa-probe/${name}-${sys}-${slug}.html`, await page.content());
      await page.screenshot({ path: `/tmp/qa-probe/${name}-${sys}-${slug}.png`, fullPage: true });
    }
    await context.close();
  }
  fs.writeFileSync(`/tmp/qa-probe/${name}.json`, JSON.stringify(out, null, 1));
});
