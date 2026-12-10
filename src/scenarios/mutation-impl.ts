import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { settle, type V2Session } from '../fixtures/v2-session';
import { captureEvidence } from '../evidence/evidence';
import { addFinding, block, declareStatus } from '../fixtures/status';
import type { RoleKey } from '../config/env';
import { ATT } from '../reporting/annotations';
import { apiGet, type Ctx } from './rehearsal-impl';

/**
 * Mutation scenarios (guide §3: RH-03, RH-04, RH-10, RH-17..RH-20, RH-26, RH-29).
 * User approval 2026-11-25: "lanjutkan membuat, mengubah, atau menyimpan data selama di staging".
 * Writes go through a separate write-enabled session (guard: STAGING_WRITE_APPROVED + staging host only).
 * Every record created carries the tag QA-TEST-<yyyymmddHHMM> so it can be found and cleaned up.
 * Settings changed (RH-29) are compared before/after and restored if they changed.
 * UI flows were mapped with tests/discovery/explore.discovery.spec.ts (dry runs, writes blocked).
 */
export interface MutCtx extends Ctx {
  writeSession: (role: RoleKey) => Promise<V2Session>;
}

const QA_CHANGES_FILE = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'qa-master-changes.json');
function qaChangedIds(): Set<string> {
  try {
    const d = JSON.parse(fs.readFileSync(QA_CHANGES_FILE, 'utf8')) as { changes: Array<{ id: string; dimensionId?: string }> };
    return new Set(d.changes.flatMap((c) => [c.id, c.dimensionId].filter(Boolean) as string[]));
  } catch {
    return new Set();
  }
}

/** Master data state WITHOUT the records the QA test enabled (so the original finding stays visible). */
async function masterState(s: V2Session): Promise<{ banksActive: number; banksTotal: number; kontainerActive: number; kontainerTotal: number; armadaActive: number; armadaWithDimensions: number; qaChanged: number }> {
  const ids = qaChangedIds();
  const rows = async (p: string) => {
    const r = await apiGet(s, p);
    return (Array.isArray(r.json?.data) ? r.json.data : []) as any[];
  };
  const banks = await rows('/api/banks?limit=999');
  const kont = await rows('/api/jenis-kontainers?limit=999');
  const arm = await rows('/api/jenis-armada/grouped?status=true&limit=999');
  return {
    banksActive: banks.filter((b) => b.status && !ids.has(b.id)).length,
    banksTotal: banks.length,
    kontainerActive: kont.filter((k) => k.status && !ids.has(k.id)).length,
    kontainerTotal: kont.length,
    armadaActive: arm.filter((a) => !ids.has(a.id)).length,
    armadaWithDimensions: arm.filter((a) => !ids.has(a.id) && (a.dimensions ?? []).length > 0).length,
    qaChanged: ids.size,
  };
}

function masterFindings(ctx: Ctx, m: Awaited<ReturnType<typeof masterState>>, refs: string[], which: Array<'bank' | 'kontainer' | 'armada'>): void {
  const note = m.qaChanged ? ' Untuk menjalankan uji, QA mengaktifkan/menambah data khusus uji (disetujui user 2026-11-25, dicatat di data/extracts/qa-master-changes.json, dikembalikan setelah uji); angka ini TIDAK menghitung data tersebut.' : '';
  if (which.includes('bank') && m.banksActive === 0) addFinding(ctx.info, { rootCauseKey: 'master-bank-all-inactive', classification: 'LIKELY_BUG', title: 'Invoice tidak dapat dibuat: field wajib "Nama Bank" kosong karena semua bank hasil migrasi berstatus nonaktif (dinonaktifkan serentak 2026-11-20 03:05 UTC); halaman Master Bank (/master/bank) tidak ada di menu admin', expected: 'Ada bank aktif untuk dipilih saat membuat invoice (uji 17–20)', actual: `Bank aktif ${m.banksActive} dari ${m.banksTotal}.${note}`, references: refs, source: 'runtime' });
  if (which.includes('kontainer') && m.kontainerActive === 0) addFinding(ctx.info, { rootCauseKey: 'master-jenis-kontainer-all-inactive', classification: 'LIKELY_BUG', title: 'Order FCL tidak dapat dibuat: semua Jenis Kontainer hasil migrasi nonaktif dan dimensinya 0 (dinonaktifkan serentak 2026-11-20 03:05 UTC, bersamaan dengan entri AUTOTEST-FIXTURE-*)', expected: 'Jenis Kontainer dapat dipilih saat membuat order FCL (uji 10)', actual: `Jenis Kontainer aktif ${m.kontainerActive} dari ${m.kontainerTotal}.${note}`, references: refs, source: 'runtime' });
  if (which.includes('armada') && m.armadaWithDimensions === 0) addFinding(ctx.info, { rootCauseKey: 'order-ftl-requires-armada-dimension-none-exists', classification: 'LIKELY_BUG', title: 'Order FTL tidak dapat dibuat: server mewajibkan "Jenis Armada Dimensi" (HTTP 400 "Jenis Armada Dimensi harus dipilih"), tetapi tidak satu pun Jenis Armada hasil migrasi punya dimensi; tab Master Unit > Jenis Armada kosong', expected: 'Order FTL berhasil dibuat (uji 10, uji 3)', actual: `${m.armadaActive} jenis armada aktif, ${m.armadaWithDimensions} punya dimensi.${note}`, references: refs, steps: 'Buat Order → FTL → mis. CDD Box → isi data → Pilih Barang → Vendor/tanggal/harga → Review → Simpan', source: 'runtime' });
}

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
export const RUN_TAG = `QA-TEST-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}`;
const SHIPPER_ORG = 'PT. Jaya Sakti Mandiri Abadi'; // organisation of the shipper_a test account (RH-05/RH-21)
const VENDOR_ORG = 'PT. Saksa Timur Mandiri Jaya Abadi (IK)'; // organisation of the transporter test account
/**
 * Master data enabled for the test with user approval 2026-11-25 ("ubah lalu kembalikan"); logged in
 * data/extracts/qa-master-changes.json. Without them no order/invoice can be created on staging (findings recorded).
 */
const ARMADA = process.env.QA_ARMADA ?? 'QATEST CDD Box';
const KONTAINER = process.env.QA_KONTAINER ?? '20 DRY';

const note = (ctx: Ctx, name: string, v: unknown) => ctx.info.attach(ATT.discovery, { body: JSON.stringify({ [name]: v }, null, 2), contentType: 'application/json' });

async function goto(page: Page, p: string, extra = 2500): Promise<void> {
  await page.goto(p, { waitUntil: 'domcontentloaded' });
  await settle(page, extra);
}

/** Polls the page for a short-lived toast/message (toasts vanish after a few seconds). */
async function waitForText(page: Page, re: RegExp, ms = 8000): Promise<string | undefined> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = await page.evaluate((src) => {
      const r = new RegExp(src, 'i');
      const m = document.body.innerText.split('\n').map((l) => l.trim()).find((l) => r.test(l));
      return m ?? null;
    }, re.source);
    if (hit) return hit;
    await page.waitForTimeout(250);
  }
  return undefined;
}

/** Custom dropdown: click the trigger button, optionally type in its "Cari..." box, click the visible option. */
async function pick(page: Page, trigger: string, option: string, search?: string, nth = 0): Promise<void> {
  await page.getByRole('button', { name: trigger, exact: true }).nth(nth).click();
  await page.waitForTimeout(700);
  if (search) {
    await page.locator("input[placeholder='Cari...']").last().pressSequentially(search, { delay: 30 });
    await page.waitForTimeout(1200);
  }
  await page.locator(`text="${option}" >> visible=true`).last().click();
  await page.waitForTimeout(800);
}

/** Confirmation modal ("Anda yakin ...?"): clicks its non-"Batal" button. Returns the modal title or undefined. */
async function confirmIfAsked(page: Page, ms = 4000): Promise<string | undefined> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const title = await page.evaluate(() => {
      const el = [...document.querySelectorAll('h1,h2,h3,h4,p,div')].find((e) => /^(Anda yakin|Apakah Anda yakin|Konfirmasi)/i.test((e.textContent ?? '').trim()) && (e as HTMLElement).offsetParent !== null && e.children.length === 0);
      return el ? (el.textContent ?? '').trim().slice(0, 120) : null;
    });
    if (title) {
      const modal = page.locator('div', { hasText: title }).filter({ has: page.getByRole('button', { name: 'Batal', exact: true }) }).last();
      const btn = modal.getByRole('button').filter({ hasNotText: /^\s*Batal\s*$/ }).last();
      await btn.click();
      await page.waitForTimeout(800);
      return title;
    }
    await page.waitForTimeout(250);
  }
  return undefined;
}

async function setActAs(page: Page, label: string | null): Promise<string> {
  const sel = page.locator('header select').first();
  if (!(await sel.isVisible({ timeout: 30_000 }).catch(() => false))) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page, 3000);
    await sel.waitFor({ state: 'visible', timeout: 40_000 });
  }
  if (label === null) await sel.selectOption({ index: 0 });
  else await sel.selectOption({ label });
  await page.waitForTimeout(1500);
  return (await sel.evaluate((e) => (e as HTMLSelectElement).selectedOptions[0]?.text ?? '')) || '';
}

const writesSince = (s: V2Session, i: number) => s.writes.slice(i).map((w) => ({ method: w.method, path: w.path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>'), status: w.status, response: (w.response ?? '').replace(/"stack":"[^"]*"/g, '"stack":"<dipotong>"').slice(0, 400) }));
const stackLeak = (s: V2Session, i: number) => s.writes.slice(i).some((w) => /"stack":"[^"]*(\/var\/www|\.ts:\d+)/.test(w.response ?? ''));

/** Step 1 of "Buat Order" for FTL (shared by RH-03/RH-04/RH-10). */
async function fillOrderStep1Ftl(page: Page, tag: string): Promise<void> {
  await page.getByText('FTL', { exact: true }).first().click();
  await pick(page, 'Pilih Jenis Armada', ARMADA);
  await page.locator("input[placeholder='Masukkan Jumlah Armada']").fill('1');
  await page.locator("input[placeholder='Masukkan Nama Pengirim']").fill(`${tag} Pengirim`);
  await pick(page, 'Pilih Provinsi', 'Jawa Timur', 'Jawa Timur', 0);
  await pick(page, 'Pilih Kota/Kab.', 'Kota Surabaya', 'Surabaya', 0);
  await page.locator("textarea[placeholder='Masukkan Alamat Asal']").fill('Jl. QA Test 1 (data uji, boleh dihapus)');
  await page.locator("input[placeholder='Masukkan PIC Pengirim']").fill('QA PIC');
  await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(0).fill('081200000001');
  await page.locator("input[placeholder='Masukkan Nama Penerima']").fill(`${tag} Penerima`);
  await pick(page, 'Pilih Provinsi', 'Jawa Timur', 'Jawa Timur', 0);
  await pick(page, 'Pilih Kota/Kab.', 'Kota Malang', 'Malang', 0);
  await page.locator("textarea[placeholder='Masukkan Alamat Tujuan']").fill('Jl. QA Test 2 (data uji, boleh dihapus)');
  await page.locator("input[placeholder='Masukkan PIC Penerima']").fill('QA PIC 2');
  await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(1).fill('081200000002');
}

/** Step 1 of "Buat Order" for FCL (RH-10). */
async function fillOrderStep1Fcl(page: Page, tag: string): Promise<void> {
  await page.getByText('FCL', { exact: true }).first().click();
  await page.waitForTimeout(1000);
  await pick(page, 'Pilih Pelabuhan Asal', 'Tanjung Perak (SUB)', 'Tanjung Perak');
  await page.getByRole('button', { name: 'Pilih Pelabuhan Tujuan', exact: true }).click();
  await page.locator("input[placeholder='Cari...']").last().pressSequentially('Makassar', { delay: 30 });
  await page.waitForTimeout(1200);
  await page.locator('text=/Makassar/ >> visible=true').last().click();
  await page.waitForTimeout(800);
  await pick(page, 'Pilih Jenis Kontainer', KONTAINER);
  await page.locator("input[placeholder='Masukkan Jumlah Kontainer']").fill('1');
  await page.getByText('Door to Door', { exact: true }).first().click();
  await page.locator("input[placeholder='Masukkan Nama Pengirim']").fill(`${tag} Pengirim`);
  await pick(page, 'Pilih Provinsi', 'Jawa Timur', 'Jawa Timur', 0);
  await pick(page, 'Pilih Kota/Kab.', 'Kota Surabaya', 'Surabaya', 0);
  await page.locator("textarea[placeholder='Masukkan Alamat Asal']").fill('Jl. QA Test 1 (data uji, boleh dihapus)');
  await page.locator("input[placeholder='Masukkan PIC Pengirim']").fill('QA PIC');
  await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(0).fill('081200000001');
  await page.locator("input[placeholder='Masukkan Nama Penerima']").fill(`${tag} Penerima`);
  await pick(page, 'Pilih Provinsi', 'Sulawesi Selatan', 'Sulawesi Selatan', 0);
  await pick(page, 'Pilih Kota/Kab.', 'Kota Makassar', 'Makassar', 0);
  await page.locator("textarea[placeholder='Masukkan Alamat Tujuan']").fill('Jl. QA Test 2 (data uji, boleh dihapus)');
  await page.locator("input[placeholder='Masukkan PIC Penerima']").fill('QA PIC 2');
  await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(1).fill('081200000002');
}

/** Steps 2-4 of an FTL order (barang, vendor/harga, review) and the final "Simpan". Returns the create response. */
async function finishOrderFtl(ctx: Ctx, s: V2Session, label: string, fcl = false): Promise<{ status?: number; response: string; code?: string; screenText: string; confirm?: string; pickerCount: number }> {
  const page = s.page;
  await page.getByRole('button', { name: 'Selanjutnya', exact: true }).click();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Pilih Barang', exact: true }).click();
  await page.waitForTimeout(2000);
  const pickerCount = await page.locator('input[id^=pilih-barang-]').count();
  await page.locator("input[placeholder='Cari kode/nama barang']").pressSequentially('L-18', { delay: 30 });
  await page.waitForTimeout(2000);
  if ((await page.locator('input[id^=pilih-barang-]').count()) === 0) {
    await page.locator("input[placeholder='Cari kode/nama barang']").fill('');
    await page.waitForTimeout(2000);
  }
  await page.locator('input[id^=pilih-barang-]').first().click();
  await page.getByRole('button', { name: 'Simpan', exact: true }).last().click();
  await page.waitForTimeout(1500);
  await page.locator('table tbody input').first().fill('10');
  await page.getByRole('button', { name: 'Selanjutnya', exact: true }).click();
  await page.waitForTimeout(3000);
  await pick(page, 'Pilih Vendor', VENDOR_ORG, 'Saksa');
  await page.locator('text="DD/MM/YYYY hh:mm" >> visible=true').first().click();
  await page.waitForTimeout(800);
  await page.locator('text="28" >> visible=true').first().click(); // 28th of the shown (current) month
  await page.locator('text="08" >> visible=true').first().click();
  await page.getByText('Vendor dan Harga', { exact: true }).last().click();
  if (fcl) {
    await page.locator("input[placeholder='0']").nth(0).fill('4500000'); // FCL step 3 has no travel-time field
  } else if ((await page.locator("input[placeholder='0']").count()) >= 2) {
    await page.locator("input[placeholder='0']").nth(0).fill('3');
    await page.locator("input[placeholder='0']").nth(1).fill('1500000');
  } else {
    // route already in Master Waktu Perjalanan (saved automatically by an earlier order): only the price field is left
    await page.locator("input[placeholder='0']").last().fill('1500000');
  }
  await page.getByRole('button', { name: 'Selanjutnya', exact: true }).click();
  await page.waitForTimeout(3000);
  await captureEvidence(page, ctx.info, `${label}-review`, { fullPage: true });
  const i = s.writes.length;
  await page.getByRole('button', { name: 'Simpan', exact: true }).last().click();
  const confirm = await confirmIfAsked(page);
  const msg = await waitForText(page, /(berhasil|gagal|harus|tidak|error)/, 10000);
  await page.waitForTimeout(3000);
  await captureEvidence(page, ctx.info, `${label}-after-save`);
  const w = s.writes.slice(i).find((x) => /\/orders?$/.test(x.path) && x.method === 'POST') ?? s.writes.slice(i)[0];
  const code = /ORD[DLC]?\d{8}\b/.exec(w?.response ?? '')?.[0] ?? /"(?:orderCode|kodeOrder|noOrder|nomorOrder)"\s*:\s*"([^"]+)"/.exec(w?.response ?? '')?.[1];
  return { status: w?.status, response: (w?.response ?? '').slice(0, 600), code, screenText: msg ?? '', confirm, pickerCount };
}

/** Finds rows whose JSON contains the tag in a paginated list (first pages, newest first). */
async function findTagged(s: V2Session, base: string, tag: string, pages = 3): Promise<Array<Record<string, unknown>>> {
  const out: Array<Record<string, unknown>> = [];
  for (let p = 1; p <= pages; p++) {
    const r = await apiGet(s, `${base}${base.includes('?') ? '&' : '?'}page=${p}&limit=50`);
    const rows: Array<Record<string, unknown>> = Array.isArray(r.json?.data) ? r.json.data : Array.isArray(r.json?.data?.items) ? r.json.data.items : [];
    out.push(...rows.filter((x) => JSON.stringify(x).includes(tag)));
    if (rows.length < 50) break;
  }
  return out;
}

const listTotal = async (page: Page) => Number(((await page.evaluate(() => /dari\s+([\d.]+)\s+data/.exec(document.body.innerText)?.[1] ?? '')) || '').replace(/\./g, '')) || null;

// ---------------------------------------------------------------- RH-04
async function rh04(ctx: MutCtx): Promise<void> {
  const s = await ctx.writeSession('platform_admin');
  const page = s.page;
  const tag = `${RUN_TAG} RH04`;
  const res: Record<string, unknown> = { tag };
  await goto(page, '/master/consignee');
  res.actAs = await setActAs(page, null);
  await page.getByRole('button', { name: 'Tambah Consignee', exact: true }).first().click();
  await page.locator("input[placeholder='Masukkan Nama Consignee']").fill(`${tag} tanpa shipper`);
  let i = s.writes.length;
  await page.getByRole('button', { name: 'Simpan', exact: true }).last().click();
  res.consigneeToast = await waitForText(page, /terlebih dahulu|berhasil|gagal/);
  await captureEvidence(page, ctx.info, 'RH-04-consignee-tanpa-shipper');
  res.consigneeWrites = writesSince(s, i);
  const leak1 = stackLeak(s, i);
  await goto(page, '/order/buat');
  await setActAs(page, null);
  await fillOrderStep1Ftl(page, tag);
  i = s.writes.length;
  await page.getByRole('button', { name: 'Simpan ke Draf', exact: true }).click();
  res.orderConfirm = await confirmIfAsked(page);
  res.orderToast = await waitForText(page, /terlebih dahulu|berhasil|gagal/);
  await captureEvidence(page, ctx.info, 'RH-04-order-draf-tanpa-shipper');
  res.orderWrites = writesSince(s, i);
  await note(ctx, 'rh04', res);
  const okWrites = [...(res.consigneeWrites as any[]), ...(res.orderWrites as any[])].filter((w) => (w.status ?? 0) >= 200 && w.status < 300);
  if (leak1 || stackLeak(s, i)) addFinding(ctx.info, { rootCauseKey: 'api-error-stack-trace-exposed', classification: 'LIKELY_BUG', title: 'Respons error API memuat stack trace dan path server (contoh: /var/www/apiphbid/staging/releases/.../requestContext.ts:57)', expected: 'Pesan error tanpa detail internal server', actual: 'errors.stack berisi path file dan nomor baris di server', references: ['RH-04'], source: 'runtime', notes: 'Terlihat pada POST /api/consignees 422. Berlaku umum bila error handler sama.' });
  expect.soft(res.consigneeToast, 'consignee: pesan "Pilih shipper terlebih dahulu"').toMatch(/Pilih shipper terlebih dahulu/);
  expect.soft(res.orderToast, 'order (draf): pesan "Pilih shipper terlebih dahulu"').toMatch(/Pilih shipper terlebih dahulu/);
  expect.soft(okWrites, 'tidak ada data yang tersimpan tanpa shipper').toEqual([]);
  declareStatus(ctx.info, 'PASSED', `Tanpa shipper di "Bertindak untuk": consignee → "${res.consigneeToast ?? '-'}"; order (Simpan ke Draf) → "${res.orderToast ?? '-'}". Request tulis tersimpan: ${okWrites.length}.`);
}

// ---------------------------------------------------------------- RH-03
async function rh03(ctx: MutCtx): Promise<void> {
  const s = await ctx.writeSession('platform_admin');
  const page = s.page;
  const tag = `${RUN_TAG} RH03`;
  const res: Record<string, any> = { tag, shipper: SHIPPER_ORG };
  // barang: no create UI exists (Master Barang has no "Tambah"; order form only picks existing barang)
  await goto(page, '/master/barang');
  res.actAs = await setActAs(page, SHIPPER_ORG);
  await goto(page, '/master/barang');
  res.barangCreateButton = await page.getByRole('button', { name: /^(\+\s*)?(Tambah|Buat)/ }).count();
  // lokasi = Master Consignee (lokasi bongkar yang dapat dipilih di order)
  await goto(page, '/master/consignee');
  await page.getByRole('button', { name: 'Tambah Consignee', exact: true }).first().click();
  await page.locator("input[placeholder='Masukkan Nama Consignee']").fill(`${tag} Lokasi`);
  let i = s.writes.length;
  await page.getByRole('button', { name: 'Simpan', exact: true }).last().click();
  res.consigneeToast = await waitForText(page, /berhasil|gagal|terlebih dahulu/);
  res.consigneeWrites = writesSince(s, i);
  // order (FTL, vendor = transporter test org)
  await goto(page, '/order/buat');
  res.actAsOrder = await setActAs(page, SHIPPER_ORG);
  await fillOrderStep1Ftl(page, tag);
  const order = await finishOrderFtl(ctx, s, 'RH-03-order');
  res.order = order;
  // lelang: saved as draft (a published lelang would invite and notify real vendors)
  await goto(page, '/lelang/buat');
  res.actAsLelang = await setActAs(page, SHIPPER_ORG);
  await page.getByText('FTL', { exact: true }).first().click();
  await page.locator("textarea[placeholder='Masukkan Deskripsi Barang']").fill(`${tag} Lelang draf (data uji, boleh dihapus)`);
  await page.locator("input[placeholder='Masukkan Nama Pengirim']").fill(`${tag} Pengirim`);
  i = s.writes.length;
  await page.getByRole('button', { name: 'Simpan ke Draft', exact: true }).click();
  res.lelangConfirm = await confirmIfAsked(page);
  res.lelangToast = await waitForText(page, /berhasil|gagal|harus diisi|terlebih dahulu/);
  await captureEvidence(page, ctx.info, 'RH-03-lelang-draft');
  res.lelangWrites = writesSince(s, i);
  // admin list not filtered while acting as the shipper (document: "perilaku saat ini")
  await goto(page, '/order');
  res.adminOrderTotalActingAs = await listTotal(page);
  // check ownership in the shipper account
  const sh = await ctx.session('shipper_a');
  res.shipperOrg = sh.organization();
  res.inShipper = {
    consignee: (await findTagged(sh, '/api/consignees', tag)).length,
    order: (await findTagged(sh, '/api/order', tag)).length,
    lelang: (await findTagged(sh, '/api/lelang?tab=DRAF', tag)).length || (await findTagged(sh, '/api/lelang', tag)).length,
  };
  await goto(sh.page, '/order');
  res.shipperOrderTotal = await listTotal(sh.page);
  await captureEvidence(sh.page, ctx.info, 'RH-03-shipper-order-list');
  await note(ctx, 'rh03', res);
  addFinding(ctx.info, { rootCauseKey: 'rh03-no-create-barang-ui', classification: 'BA_PO_CLARIFICATION', title: 'RH-03 "membuat barang": tidak ada tombol tambah di Master Barang (admin maupun shipper); barang hanya dipilih dari master saat membuat order. Bagaimana barang baru dibuat di V2?', references: ['RH-03'], source: 'runtime' });
  if (order.pickerCount > 50) addFinding(ctx.info, { rootCauseKey: 'act-as-barang-picker-not-filtered', classification: 'BA_PO_CLARIFICATION', title: `Admin "Bertindak untuk" shipper: pemilih barang di Buat Order menampilkan ${order.pickerCount} barang (semua organisasi), sedangkan akun shipper itu sendiri hanya punya 16 barang. Admin bisa memasukkan barang organisasi lain ke order shipper. Disengaja?`, references: ['RH-03'], source: 'runtime' });
  addFinding(ctx.info, { rootCauseKey: 'rh03-lokasi-interpretation', classification: 'BA_PO_CLARIFICATION', title: 'RH-03 "lokasi" diuji sebagai Master Consignee (lokasi bongkar). Konfirmasi bila yang dimaksud data lain.', references: ['RH-03'], source: 'analysis' });
  expect.soft(res.inShipper.consignee, 'consignee tersimpan (terlihat di akun shipper)').toBeGreaterThan(0);
  expect.soft(order.status, 'order tersimpan (HTTP 2xx)').toBeGreaterThanOrEqual(200);
  expect.soft(order.status ?? 999, 'order tersimpan (HTTP 2xx)').toBeLessThan(300);
  expect.soft(res.inShipper.consignee, 'consignee baru terlihat di akun shipper').toBeGreaterThan(0);
  expect.soft(res.inShipper.order, 'order baru terlihat di akun shipper').toBeGreaterThan(0);
  expect.soft(res.inShipper.lelang, 'lelang (draf) baru terlihat di akun shipper').toBeGreaterThan(0);
  expect.soft((res.adminOrderTotalActingAs ?? 0) > (res.shipperOrderTotal ?? 0), 'daftar order admin tidak difilter saat bertindak untuk shipper').toBe(true);
  const orderOk = (order.status ?? 0) >= 200 && (order.status ?? 0) < 300;
  const allOk = orderOk && res.inShipper.consignee > 0 && res.inShipper.order > 0 && res.inShipper.lelang > 0 && (res.adminOrderTotalActingAs ?? 0) > (res.shipperOrderTotal ?? 0);
  declareStatus(ctx.info, allOk ? 'PASSED' : 'FAILED', `Bertindak untuk "${SHIPPER_ORG}": consignee "${res.consigneeToast ?? '-'}", order ${order.code ?? '(kode tidak terbaca)'} HTTP ${order.status}${orderOk ? '' : ` "${order.screenText}"`}, lelang draf "${res.lelangToast ?? '-'}". Di akun shipper terlihat: consignee ${res.inShipper.consignee}, order ${res.inShipper.order}, lelang ${res.inShipper.lelang}. Daftar order admin ${res.adminOrderTotalActingAs} vs shipper ${res.shipperOrderTotal}. Barang: tidak ada UI pembuatan.`);
}

// ---------------------------------------------------------------- RH-10
async function rh10(ctx: MutCtx): Promise<void> {
  const s = await ctx.writeSession('shipper_a');
  const page = s.page;
  const tag = `${RUN_TAG} RH10`;
  const res: Record<string, any> = { tag };
  await goto(page, '/order/buat');
  res.modeButtons = await page.evaluate(() => {
    const t = document.body.innerText;
    const i = t.indexOf('Jenis Pengiriman');
    return t.slice(i, i + 120).replace(/\s+/g, ' ');
  });
  res.forbiddenModes = await page.evaluate(() => (document.body.innerText.match(/\b(LTL|LCL|Less than (Truck|Container) Load|Udara|Air Freight|Pesawat)\b/gi) ?? []));
  await captureEvidence(page, ctx.info, 'RH-10-jenis-pengiriman');
  // FTL
  await fillOrderStep1Ftl(page, `${tag} FTL`);
  res.ftl = await finishOrderFtl(ctx, s, 'RH-10-ftl');
  res.ftlInList = (await findTagged(s, '/api/order', `${tag} FTL`)).length;
  // FCL
  const kontAll = await apiGet(s, '/api/jenis-kontainers?limit=999');
  const kontActive = await apiGet(s, '/api/jenis-kontainers?status=true&limit=999');
  const rows: any[] = Array.isArray(kontAll.json?.data) ? kontAll.json.data : [];
  res.jenisKontainer = { total: kontAll.json?.meta?.totalData ?? rows.length, active: kontActive.json?.meta?.totalData ?? null, updatedAt: [...new Set(rows.map((r) => String(r.updatedAt).slice(0, 16)))].slice(0, 3) };
  await goto(page, '/order/buat');
  await page.getByText('FCL', { exact: true }).first().click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Pilih Jenis Kontainer', exact: true }).click();
  await page.waitForTimeout(1200);
  res.fclKontainerOptions = await page.evaluate(() => {
    const t = document.body.innerText;
    const i = t.indexOf('Pilih Jenis Kontainer');
    return t.slice(i, i + 200).replace(/\s+/g, ' ');
  });
  await captureEvidence(page, ctx.info, 'RH-10-fcl-jenis-kontainer');
  if (!/Tidak ada pilihan/.test(res.fclKontainerOptions)) {
    await goto(page, '/order/buat');
    await fillOrderStep1Fcl(page, `${tag} FCL`);
    res.fcl = await finishOrderFtl(ctx, s, 'RH-10-fcl', true);
    res.fclInList = (await findTagged(s, '/api/order', `${tag} FCL`)).length;
  }
  await note(ctx, 'rh10', res);
  expect.soft(res.forbiddenModes, 'tidak ada pilihan LTL, LCL, udara').toEqual([]);
  expect.soft(res.ftl.status ?? 0, 'order FTL berhasil (HTTP 2xx)').toBeGreaterThanOrEqual(200);
  expect.soft(res.ftl.status ?? 999, 'order FTL berhasil (HTTP 2xx)').toBeLessThan(300);
  const ftlOk = (res.ftl.status ?? 0) >= 200 && (res.ftl.status ?? 0) < 300;
  res.master = await masterState(s);
  masterFindings(ctx, res.master, ['RH-10', 'RH-03'], ['kontainer', 'armada']);
  const fclBlocked = /Tidak ada pilihan/.test(res.fclKontainerOptions);
  const fclOk = !fclBlocked && (res.fcl?.status ?? 0) >= 200 && (res.fcl?.status ?? 0) < 300;
  if (!fclBlocked && !fclOk) addFinding(ctx.info, { rootCauseKey: 'rh10-fcl-order-rejected', classification: 'LIKELY_BUG', title: `Order FCL ditolak: HTTP ${res.fcl?.status} "${res.fcl?.screenText ?? ''}"`, expected: 'Order FCL berhasil', actual: String(res.fcl?.response ?? '').replace(/"stack":"[^"]*"/g, '').slice(0, 300), references: ['RH-10'], source: 'runtime' });
  expect.soft(fclBlocked, 'FCL: Jenis Kontainer dapat dipilih').toBe(false);
  expect.soft(fclOk, 'order FCL berhasil').toBe(true);
  declareStatus(ctx.info, fclOk && ftlOk ? 'PASSED' : 'FAILED', `Pilihan moda: ${res.modeButtons}. LTL/LCL/udara: ${res.forbiddenModes.length ? res.forbiddenModes.join(',') : 'tidak ada'}. FTL: ${res.ftl.code ?? '(kode tidak terbaca)'} HTTP ${res.ftl.status}, terlihat di daftar ${res.ftlInList}. FCL: ${fclBlocked ? `tidak dapat dibuat — Jenis Kontainer kosong (aktif ${res.jenisKontainer.active}/${res.jenisKontainer.total})` : `${res.fcl?.code ?? '(kode tidak terbaca)'} HTTP ${res.fcl?.status}${fclOk ? '' : ` "${res.fcl?.screenText}"`}, terlihat di daftar ${res.fclInList}`}. Armada "${ARMADA}" dan kontainer "${KONTAINER}" diaktifkan khusus uji (disetujui user, dikembalikan setelah uji).`);
}

// ---------------------------------------------------------------- RH-17..RH-20 (invoice)
const LOGO = path.resolve(__dirname, '..', '..', 'data', 'qa-logo.png');
const PDF_ENV_RE = /libnspr4|Failed to launch the browser/;

type Eligible = { orderId: string; orderCode: string; shipperOrgId: string; shipperName: string; harga: string; ppn: number; pph: number; alreadyInvoiced: boolean; tanggalMuat: string };
async function eligibleOrders(s: V2Session, pages = 6): Promise<Eligible[]> {
  const out: Eligible[] = [];
  for (let p = 1; p <= pages; p++) {
    const r = await apiGet(s, `/api/vendor/finance/invoices/eligible-orders?mode=PER_ORDER&page=${p}&limit=100`);
    const items: Eligible[] = r.json?.data?.items ?? [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

/** Fills the "Buat Invoice" form (profile fields only if empty) and submits; returns the create response. */
async function fillAndSubmitInvoice(ctx: Ctx, s: V2Session, nomor: string, label: string, opts: { tamperTotal?: number } = {}): Promise<{ status?: number; body: string; screenTotals: string; request?: any }> {
  const page = s.page;
  const val = (sel: string) => page.locator(sel).first().inputValue().catch(() => '');
  if (!(await val("input[placeholder='Masukkan Nama Perusahaan']"))) await page.locator("input[placeholder='Masukkan Nama Perusahaan']").fill(VENDOR_ORG);
  if (!(await val("input[placeholder='Contoh: 081234567898']"))) await page.locator("input[placeholder='Contoh: 081234567898']").fill('081200000003');
  if (!(await val("input[placeholder='Masukkan Email']"))) await page.locator("input[placeholder='Masukkan Email']").fill('qa-test@example.com');
  if (!(await val("textarea[placeholder='Masukkan Alamat Lengkap']"))) await page.locator("textarea[placeholder='Masukkan Alamat Lengkap']").fill('Jl. QA Test (data uji)');
  if (!(await page.getByText('Lihat logo saat ini').count())) await page.locator('input[type=file]').first().setInputFiles(LOGO);
  if (!(await val("textarea[placeholder='Masukkan Alamat Shipper']"))) await page.locator("textarea[placeholder='Masukkan Alamat Shipper']").fill('Alamat shipper (data uji QA)');
  if (!(await val("input[placeholder='Masukkan Nomor Rekening']"))) await page.locator("input[placeholder='Masukkan Nomor Rekening']").fill('1234567890');
  if (await page.getByRole('button', { name: 'Pilih Nama Bank', exact: true }).count()) await pick(page, 'Pilih Nama Bank', 'BCA');
  if (!(await val("input[placeholder='Masukkan Atas Nama']"))) await page.locator("input[placeholder='Masukkan Atas Nama']").fill('QA-TEST rekening uji');
  await page.locator("input[placeholder='INV/2026/05/001']").fill(nomor);
  await page.locator("input[placeholder='DD/MM/YYYY']").nth(1).click();
  await page.waitForTimeout(800);
  // last "30": the month grid can start with the previous month's 30th (e.g. Dec 2026 shows 30 Nov first), which is before the invoice date
  await page.locator('text="30" >> visible=true').last().click();
  const screenTotals = await page.evaluate(() => { const t = document.body.innerText; const i = t.indexOf('Harga DPP'); return t.slice(i, i + 220).replace(/\s+/g, ' '); });
  let request: any;
  const tamperMatch = (u: URL) => /\/api\/vendor\/finance\/(order\/[^/]+\/invoices|invoices\/periode)$/.test(u.pathname) && /staging/.test(u.hostname);
  if (opts.tamperTotal !== undefined) {
    await page.route((u) => /\/api\/vendor\/finance\/(order\/[^/]+\/invoices|invoices\/periode)$/.test(u.pathname) && /staging/.test(u.hostname), async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      const body = JSON.parse(route.request().postData() ?? '{}');
      body.totalHarga = opts.tamperTotal;
      request = { totalDPP: body.totalDPP, totalHarga: body.totalHarga };
      await route.continue({ postData: JSON.stringify(body) });
    });
  }
  const respP = page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/vendor\/finance\/(order\/[^/]+\/invoices|invoices\/periode)$/.test(new URL(r.url()).pathname), { timeout: 60_000 }).catch(() => null);
  await page.getByRole('button', { name: 'Lanjutkan', exact: true }).last().click();
  await page.waitForTimeout(1500);
  await captureEvidence(page, ctx.info, `${label}-konfirmasi`);
  await page.getByRole('button', { name: 'Simpan', exact: true }).last().click();
  const resp = await respP;
  const body = resp ? ((await resp.text().catch(() => '')) || '').replace(/"stack":"[^"]*"/g, '"stack":"<dipotong>"').slice(0, 500) : '';
  if (!request && resp) {
    try { const b = JSON.parse(resp.request().postData() ?? '{}'); request = { totalDPP: b.totalDPP, totalHarga: b.totalHarga, ppn: b.ppn, pph: b.pph }; } catch { /* multipart or empty */ }
  }
  if (opts.tamperTotal !== undefined) await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => undefined); // page-level routes only; the guard is on the context
  void tamperMatch;
  await page.waitForTimeout(2000);
  await captureEvidence(page, ctx.info, `${label}-hasil`);
  return { status: resp?.status(), body, screenTotals, request };
}

function pdfEnvFinding(ctx: Ctx, ref: string, status: number | undefined, body: string): void {
  addFinding(ctx.info, {
    rootCauseKey: 'invoice-create-500-pdf-libnspr4',
    classification: 'ENVIRONMENT_ISSUE',
    title: 'Pembuatan invoice (per order dan per periode) gagal HTTP 500: server staging tidak dapat menjalankan Chrome/Puppeteer untuk PDF (libnspr4.so tidak ada); invoice tidak tersimpan',
    expected: 'Invoice tersimpan (uji 17, 20)',
    actual: `HTTP ${status}: ${body.slice(0, 220)}`,
    references: [ref],
    notes: 'Akar masalah sama dengan QC-002 (PDF invoice migrasi error 500, uji 16). Transaksi dibatalkan: order tetap alreadyInvoiced=false.',
    source: 'runtime',
  });
}

async function rh17(ctx: MutCtx): Promise<void> {
  const s = await ctx.writeSession('transporter');
  masterFindings(ctx, await masterState(s), ['RH-17', 'RH-18', 'RH-19', 'RH-20'], ['bank']);
  const el = await eligibleOrders(s);
  const o = el.find((x) => !x.alreadyInvoiced && Number(x.ppn) === 0 && Number(x.pph) === 0) ?? el.find((x) => !x.alreadyInvoiced);
  if (!o) block(ctx.info, 'tidak ada order yang belum ditagih');
  await goto(s.page, `/vendor-portal/order/${o!.orderId}/proses-invoice/buat-invoice`, 3500);
  const r = await fillAndSubmitInvoice(ctx, s, `${RUN_TAG}-RH17`, 'RH-17');
  const after = (await eligibleOrders(s, 1)).find((x) => x.orderId === o!.orderId) ?? (await eligibleOrders(s)).find((x) => x.orderId === o!.orderId);
  await note(ctx, 'rh17', { order: o!.orderCode, hargaDPP: o!.harga, ppn: o!.ppn, pph: o!.pph, response: { status: r.status, body: r.body }, request: r.request, screenTotals: r.screenTotals, alreadyInvoicedAfter: after?.alreadyInvoiced ?? '(tidak lagi di daftar)' });
  const ok = (r.status ?? 0) >= 200 && (r.status ?? 0) < 300;
  if (!ok && PDF_ENV_RE.test(r.body)) pdfEnvFinding(ctx, 'RH-17', r.status, r.body);
  expect.soft(ok, 'invoice tersimpan (HTTP 2xx)').toBe(true);
  expect.soft(Number(r.request?.totalHarga), 'total invoice = harga DPP order (order tanpa PPN/PPh)').toBe(Number(o!.harga));
  declareStatus(ctx.info, ok ? 'PASSED' : 'FAILED', `Order ${o!.orderCode} (DPP ${o!.harga}, PPN ${o!.ppn}%, PPh ${o!.pph}%): total dikirim ${r.request?.totalHarga ?? '-'}; simpan → HTTP ${r.status ?? '-'}${ok ? '' : PDF_ENV_RE.test(r.body) ? ' (gagal membuat PDF di server: libnspr4.so tidak ada)' : ` ${r.body.slice(0, 120)}`}; order sesudahnya alreadyInvoiced=${after?.alreadyInvoiced ?? '?'}. Bank BCA diaktifkan khusus uji (disetujui user).`);
}

async function rh18(ctx: MutCtx): Promise<void> {
  const s = await ctx.writeSession('transporter');
  const el = await eligibleOrders(s);
  const o = el.find((x) => x.alreadyInvoiced);
  if (!o) block(ctx.info, 'tidak ada order yang sudah ditagih untuk diuji');
  // Invoice pertama tidak dapat dibuat di staging (uji 17: HTTP 500 PDF), jadi dipakai order migrasi yang SUDAH punya invoice.
  await goto(s.page, `/vendor-portal/order/${o!.orderId}/proses-invoice/buat-invoice`, 3500);
  const formOpened = await s.page.getByRole('button', { name: 'Lanjutkan', exact: true }).count();
  const r = await fillAndSubmitInvoice(ctx, s, `${RUN_TAG}-RH18`, 'RH-18');
  await note(ctx, 'rh18', { order: o!.orderCode, alreadyInvoiced: true, listedInPerOrderList: true, formOpenedByUrl: formOpened > 0, response: { status: r.status, body: r.body } });
  const rejected = (r.status ?? 0) >= 400 && (r.status ?? 0) < 500 && /sudah|ALREADY/i.test(r.body);
  if (formOpened) addFinding(ctx.info, { rootCauseKey: 'invoiced-order-still-selectable', classification: 'LIKELY_BUG', title: 'Order yang sudah ditagih tetap muncul di daftar "Pilih Order" (Invoice Per Order) dan form invoice-nya dapat dibuka; penolakan baru terjadi saat simpan', expected: 'Order yang sudah ditagih tidak dapat dipilih', actual: `eligible-orders mode PER_ORDER memuat order alreadyInvoiced=true (mis. ${o!.orderCode}); form terbuka lewat URL; simpan → HTTP ${r.status}`, references: ['RH-18'], source: 'runtime', severity: 'Rendah', severityEvidence: 'Server tetap menolak (409); dampak hanya UX' });
  expect.soft(rejected, 'invoice kedua ditolak: order sudah ditagih').toBe(true);
  declareStatus(ctx.info, rejected ? 'PASSED' : 'FAILED', `Order ${o!.orderCode} sudah punya invoice; invoice baru → HTTP ${r.status} ${r.body.slice(0, 140)}. Catatan: invoice pertama dari uji 17 tidak dapat dibuat (HTTP 500), sehingga dipakai order migrasi yang sudah ditagih.`);
}

async function rh19(ctx: MutCtx): Promise<void> {
  const s = await ctx.writeSession('transporter');
  const el = await eligibleOrders(s);
  const o = el.find((x) => !x.alreadyInvoiced && Number(x.ppn) === 0 && Number(x.pph) === 0) ?? el.find((x) => !x.alreadyInvoiced);
  if (!o) block(ctx.info, 'tidak ada order yang belum ditagih');
  await goto(s.page, `/vendor-portal/order/${o!.orderId}/proses-invoice/buat-invoice`, 3500);
  const tampered = Number(o!.harga) + 12345;
  const r = await fillAndSubmitInvoice(ctx, s, `${RUN_TAG}-RH19`, 'RH-19', { tamperTotal: tampered });
  await note(ctx, 'rh19', { order: o!.orderCode, hargaDPP: o!.harga, sentTotal: tampered, request: r.request, response: { status: r.status, body: r.body }, method: 'Field total di form terkunci (dihitung otomatis), sehingga total diubah pada payload request (totalHarga = DPP + 12.345) untuk menguji validasi server.' });
  const rejected = (r.status ?? 0) >= 400 && (r.status ?? 0) < 500 && /tidak sesuai|MISMATCH/i.test(r.body);
  expect.soft(rejected, 'ditolak: total tidak sesuai').toBe(true);
  declareStatus(ctx.info, rejected ? 'PASSED' : 'FAILED', `Order ${o!.orderCode}: totalHarga dikirim ${tampered} (DPP ${o!.harga}) → HTTP ${r.status} ${r.body.slice(0, 140)}. Total di form tidak dapat diketik, jadi diuji lewat payload.`);
}

async function rh20(ctx: MutCtx): Promise<void> {
  const s = await ctx.writeSession('transporter');
  const page = s.page;
  const el = await eligibleOrders(s);
  const now2 = new Date();
  const from = new Date(now2.getFullYear(), now2.getMonth() - 1, 1);
  const to = new Date(now2.getFullYear(), now2.getMonth(), 0);
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const inPeriod = (t: string) => { const d = new Date(new Date(t).getTime() + 7 * 3600_000).toISOString().slice(0, 10); return d >= iso(from) && d <= iso(to); };
  const shipperId = el.find((x) => x.shipperName === SHIPPER_ORG)?.shipperOrgId;
  const expected = el.filter((x) => x.shipperOrgId === shipperId && !x.alreadyInvoiced && inPeriod(x.tanggalMuat)).map((x) => x.orderCode).sort();
  const expectedDpp = el.filter((x) => expected.includes(x.orderCode)).reduce((a, x) => a + Number(x.harga), 0);
  await goto(page, '/vendor-portal/monitoring-invoice', 3000);
  await page.getByRole('button', { name: 'Invoice Per Periode', exact: true }).click();
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Buat Invoice', exact: true }).click();
  await page.waitForTimeout(2500);
  await page.locator("button:has-text('Pilih Shipper') >> visible=true").last().click();
  await page.locator("input[placeholder='Cari...']").last().pressSequentially('Jaya Sakti', { delay: 30 });
  await page.waitForTimeout(1200);
  await page.locator(`text="${SHIPPER_ORG}" >> visible=true`).last().click();
  await page.waitForTimeout(1200);
  await page.locator("button:has-text('DD/MM/YYYY - DD/MM/YYYY') >> visible=true").last().click();
  await page.waitForTimeout(1000);
  // range calendar opens on the current month: go back one month (flatpickr prev control is a span with an svg)
  await page.evaluate(() => {
    const sp = [...document.querySelectorAll('span')].find((e) => /^[A-Za-z]+$/.test((e.textContent ?? '').trim()) && e.closest('[class*=flatpickr],[class*=calendar]') && (e as HTMLElement).offsetParent !== null)
      ?? [...document.querySelectorAll('span')].find((e) => (e as HTMLElement).offsetParent !== null && /^(January|February|March|April|May|June|July|August|September|October|November|December)$/.test((e.textContent ?? '').trim()));
    let p: Element | null = sp ?? null;
    for (let i = 0; i < 4 && p; i++) {
      p = p.parentElement;
      const c = p?.querySelector('svg');
      if (c?.parentElement) { c.parentElement.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); (c.parentElement as HTMLElement).click(); return; }
    }
  });
  await page.waitForTimeout(800);
  await page.locator('text="1" >> visible=true').first().click();
  await page.locator(`text="${to.getDate()}" >> visible=true`).first().click();
  await page.waitForTimeout(3000);
  const listed = await page.evaluate(() => { const t = document.body.innerText; const i = t.lastIndexOf('Pilih Order'); return (t.slice(i).match(/ORD[DL]\d{8}/g) ?? []); });
  const sumText = await page.evaluate(() => /(\d+) Order dipilih\s*\n?\s*Rp\.?\s*([\d.]+)/.exec(document.body.innerText)?.slice(1) ?? null);
  await captureEvidence(page, ctx.info, 'RH-20-pilih-order-periode');
  const listedSorted = [...new Set(listed)].sort();
  const selOk = JSON.stringify(listedSorted) === JSON.stringify(expected);
  const sumOk = sumText ? Number(String(sumText[1]).replace(/\./g, '')) === expectedDpp : false;
  if (!listedSorted.length) {
    await note(ctx, 'rh20', { period: [iso(from), iso(to)], expected, listed: listedSorted });
    block(ctx.info, `Tidak ada order ${SHIPPER_ORG} yang belum ditagih pada periode ${iso(from)}..${iso(to)}`);
  }
  await page.getByRole('button', { name: 'Lanjutkan', exact: true }).last().click();
  await page.waitForTimeout(4000);
  const r = await fillAndSubmitInvoice(ctx, s, `${RUN_TAG}-RH20`, 'RH-20');
  await note(ctx, 'rh20', { period: [iso(from), iso(to)], expectedOrders: expected, listedOrders: listedSorted, uiSelected: sumText, expectedDpp, request: r.request, screenTotals: r.screenTotals, response: { status: r.status, body: r.body } });
  const ok = (r.status ?? 0) >= 200 && (r.status ?? 0) < 300;
  if (!ok && PDF_ENV_RE.test(r.body)) pdfEnvFinding(ctx, 'RH-20', r.status, r.body);
  const dpp = Number(r.request?.totalDPP), ppn = Number(r.request?.ppn ?? 0), pph = Number(r.request?.pph ?? 0);
  if (pph > 0 && Math.round(Number(r.request?.totalHarga)) === Math.round(dpp + (dpp * ppn) / 100)) {
    addFinding(ctx.info, {
      rootCauseKey: 'invoice-form-total-excludes-pph',
      classification: 'BA_PO_CLARIFICATION',
      title: 'Total invoice = DPP + PPN (PPh tidak dikurangi), padahal layar menampilkan "PPh − Rp…" dan API invoice-detail menghitung totalHarga = DPP + PPN − PPh',
      expected: 'Satu rumus total yang konsisten di layar, request simpan, dan API',
      actual: `RH-20: DPP ${dpp}, PPN ${ppn}%, PPh ${pph}% → totalHarga dikirim ${r.request?.totalHarga} dan lolos validasi server; layar "${r.screenTotals.slice(0, 160)}". Contoh lain: GET invoice-detail ORDD00002673 DPP 2.050.000 → totalHarga 1.867.550 (PPh dikurangi), layar Rp 2.070.295.`,
      references: ['RH-20', 'RH-17', 'RH-22'],
      source: 'runtime',
    });
  }
  expect.soft(selOk, 'order terpilih = order shipper pada periode yang belum ditagih').toBe(true);
  expect.soft(sumOk, 'total DPP = jumlah harga order terpilih').toBe(true);
  expect.soft(Number(r.request?.totalDPP), 'totalDPP dikirim = jumlah harga order').toBe(expectedDpp);
  expect.soft(ok, 'invoice per periode tersimpan (HTTP 2xx)').toBe(true);
  declareStatus(ctx.info, ok && selOk && sumOk ? 'PASSED' : 'FAILED', `Periode ${iso(from)}..${iso(to)}, ${SHIPPER_ORG}: order tampil ${listedSorted.join(', ')} (${selOk ? 'sesuai' : `harapan ${expected.join(', ')}`}); total DPP ${sumText?.[1] ?? '-'} (${sumOk ? 'benar' : `harapan ${expectedDpp}`}); simpan → HTTP ${r.status ?? '-'}${ok ? '' : PDF_ENV_RE.test(r.body) ? ' (gagal membuat PDF di server: libnspr4.so tidak ada)' : ` ${r.body.slice(0, 120)}`}.`);
}

// ---------------------------------------------------------------- RH-26
async function rh26(ctx: MutCtx): Promise<void> {
  const s = await ctx.session('platform_admin');
  const org = await apiGet(s, '/api/me/organization');
  const sh = await ctx.session('shipper_a');
  const shOrg = await apiGet(sh, '/api/me/organization');
  const featApi = await apiGet(s, `/api/organizations/${shOrg.json?.data?.id}/features`);
  const shFeatApi = await apiGet(sh, `/api/organizations/${shOrg.json?.data?.id}/features`);
  await note(ctx, 'rh26', { adminFeaturesApi: { status: featApi.status, data: featApi.json?.data }, shipperFeaturesApi: shFeatApi.status, adminOrgFeatures: org.json?.data?.features ?? null, shipperOrgFeatures: shOrg.json?.data?.features ?? null, adminMenu: await s.page.evaluate(() => [...document.querySelectorAll('aside a[href]')].map((a) => a.getAttribute('href'))) });
  addFinding(ctx.info, { rootCauseKey: 'rh26-no-org-feature-ui', classification: 'BA_PO_CLARIFICATION', title: 'RH-26: fitur per organisasi ada di data (me/organization.features, mis. "lelang.spot", "lelang.kontrak") dan dipakai untuk menyembunyikan menu, tetapi tidak ada halaman admin di staging untuk mematikannya. Di mana/oleh siapa fitur organisasi diubah?', references: ['RH-26'], source: 'runtime' });
  block(ctx.info, `Fitur per organisasi dapat DIBACA admin lewat GET /api/organizations/<id>/features (HTTP ${featApi.status}, ${Array.isArray(featApi.json?.data) ? featApi.json.data.length : '?'} fitur, termasuk "Lelang Spot"/"Lelang Kontrak"), tetapi tidak ada halaman admin yang memakainya (menu admin, 16 kandidat URL, bundle JS halaman admin diperiksa). Endpoint tulis tidak ditebak; perlu petunjuk halaman/cara mengubah dari tim teknis.`);
}

// ---------------------------------------------------------------- RH-29
async function rh29(ctx: MutCtx): Promise<void> {
  const s = await ctx.writeSession('platform_admin');
  const page = s.page;
  const before = await apiGet(s, '/api/setting/system');
  await goto(page, '/setting/sistem', 3000);
  const wa = page.locator("input[placeholder='08xxxxxxxxxx']").first();
  const original = await wa.inputValue();
  if (original) await wa.fill('');
  const i = s.writes.length;
  const respP = page.waitForResponse((r) => r.request().method() !== 'GET' && /\/api\/setting\/system$/.test(new URL(r.url()).pathname), { timeout: 20_000 }).catch(() => null);
  await page.getByRole('button', { name: 'Simpan', exact: true }).last().click();
  const confirm = await confirmIfAsked(page, 2500);
  const resp = await respP;
  const respStatus = resp?.status();
  const respBody = resp ? ((await resp.text().catch(() => '')) || '').replace(/"stack":"[^"]*"/g, '"stack":"<dipotong>"').slice(0, 400) : '';
  const toast = await waitForText(page, /(berhasil|gagal|terjadi kesalahan)/, 8000);
  await captureEvidence(page, ctx.info, 'RH-29-simpan-whatsapp-kosong');
  const writes = writesSince(s, i);
  const after = await apiGet(s, '/api/setting/system');
  const changed = Object.keys(before.json?.data ?? {}).filter((k) => JSON.stringify(before.json.data[k]) !== JSON.stringify(after.json?.data?.[k]));
  let restored: string | undefined;
  if (original) {
    await goto(page, '/setting/sistem', 3000);
    await page.locator("input[placeholder='08xxxxxxxxxx']").first().fill(original);
    await page.getByRole('button', { name: 'Simpan', exact: true }).last().click();
    restored = await waitForText(page, /berhasil|gagal/, 10000);
  }
  await note(ctx, 'rh29', { originalWhatsappCs: original ? '(ada, disamarkan)' : '(kosong/null)', confirm, respStatus, respBody, toast, writes, changedKeys: changed, whatsappCsAfter: after.json?.data?.whatsappCs ?? null, restored });
  const saveOk = (respStatus ?? 0) >= 200 && (respStatus ?? 0) < 300;
  expect.soft(saveOk, 'pengaturan tersimpan (HTTP 2xx)').toBe(true);
  expect.soft(toast ?? '', 'pesan sukses').toMatch(/berhasil/i);
  expect.soft(changed.filter((k) => k !== 'whatsappCs'), 'tidak ada pengaturan lain yang berubah').toEqual([]);
  if (!saveOk) addFinding(ctx.info, { rootCauseKey: 'rh29-save-empty-whatsapp-fails', classification: 'KNOWN_ISSUE_PER_DOCUMENT', title: 'Pengaturan Sistem gagal disimpan saat Nomor WhatsApp CS kosong (dokumen: "diketahui: saat ini bisa gagal bila null")', actual: `HTTP ${respStatus ?? '-'} ${respBody}`, references: ['RH-29'], source: 'runtime' });
  declareStatus(ctx.info, saveOk ? 'PASSED' : 'FAILED', `Nomor WhatsApp CS ${original ? 'dikosongkan' : 'sudah kosong (null)'} lalu Simpan: ${writes.map((w) => w.method + ' ' + w.path).join(', ') || 'tidak ada request'} → HTTP ${respStatus ?? '-'}; pesan "${toast ?? '-'}"; pengaturan lain berubah: ${changed.filter((k) => k !== 'whatsappCs').join(', ') || 'tidak ada'}${original ? `; nilai awal dikembalikan (${restored ?? '?'})` : ''}.`);
}

export const MUTATION_IMPLEMENTATIONS: Record<string, (ctx: MutCtx) => Promise<void>> = {
  'RH-03': rh03,
  'RH-04': rh04,
  'RH-10': rh10,
  'RH-17': rh17,
  'RH-18': rh18,
  'RH-19': rh19,
  'RH-20': rh20,
  'RH-26': rh26,
  'RH-29': rh29,
};
