import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/** DISC-ROWHTML: tag/class/attribute skeleton of the first table row (text shortened), no clicks. */
test('DISC-ROWHTML-admin row skeletons', async ({ browser }, info) => {
  tagTest(info, 'DISC-ROWHTML-admin', { module: 'Navigasi', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(300_000);
  if (getConfig().guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  try {
    if (!sess.loginOk) block(info, 'login not established');
    const out: Record<string, unknown> = {};
    for (const p of ['/order', '/penugasan-tracking', '/lelang']) {
      await sess.page.goto(p, { waitUntil: 'domcontentloaded' });
      await settle(sess.page, 2500);
      out[p] = await sess.page.evaluate(() => {
        const skel = (e: Element, d = 0): string => {
          const attrs = [...e.attributes].filter((a) => /^(class|role|aria-label|title|href|type|data-state|onclick)$/.test(a.name)).map((a) => `${a.name}="${a.value.slice(0, 40)}"`).join(' ');
          const kids = [...e.children].map((c) => skel(c, d + 1)).join('');
          const text = e.children.length === 0 ? (e.textContent ?? '').trim().slice(0, 16) : '';
          return `<${e.tagName.toLowerCase()} ${attrs}>${text}${kids}</${e.tagName.toLowerCase()}>`;
        };
        const row = [...document.querySelectorAll('table tbody tr')].find((r) => r.children.length >= 3) ?? null;
        const cells = row ? [...row.children].map((c) => skel(c).slice(0, 900)) : [];
        const shell = (e: Element) => !!e.closest('aside, header, nav');
        const card = !row ? [...document.querySelectorAll('button, a[href], [role=button]')].filter((e) => !shell(e)).slice(0, 40).map((e) => `${e.tagName.toLowerCase()} text="${(e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 24)}" aria="${e.getAttribute('aria-label') ?? ''}" href="${e.getAttribute('href') ?? ''}" cls="${(e.getAttribute('class') ?? '').slice(0, 30)}"`) : [];
        return { hasTable: !!row, cells, card };
      });
    }
    await info.attach(ATT.discovery, { body: JSON.stringify(out, null, 2), contentType: 'application/json' });
    declareStatus(info, 'PASSED', 'skeleton recorded');
  } finally {
    await sess.close();
  }
});
