# Laporan Akhir Cek Migrasi Legacy Darat & Laut → PHBID V2 (staging)

Tanggal: 27 Nov 2026 · Lingkungan: V2 staging (`phbid-staging.prahu-hub.com`) vs legacy demo Darat/Laut · Cara kerja: read-only (GET + POST list legacy yang disetujui user), sampel per variasi 2 Darat + 2 Laut.
Fokus yang disepakati user & tim dev: **data dari Laut dan Darat bisa masuk dan bisa terbuka**, tidak corrupt (rusak teknis maupun beda nilai dengan legacy) dan tidak hilang.
Dokumen kerja lengkap (metode, bukti per step): `docs/matriks-variasi-migrasi.md` bagian 7–15. Data mentah (git-ignored): `data/extracts/`.

Keputusan user yang dipakai sebagai acuan:
- **Asset tidak ikut migrasi** (file `/assets/` legacy: dokumen aanwijzing, dokumen lelang tambahan, packing list, dokumen order, foto sopir/armada). Bukan bug; yang dicek hanya V2 tetap terbuka tanpa error.
- Foto muat/bongkar, surat jalan, POD **bukan** asset → seharusnya ikut.
- Lelang kontrak tidak ada di legacy (semua lelang = Spot Rate).
- Biaya tambahan tingkat order hasil migrasi **harus tetap muncul** di V2 (jawaban user 28 Nov) → S4-1 jadi temuan bug.
- Satu email yang dipakai sebagai shipper dan transporter diperkirakan **tidak terjadi di production** (jawaban user 28 Nov) → S8-2 prioritas rendah. Yang perlu diwaspadai: PT sama di Darat dan Laut dengan email berbeda (S8-1).

---

## 1. Ringkasan per menu

Arti status: **PASS** = masuk, terbuka, isi sesuai · **PARTIAL** = masuk & terbuka, ada isi yang hilang/beda · **FAIL** = ada data yang tidak masuk atau tidak bisa dibuka · **BLOCKED** = tidak bisa dicek karena lingkungan/akses.

| Menu | Sampel | Masuk | Terbuka | Isi vs legacy | Status |
|---|---|---|---|---|---|
| Order (Darat/Laut, multidrop/multipickup/multipoint, custom, semua status) | 41 | 40/41 | list 40/40, detail 40/40 | field utama sama; Deskripsi/Kemasan/Pengirim (temuan lama QC-050); biaya tambahan tidak di total (S4-1); Data Barang kosong pada Dibatalkan (S4-2) | **PARTIAL** |
| Lelang Spot Rate + penawaran/negosiasi | 29 | 25/27 (2 custom, temuan lama) | list 25/25, detail 29/29 | shipper tidak tampil, jumlah armada "-", biaya termasuk hilang, tanggal penawaran = waktu migrasi (S5-1…S5-5) | **PARTIAL** |
| Penugasan & Tracking | 28 (+3) | 28/28 | list 28/28, detail 28/28 | waktu tiap tahapan Darat sama persis, nopol & sopir sama; tanggal tahap & kontainer Laut sama; **foto tracking 0** (S1-5); riwayat kendala tidak ada (S6-1) | **PARTIAL** |
| Invoice | 25 | 25/25 (termasuk nomor kembar & invoice biaya tambahan) | list 25/25; **PDF 0/25 (HTTP 500 server)** | total sama 9/9 yang bisa diverifikasi; nomor, order, shipper 25/25 | **PARTIAL / PDF BLOCKED** |
| Transporter | 17 + 9 | 231/240 email | 17/17 detail | status sesuai aturan; 7 akun hilang karena gabung per nama (S8-1); alias/WA kosong (S8-8) | **FAIL** (akun hilang) |
| Shipper | 16 + 9 | 254/263 email | organisasi aktif semua bisa dipilih di "Bertindak untuk" | status sesuai; 8 shipper tanpa user login (S8-2, data demo menurut user); 1 hilang | **PARTIAL** (S8-2 prioritas rendah) |
| Sub user | 8 + banding penuh | admin 30/31; org uji 3/3 & 5/5 | dibuka | 5 sampel org lain tidak bisa diakses | **PARTIAL / sebagian BLOCKED** |
| Sopir (transporter uji) | 6 + 23 banding | 23/27 | 6/6 | nama, WA, status sama; SIM hilang 5; 29 sopir terhapus-di-legacy masuk Aktif (S8-7); kode akses kosong (QC-051) | **PARTIAL** |
| Armada (transporter uji) | 4 + 30 banding | 30/30 | 4/4 | jenis & status sama | **PASS** |
| Master Sopir / Master Unit (admin) | – | – | **"Tidak ada data"** | admin tidak melihat sopir/armada transporter mana pun (S8-3) | **FAIL** |
| Barang | 4 + jumlah per shipper | 1.463/1.463 | list 4/4 | jumlah per shipper sama | **PASS** |
| Consignee | 2 + 29 banding | 29/29 | list 2/2 | nama, PIC, telp, status sama | **PASS** |
| Pelabuhan | banding penuh | 64/64 | list | nama, UN code, kota sama | **PASS** |
| Kemasan | banding penuh | 24/25 | list | KARUNG hilang (S8-5) | **PARTIAL** |
| Pelayaran | banding penuh | 16/24 | list | 8 hilang (S8-5); semua jadi Tidak Aktif (S8-4) | **FAIL** |
| Bank | banding penuh | 14/16 | hanya lewat URL (tidak ada menu) | Danamon, Sinarmas hilang; 13/14 Tidak Aktif (S8-4) | **FAIL** |
| Jenis kontainer | banding penuh | 14/14 | tab Master Unit | semua Tidak Aktif, dimensi 0 (QC-038) | **PARTIAL** |
| Jenis armada | banding penuh | 16/17 | tab Master Unit hanya 1 data uji (S8-6) | dimensi hilang (QC-044); Trintin hilang | **FAIL** |
| Dashboard, Monitoring, Tracking & Location, Progres Pengiriman, Cari Penawaran, Live Bidding spot/kontrak, Lelang Kontrak, Pengaturan | 32 halaman, 3 role | – | 32/32 tanpa error | total order Nov cocok; Okt beda 6 (S9-1) | **PASS** (1 pertanyaan) |

Kesimpulan singkat: **data transaksi (order, lelang, penugasan, invoice) dari Darat dan Laut sudah masuk dan bisa dibuka**, dengan beberapa field yang hilang. Yang paling berisiko untuk go-live: **akun transporter yang hilang karena digabung per nama (S8-1)**, **master yang hilang atau jadi Tidak Aktif (S8-4, S8-5, S8-6)**, **admin tidak bisa melihat sopir/armada (S8-3)**, **foto tracking tidak ada (S1-5)**, dan **PDF invoice tidak bisa dibuat di staging (QC-046)**.

---

## 2. Temuan baru (kandidat, belum dilaporkan ke dev)

### Data hilang / tidak masuk

| # | Temuan | Contoh / bukti |
|---|---|---|
| S8-1 | (cek 28 Nov: order, lelang, dan 39 penawaran akun yang hilang ikut pindah ke akun bernama sama; di 105 lelang dua peserta jadi satu = penyebab QC-006) Akun transporter dengan **nama perusahaan sama tetapi email beda digabung jadi satu** (aturan: gabung per email). 7 akun legacy tidak ada di V2; ditambah 2 akun Laut status menunggu tidak ada sama sekali | REGIS BIDDER: akun aktif `registrasibidder@yopmail.com` hilang, yang tersisa `testing_bidder@yopmail.com` (MENUNGGU). PT. Sajak Baru, PT. Gerhana Bahtera |
| S8-2 | (prioritas rendah, data demo menurut user 28 Nov) **8 shipper yang emailnya juga dipakai akun transporter**: organisasi ada di V2, tetapi tidak ada user login shipper (email jadi milik vendor). Terkait QC-048. PT Maersk Kencana tidak ada sama sekali | PT Demo Rieska (`rieska.prahu@gmail.com` = vendor PT. Bidder Nusantara), PT Duta, PT Indonesia Jaya |
| S8-5 | **Record master hilang** | Pelayaran 8 aktif: MERATUS, CTP Line, ICON Line, BJL, LIGITA JAYA, LKA, NCL, MMM · Bank Danamon, Sinarmas · Kemasan KARUNG · Jenis armada Trintin · Sub user admin Laras |
| S1-5 | **Foto tracking tidak ada di V2** (foto muat/bongkar bukan asset menurut user) | 28/28 penugasan V2 `fotos` = 0; legacy ORDD00002655 8 foto, ORDD00002238 7 foto, ORDL00001321 2 foto |
| S1-6 | **Surat jalan / dokumen Laut** (cek 28 Nov): tahap `SURAT_JALAN` dan `DOKUMEN` ikut masuk dengan tanggal yang sama, tetapi fotonya hilang (5 order), "SJ Ditahan Consignee" tampil sebagai "Nomor Resi", dan ada teks tambahan "Lokasi GPS: Di isi dari Apps…" (QC-059) | ORDL00001412, ORDL00001254, ORDL00000770 |
| S6-1 | **Riwayat "Kendala" Darat** (dengan foto) tidak ada di daftar tahapan V2 | ORDD00002238 (1), ORDD00002627 (4) |
| S4-1 | (user 28 Nov: harus tetap muncul) **Biaya tambahan tidak masuk total harga order** dan tidak tampil di halaman V2 mana pun bila legacy tidak membuat invoice biaya tambahan | ORDL00000224: legacy Rp 19.945.000 (termasuk biaya Rp 340.000), V2 Rp 19.605.000. Total 120 order legacy punya biaya tambahan (Laut 85, Darat 35); tidak ada satu pun yang masuk total V2 |

### Isi beda / rusak

| # | Temuan | Contoh / bukti |
|---|---|---|
| S8-4 | **Master aktif di legacy jadi Tidak Aktif di V2**: Pelayaran 16/16, Bank 13/14, Jenis kontainer 14/14 (QC-038 untuk kontainer) | SAMUDERA, TEMAS, BRI, BNI |
| S8-6 | **Jenis armada hasil migrasi tidak tampil di tab Master Unit > Jenis Armada** (hanya 1 data uji QA); dimensi hilang semua (QC-044) | 16 jenis armada hanya ada di API/pilihan transporter |
| S8-7 | **Sopir**: 29 sopir yang tidak ada lagi di list legacy (kemungkinan sudah dihapus) masuk V2 sebagai Aktif; nomor SIM hilang di 5 sopir | petugas_data 233–239 ("why"), SIM `SIMNOMOR001` |
| S8-8 | Transporter: alias kosong (5), No. WhatsApp kosong (4) | `przara04@gmail.com` alias ZARA → kosong |
| S5-1 | Shipper (pemilik lelang) tidak tampil di detail lelang | 23/23 sampel |
| S5-2 | Jumlah armada/kontainer lelang "-" (nilai hanya di Catatan Tambahan) | FTL-MDR-02/270525 |
| S5-3 | "Biaya termasuk" lelang hilang/berubah (checklist Laut Krani, THC, LOLO, Freight…) | FCL-NRM-02/271026 |
| S5-4 | Tanggal penawaran = waktu migrasi (20/11/2026 10:05) | semua penawaran |
| S5-5 | Header "0 dari 1 Vendor" padahal vendor sudah input penawaran | FCL-NRM-03/271225 |
| S4-2 | Data Barang kosong pada order Dibatalkan | ORDD00002112, ORDD00001500 |

### Tidak bisa dibuka

| # | Temuan | Bukti |
|---|---|---|
| S8-3 | **Master Sopir & Master Unit (admin) "Tidak ada data"**, padahal transporter uji punya 60 sopir & 30 armada | `/api/sopirs/vendors`, `/api/armadas/vendors` kosong |
| QC-046 (terulang) | **PDF invoice gagal 25/25**: `GET /api/invoices/<id>/view` → HTTP 500 `libnspr4.so: cannot open shared object file` (Chrome/puppeteer di server staging tidak lengkap). Masalah lingkungan, bukan data | `data/extracts/invoice-pdf.json` |

### Pertanyaan untuk tim dev

| # | Pertanyaan |
|---|---|
| S9-1 | Dashboard Operasional total order Okt 2026 = 34, order dibuat Okt = 28 (Nov cocok 7 = 7). Tanggal apa yang dipakai dashboard? |
| – | Order Darat `20230626-00206` tidak ada di V2 (diduga order tanpa organisasi shipper) — konfirmasi? |
| – | Shipper status nonaktif tidak muncul di "Bertindak untuk" — memang begitu? |
| – | Master Bank tidak ada di sidebar admin (hanya `/master/bank`) — memang begitu? |

---

## 3. Temuan lama yang masih berlaku

| QC | Ringkas | Terlihat lagi di cek ini |
|---|---|---|
| QC-004, 007, 008, 031 | Lelang Darat custom hanya di legacy; draf hanya di V2 | ya (SMD/2023/150, 151) |
| QC-006 | Jumlah penawaran beda (peserta kurang 1) | ya (93→92, 20→19) |
| QC-026 | Penugasan Darat −1 | tidak dicek ulang |
| QC-036 | Rumus total invoice baru tidak mengurangi PPh | tidak dicek ulang (invoice baru) |
| QC-053 | Invoice yang PDF legacy-nya tertimpa/tidak ada tidak bisa diverifikasi | ya (16/25 sampel) |
| QC-051 | Kode akses sopir kosong | ya |
| QC-037, 038, 044 | Bank / jenis kontainer / jenis armada nonaktif, dimensi 0 | ya, lebih luas (S8-4, S8-6) |
| QC-039, 041, 048 | Barang lintas organisasi; email dobel | ya (S8-2) |
| QC-046 / 002 | PDF invoice HTTP 500 di staging | ya (25/25) |
| QC-050 A–D | Deskripsi barang, kemasan, pengirim, Data Barang kosong | ya |
| RH-21 | Admin tidak punya menu invoice | **berubah**: admin sekarang punya "Manajemen Invoice" (`/monitoring-invoice`) |
| (catatan) | "Harga" order = harga satuan × jumlah; nomor lelang kosong untuk order custom | ya |

---

## 4. Yang tidak dicek / batasan

- **Asset** (`/assets/` legacy) tidak dicek isinya sesuai keputusan user; V2 tetap terbuka tanpa error walau file tidak ada.
- **PDF invoice V2**: BLOCKED (HTTP 500 server). Perlu diulang setelah dependensi Chrome di server staging dipasang; script siap: `tests/migration/invoice-pdf.spec.ts`.
- **Sopir & armada transporter lain** dan **sub user organisasi lain**: tidak terlihat dari akun admin maupun akun uji (5 sampel sub user BLOCKED). Fitur "Bertindak untuk" tidak dipakai.
- **Tanggal invoice / jatuh tempo**: tidak ada pembanding legacy.
- **Penugasan**: 6 dari 28 tidak bisa dibandingkan dengan legacy (order dibatalkan tidak bisa dibuka di legacy / riwayat dialihkan).
- Staging kadang menampilkan "Gagal memuat" pada detail order padahal API 200 (dibuka ulang normal) — dicatat sebagai lingkungan.

## 5. Catatan perubahan data oleh QA

- **Master Bank BCA** di V2 berstatus Aktif karena uji QA 26 Nov dan **belum dikembalikan** (menunggu uji 17–20 selesai). Lihat `data/extracts/qa-master-changes.json`.
- Jenis armada "QATEST CDD Box" (data uji QA 25 Nov) masih ada, status Tidak Aktif.
- Pengecekan ini sendiri tidak mengubah data: hanya GET dan POST list legacy yang disetujui (`READ_POST_EXCEPTIONS`, disetujui user 26–27 Nov). Satu-satunya aksi yang memicu proses server adalah "Lihat Invoice" (25×, disetujui user), dan semuanya gagal di server.

## 6. Script & data (untuk mengulang)

| Step | Script | Hasil |
|---|---|---|
| 2 sampel | `scripts/step2_pick_samples.py`, `scripts/step8_pick_samples.py` | `step2-sampel.csv`, `step8-sampel.csv` |
| 4 order / 5 lelang | `tests/migration/variant-check.spec.ts` (`VARIANT_MENU=order|lelang`), `scripts/step5_compare_lelang.py` | `variant-check-*.json`, `step5-lelang-compare.json` |
| 6 penugasan | `tests/migration/penugasan-check.spec.ts`, `scripts/step6_compare_penugasan.py` | `penugasan-check.json`, `step6-penugasan-compare.json` |
| 7 invoice | `tests/migration/invoice-check.spec.ts`, `tests/migration/invoice-pdf.spec.ts`, `scripts/step7_compare_invoice.py` | `invoice-check.json`, `invoice-pdf.json`, `step7-invoice-compare.json` |
| 8 master & akun | `tests/discovery/step8-*-extract.discovery.spec.ts`, `tests/migration/master-check.spec.ts`, `scripts/step8_overview.py`, `scripts/step8_compare.py` | `step8-*.json`, `master-check.json` |
| 9 menu lain | `tests/migration/menu-open-check.spec.ts` | `menu-open-check.json` |

Unit test: 144 lolos, 1 gagal karena file lama `tests/discovery/rh22-legacy-invoice-pdf.discovery.spec.ts` (memakai `context.request`, dari sesi sebelumnya; tidak dipakai di cek ini). **Pembaruan 28 Nov:** file itu diperbaiki (unduh PDF lewat `fetch` di halaman yang dijaga guard, GET saja); unit test kini 145/145 lolos.
