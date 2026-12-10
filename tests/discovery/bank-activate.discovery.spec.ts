import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';

// One-off (user request 2026-11-26): activate existing bank "BCA" on STAGING to unblock uji 17-20 (QC-037).
test('activate bank BCA (staging write)', async ({ browser }) => {
  test.skip(process.env.BANK_ACTIVATE !== '1', 'set BANK_ACTIVATE=1');
  const s = await openV2Session(browser, 'platform_admin', { writes: true });
  if ('error' in s) throw new Error(s.error);
  const before = (await apiGet(s, '/api/banks?limit=999')).json.data.find((b: any) => b.id === '91a1bf6f-7520-5fd1-a38a-582bcb3521e7');
  console.log('BEFORE', JSON.stringify({ nama: before.nama, status: before.status }));
  await s.page.goto('/master/bank');
  await s.page.waitForLoadState('networkidle').catch(() => {});
  const row = s.page.locator('tbody tr').filter({ has: s.page.getByRole('cell', { name: 'BCA', exact: true }) });
  if ((await row.count()) !== 1) throw new Error('expected exactly one BCA row');
  await row.getByRole('button', { name: 'Edit data' }).click();
  const form = s.page.locator('div', { has: s.page.getByRole('heading', { name: 'Edit Bank' }) }).last();
  await s.page.getByRole('heading', { name: 'Edit Bank' }).waitFor();
  if ((await s.page.getByRole('textbox', { name: 'Masukkan Nama Bank' }).last().inputValue()) !== 'BCA') throw new Error('edit form not on BCA');
  await form.getByRole('button', { name: 'Tidak Aktif' }).click();
  await s.page.getByRole('option', { name: 'Aktif', exact: true }).or(s.page.getByText('Aktif', { exact: true })).first().click();
  await form.getByRole('button', { name: 'Simpan' }).click();
  await s.page.waitForTimeout(2500);
  console.log('WRITES', JSON.stringify(s.writes.map((w) => ({ m: w.method, p: w.path, st: w.status, body: w.body }))));
  const after = (await apiGet(s, '/api/banks?limit=999')).json.data;
  console.log('AFTER', JSON.stringify(after.filter((b: any) => b.status).map((b: any) => ({ id: b.id, nama: b.nama, status: b.status, updatedAt: b.updatedAt }))));
  await s.page.screenshot({ path: 'data/extracts/bank-activate-2026-11-26.png' });
  await s.close();
});
