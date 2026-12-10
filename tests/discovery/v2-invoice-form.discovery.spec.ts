import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
// GET only: V2 "Buat Invoice" form fields (no save). ORDER_ID env.
test('v2 invoice form probe', async ({ browser }) => {
  const s = await openV2Session(browser, 'transporter');
  if ('error' in s) throw new Error(s.error);
  await s.page.goto(`/vendor-portal/order/${process.env.ORDER_ID}/proses-invoice/buat-invoice`);
  await s.page.waitForTimeout(5000);
  const text = (await s.page.locator('main').innerText().catch(() => s.page.locator('body').innerText())).replace(/\s+/g, ' ');
  const fields = await s.page.locator('input, textarea, button[role=combobox], button').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => ({ tag: e.tagName, type: (e as HTMLInputElement).type, ph: e.getAttribute('placeholder'), val: (e as HTMLInputElement).value?.slice(0, 60), ro: (e as HTMLInputElement).readOnly || (e as HTMLInputElement).disabled, text: e.tagName === 'BUTTON' ? (e.textContent || '').trim().slice(0, 40) : undefined })));
  fs.writeFileSync('/tmp/qa-probe/v2-invoice-form.json', JSON.stringify({ text, fields }, null, 1));
  await s.page.screenshot({ path: '/tmp/qa-probe/v2-invoice-form.png', fullPage: true });
  console.log('WRITES', s.writes.length);
  await s.close();
});
