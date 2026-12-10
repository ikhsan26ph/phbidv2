import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
// Riwayat master ACL check (read-only GETs only): shipper / transporter / admin open /master/riwayat/* and call audit API directly.
const OUT = '/tmp/qa-probe/riwayat-acl';
const MASTERS = ['provinsi', 'kota', 'kemasan', 'pelayaran'];
for (const role of ['shipper_a', 'transporter', 'platform_admin'] as const) {
  test(`riwayat acl ${role}`, async ({ browser }) => {
    test.setTimeout(600_000);
    const s = await openV2Session(browser, role as never);
    if ('error' in s) throw new Error(s.error);
    const page = s.page;
    const audit: Array<{ path: string; status: number; body: string }> = [];
    page.on('response', async (r) => { const u = new URL(r.url()); if (/\/audit\//.test(u.pathname)) audit.push({ path: u.pathname + u.search, status: r.status(), body: (await r.text().catch(() => '')).slice(0, 600) }); });
    await settle(page, 2000);
    const sidebar = await page.evaluate(() => Array.from(document.querySelectorAll('aside a[href], nav a[href]')).map((a) => `${(a as HTMLElement).innerText.trim().replace(/\s+/g, ' ')} -> ${a.getAttribute('href')}`));
    const res: Record<string, unknown> = { role, landing: s.landingPath, loginOk: s.loginOk, sidebarMaster: sidebar.filter((x) => /master|riwayat/i.test(x)) };
    const nav = async (p: string) => { audit.length = 0; await page.goto(p, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3500); return { finalUrl: new URL(page.url()).pathname, heading: (await page.locator('h1,h2').first().innerText().catch(() => '')).trim(), tabs: await page.locator('text=/Riwayat (Perubahan|Penghapusan)/ >> visible=true').allInnerTexts().catch(() => []) }; };
    res.compare_master_provinsi = await nav('/master/provinsi');
    for (const m of MASTERS) {
      const r: Record<string, unknown> = await nav(`/master/riwayat/${m}`);
      r.audit = [...audit];
      await page.screenshot({ path: `${OUT}/${role}-${m}.png`, fullPage: true });
      const tab = page.locator('text=/Riwayat Penghapusan/ >> visible=true').first();
      if (await tab.count()) { audit.length = 0; await tab.click().catch(() => undefined); await page.waitForTimeout(3000); r.auditPenghapusan = [...audit]; r.bodyPenghapusan = (await page.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400); await page.screenshot({ path: `${OUT}/${role}-${m}-hapus.png`, fullPage: true }); }
      res[m] = r;
    }
    // Direct API GETs with the session's own token (read-only)
    const auth = s.authHeader();
    const api = 'https://apiphbid-staging.prahu-hub.com/api';
    const direct: Record<string, unknown> = {};
    for (const m of MASTERS) for (const kind of ['changes', 'deletions']) {
      direct[`${m}/${kind}`] = await page.evaluate(async ([url, a]) => { try { const r = await fetch(url, { headers: a ? { authorization: a } : {} }); return { status: r.status, body: (await r.text()).slice(0, 500) }; } catch (e) { return { err: String(e) }; } }, [`${api}/audit/master/${m}/${kind}?page=1&pageSize=20`, auth ?? '']);
    }
    res.direct = direct;
    fs.writeFileSync(`${OUT}/${role}.json`, JSON.stringify(res, null, 1));
    await s.close();
  });
}
