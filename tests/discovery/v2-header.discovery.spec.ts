import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig, type RoleKey } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/** DISC-HEADER: observe only (no click): header controls and sidebar links per role, to prepare RH-02 / RH-28. */
for (const role of ['platform_admin', 'transporter'] as RoleKey[]) {
  test(`DISC-HEADER-${role} header and menu (observe only)`, async ({ browser }, info) => {
    tagTest(info, `DISC-HEADER-${role}`, { module: 'Header', layers: ['UI'], roles: [role] });
    test.setTimeout(300_000);
    if (getConfig().guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');
    const s = await openV2Session(browser, role);
    if ('error' in s) block(info, s.error);
    const sess = s as Exclude<typeof s, { error: string }>;
    try {
      if (!sess.loginOk) block(info, `login not established (${sess.landingPath})`);
      await settle(sess.page, 2500);
      const out = await sess.page.evaluate(() => {
        const t = (e: Element) => (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
        const hdr = document.querySelector('header');
        return {
          path: location.pathname,
          hasHeader: !!hdr,
          headerButtons: hdr ? [...hdr.querySelectorAll('button, [role=combobox], a')].map((b) => ({ tag: b.tagName, text: t(b), title: b.getAttribute('title'), aria: b.getAttribute('aria-label'), haspopup: b.getAttribute('aria-haspopup'), icon: [...b.querySelectorAll('svg')].map((v) => v.getAttribute('class')?.match(/lucide-[a-z-]+/)?.[0]).filter(Boolean) })) : [],
          sidebar: [...document.querySelectorAll('aside a[href]')].map((a) => `${t(a)} -> ${a.getAttribute('href')}`),
        };
      });
      info.attach(ATT.discovery, { body: JSON.stringify(out, null, 2), contentType: 'application/json' });
      declareStatus(info, 'PASSED', `Observed header/menu for ${role}: ${out.headerButtons.length} header controls, ${out.sidebar.length} menu links.`);
    } finally {
      await sess.close();
    }
  });
}
