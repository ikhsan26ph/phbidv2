import { test, expect } from '@playwright/test';
import { compareFields, parseLegacy, parseV2, splitKey } from '../../src/reconciliation/detail-compare';

const legacy = [
  'DETAIL PEMESAN', 'Budi', 'budi@example.test', 'PT. Contoh Shipper', 'Kota Surabaya', 'Jl. Satu',
  'DETAIL ORDER', 'Nomor Order', ':', '20250912-06513', 'Tanggal Buat Order', ':', '12/09/2025 10:49',
  'Permintaan Muat', ':', '26/09/2025 10:49', 'Deskripsi Umum Barang', ':', 'Sembako', 'Order Baru : Shipper berhasil konfirmasi',
  'PEMUATAN BARANG', 'PIC Pemuatan', ':', 'IK Aru', 'Kota / Kab.', ':', 'Kab. Kepulauan Aru', 'Alamat Pemuatan Barang', ':', 'Cafe Dobo',
  'PENERIMA BARANG', 'Drop Off 1', 'Nama / Perusahaan', ':', 'PT. Perkasa', 'PIC Penerimaan', ':', 'Ik Bitung', 'Kota / Kab.', ':', 'Kota Bitung',
  'Drop Off 2', 'Nama / Perusahaan', ':', 'PT. Tridatu', 'PIC Penerimaan', ':', 'ik Banggai',
  'DATA MUATAN', 'KONTAINER 1', 'Jenis Muatan\tKemasan\tJumlah\tBerat (Kg)', 'Beras\tKARUNG\t10\t500', 'Deskripsi Penanganan\thati-hati', 'Total Berat : 500 Kg',
  'Kapal Connecting 2x', 'PELAYARAN', 'KM. Palmars', 'Voyage', ':', 'KMP001',
  'RUTE', 'Detail Rute', 'Lelang', ':', 'LELANG#1', 'DOB', 'Dobo', '02/10/2025', 'BIT', 'Bitung', '31/10/2025',
  'HARGA PENGIRIMAN', 'Info Harga', 'PT. Vendor Satu', 'Jenis', ':', '20 DRY', 'Harga Satuan', ':', 'Rp. 5.800.000', 'Jumlah Dipesan', ':', '3', 'Total Harga Pengiriman', ':', 'Rp. 17.400.000',
  '© BETA',
].join('\n');
const v2 = [
  'No. Lelang: FCL-MDR-02', 'Jenis Pengiriman dan Rute', 'ID Order', ':', 'ORDL00001119', 'No. Order Lama', ':', '20250912-06513',
  'Tanggal Dibuat', ':', '12/09/2025 10:49', 'No. Lelang Lama', ':', 'LELANG#1', 'Jenis Kontainer', ':', '20 DRY', 'Jumlah Kontainer', ':', '3',
  'Pelabuhan Asal', ':', 'Dobo', 'Pelabuhan Tujuan', ':', 'Bitung',
  'Data Pengirim', 'Pengirim', ':', 'IK Aru', 'PIC Pengirim', ':', '-', 'Kota/Kab. Asal', ':', 'Kab. Kepulauan Aru', 'Alamat Asal', ':', 'Cafe Dobo',
  'Data Penerima', 'Bongkar 1', 'Penerima', ':', 'PT. Perkasa', 'PIC Penerima', ':', 'Ik Bitung', 'Kota/Kab. Tujuan', ':', 'Kota Bitung',
  'Bongkar 2', 'Penerima', ':', 'PT. Tridatu', 'PIC Penerima', ':', 'ik Banggai',
  'Data Barang', 'Kontainer 1', 'Kontainer 2', 'Kontainer 3',
  'Vendor dan Harga', 'Vendor', ':', 'PT. Vendor Satu', 'Tanggal Permintaan Muat', ':', '26/09/2025 10:49', 'Harga', ':', 'Rp. 17.400.000', 'Harga DPP', 'Rp. 17.400.000',
  'Jadwal Kapal', 'Jenis Jadwal Kapal', 'Connecting', 'Nama Kapal', 'KM. Palmars', 'Voyage', 'KMP001',
].join('\n');

test('splitKey keeps "/" inside labels', () => {
  expect(splitKey('PENERIMA BARANG/Drop Off 1/Nama / Perusahaan')).toEqual(['PENERIMA BARANG', 'Drop Off 1', 'Nama / Perusahaan']);
});

test('legacy and V2 detail parsing + comparison', () => {
  const lf = parseLegacy(legacy);
  expect(lf['DETAIL ORDER/-/Status']).toEqual(['Order Baru']);
  expect(lf['DATA MUATAN/Kontainer 1/#row']).toEqual(['Beras\tKARUNG\t10\t500']);
  expect(lf['PELAYARAN/-/Jenis Jadwal']).toEqual(['Kapal Connecting 2x']);
  const c = Object.fromEntries(compareFields(lf, parseV2(v2), 'laut').map((x) => [x.field, x.result]));
  expect(c['Nomor order']).toBe('SAMA');
  expect(c['Kota asal']).toBe('SAMA');
  expect(c['Penerima']).toBe('SAMA');
  expect(c['Jumlah titik bongkar']).toBe('SAMA');
  expect(c['Deskripsi umum barang (tampil di V2?)']).toBe('KOSONG_DI_V2');
  expect(c['Jenis muatan (rincian)']).toBe('KOSONG_DI_V2');
  expect(c['PIC pengirim / pemuatan']).toBe('KOSONG_DI_V2');
  expect(c['Harga satuan']).toBe('BEDA'); // V2 "Harga" = total
  expect(c['Total harga']).toBe('SAMA');
  expect(c['Jenis jadwal kapal']).toBe('SAMA');
  expect(c['Pelabuhan asal/tujuan']).toBe('SAMA');
});
