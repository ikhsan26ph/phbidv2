import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
import type { RoleKey } from '../../src/config/env';
// GET only page probe for V2. V2_ROLE, V2_PATHS (comma), V2_OUT
test('v2 page probe', async ({ browser }) => {
  test.setTimeout(400_000);
  const s = await openV2Session(browser, (process.env.V2_ROLE ?? 'transporter') as RoleKey);
  if ('error' in s) throw new Error(s.error);
  const out: any[] = [];
  for (const p of (process.env.V2_PATHS ?? '').split(',').filter(Boolean)) {
    await s.page.goto(p);
    await s.page.waitForTimeout(5000);
    const text = (await s.page.locator('main').first().innerText().catch(async () => s.page.locator('body').innerText())).replace(/\s+/g, ' ');
    const buttons = await s.page.locator('button, a').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => ((e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)) + (e.tagName === 'A' ? ` -> ${(e as HTMLAnchorElement).getAttribute('href')}` : '')).filter(Boolean));
    out.push({ path: p, url: s.page.url(), text, buttons });
    await s.page.screenshot({ path: `/tmp/qa-probe/${process.env.V2_OUT ?? 'v2'}-${out.length}.png`, fullPage: true });
  }
  out.push({ writes: s.writes });
  fs.writeFileSync(`/tmp/qa-probe/${process.env.V2_OUT ?? 'v2'}.json`, JSON.stringify(out, null, 1));
  await s.close();
});
