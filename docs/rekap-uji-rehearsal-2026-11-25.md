# Rekap Uji Rehearsal PHBID V2 — 25 November 2026

Acuan: `PHBIDV2_Panduan_Uji_Rehearsal.pdf` (16 Nov 2026), §1–§5.
Lingkungan: **STAGING** — frontend `https://phbid-staging.prahu-hub.com`, API `https://apiphbid-staging.prahu-hub.com/api`
(bukan `localhost` seperti di §1 panduan; keputusan user 25 Nov). Data staging = snapshot legacy 20 Nov 2026, sehingga angka
tidak sama persis dengan §2 panduan (export 2 Nov).

Keputusan user yang dipakai (25 Nov 2026):
- target staging; boleh membuat/mengubah/menyimpan data **hanya di staging**;
- pakai akun yang ada (admin, satu akun shipper "PT. Jaya Sakti Mandiri Abadi", satu akun transporter "PT. Saksa Timur Mandiri Jaya Abadi (IK)");
- master data yang menghalangi uji boleh diubah **lalu dikembalikan** (lihat §6).

Tingkat temuan di bawah adalah **usulan QA**, belum disetujui.

---

## 1. Ringkasan

| Status | Jumlah | Uji |
|---|---|---|
| PASSED | 20 | 1, 2, 3*, 4, 5, 6, 8, 9, 10*, 11, 12, 13, 14, 15, 18, 19, 21, 23, 24, 29 |
| PARTIAL | 1 | 22 (183 dari 327 invoice terverifikasi; menunggu QC-053) |
| FAILED | 4 | 7, 16, 17, 20 |
| BLOCKED | 4 | 25, 26, 27, 28 |

\* Uji 3 dan 10 **hanya lulus setelah QA mengaktifkan master data uji** (1 jenis armada berdimensi, 1 jenis kontainer).
Dengan master data staging apa adanya, **tidak ada order FTL maupun FCL yang bisa dibuat** (QC-044, QC-038).

Masalah terbesar (usulan tingkat):

| QC | Masalah | Dampak | Usulan |
|---|---|---|---|
| QC-044 | Order FTL ditolak "Jenis Armada Dimensi harus dipilih"; tidak ada satu pun jenis armada berdimensi | Semua pembuatan order FTL gagal | Kritis |
| QC-046 / QC-002 | Server staging tidak bisa menjalankan Chrome/Puppeteer (`libnspr4.so` tidak ada) → buat invoice (per order & per periode) dan lihat/unduh PDF invoice = HTTP 500 | Invoice tidak bisa dibuat; PDF tidak bisa dibuka | Tinggi |
| QC-037 | 0 dari 14 bank aktif (dinonaktifkan serentak 20 Nov 03:05 UTC); "Nama Bank" wajib di form invoice; Master Bank tidak ada di menu | Invoice tidak bisa dibuat lewat UI | Tinggi |
| QC-038 | 0 dari 14 jenis kontainer aktif, dimensi 0 (dinonaktifkan 20 Nov 03:05 UTC, bersama entri `AUTOTEST-FIXTURE-*`) | Order FCL tidak bisa dibuat | Tinggi |
| QC-036 | Total invoice dikirim/divalidasi = DPP + PPN (PPh tidak dikurangi), padahal layar menampilkan "PPh − Rp…" dan API `invoice-detail` mengurangi PPh. **Dibandingkan dengan legacy (26 Nov): legacy Darat dan Laut mengurangi PPh** (lihat catatan di bawah tabel uji) | Nilai tagihan lebih besar sebesar PPh | Tinggi |
| QC-035 | Respons error API memuat stack trace + path server (`/var/www/apiphbid/staging/releases/...`) | Kebocoran informasi internal | Sedang |

Catatan: waktu `updatedAt` yang sama (2026-11-20 03:05 UTC) pada bank, jenis kontainer, jenis armada, barang, dan kemasan,
ditambah entri `AUTOTEST-FIXTURE-*`, mengarah ke satu job (kemungkinan tes otomatis) yang menonaktifkan master data di staging.

---

## 2. Hasil per uji (§3 panduan)

### 3.1 Login dan organisasi
| No | Status | Hasil aktual | Temuan |
|---|---|---|---|
| 1 | PASSED | Admin masuk ke /monitoring, 0 error di layar, 0 request API gagal | – |
| 2 | PASSED | Kotak "Bertindak untuk" menampilkan 162 shipper; berpindah berhasil dan bertahan saat pindah halaman | QC-013 |
| 3 | PASSED* | Bertindak untuk Jaya Sakti: consignee (lokasi), order (HTTP 201) dan lelang (draf) tersimpan dan **terlihat di akun shipper**; daftar order admin tetap 4.082 vs shipper 880 (tidak difilter, sesuai "perilaku saat ini"). Barang: tidak ada UI pembuatan | QC-012, QC-039, QC-040, QC-041, QC-044 |
| 4 | PASSED | Tanpa shipper: consignee dan order (draf) ditolak HTTP 422 "Pilih shipper terlebih dahulu" (toast tampil), 0 data tersimpan | QC-035 |
| 5 | PASSED | Shipper melihat 880 order dari 2 pemilik legacy (Laut BidOwnerID 65 + Darat) yang terdaftar dengan email sama `pengirim.ph2021@gmail.com`; sesuai aturan migrasi (user, 25 Nov): akun Laut dan Darat dengan email sama digabung jadi satu akun V2. Data konsisten | QC-024 (terjawab) |
| 6 | PASSED | Portal transporter, menu tanpa menu admin; order/penugasan hanya milik transporter sendiri | QC-014 |

### 3.2 Order dan lelang
| No | Status | Hasil aktual | Temuan |
|---|---|---|---|
| 7 | FAILED | 10 order lama dibuka; penerima dan armada sama dengan legacy, tetapi barang kosong pada 2 order dan Nama Pengirim kosong pada 5 order Darat | QC-015, QC-022, QC-033, QC-034 |
| 8 | PASSED | ORDD00002661: 3 titik bongkar tampil | – |
| 9 | PASSED | Daftar lelang dengan jadwal dan jumlah penawaran; detail menampilkan peserta dan penawaran | – |
| 10 | PASSED* | Pilihan moda hanya FTL dan FCL (tidak ada LTL/LCL/udara). Order FTL dan FCL HTTP 201 dan tampil di daftar — **hanya dengan master data uji** | QC-044, QC-038 |
| 11 | PASSED | 556 order custom (SNO/SMD/SMP) tampil tanpa lelang | QC-020 |

### 3.3 Tracking
| No | Status | Hasil aktual | Temuan |
|---|---|---|---|
| 12 | PASSED | 3 order Darat: titik dan peristiwa berurutan | – |
| 13 | PASSED | 8 order Laut connecting (transit 1–3): Jadwal Kapal + History Tracking tampil, peristiwa berurutan; nama kapal, ETD dan ETA sama dengan detail order legacy (run 25 Nov 07:46). Temuan "kapal kurang" sebelumnya salah hitung alat uji (label "Nama Kapal" di timeline ikut terhitung) | QC-011 (dibatalkan) |
| 14 | PASSED | Kode akses lama = kode per sopir (Master Sopir legacy Darat). V2: 60/60 sopir migrasi Kode Akses "-", tidak ada kode akses di order/penugasan (3 order Darat; sweep 3 akun). Run 26 Nov 01:21. Catatan go-live: sopir belum punya kode akses V2 | QC-025 (ditutup), QC-051 |

### 3.4 Invoice
| No | Status | Hasil aktual | Temuan |
|---|---|---|---|
| 15 | PASSED | Semua invoice BELUM_LUNAS (transporter 95, admin 327). 327 vs 326 = beda versi data, dicek ke legacy 25 Nov: +1 FDSAFS534524 (ORDD00002656, dibuat setelah export); "234" → "M2321" di ORDD00002657 (diganti di legacy 3 Nov); "PUAN JUMAWAH (EDIT1)" 604 → 608 (dianggap dihapus di legacy setelah snapshot 20/11, keputusan user) | QC-032 (terjawab) |
| 16 | FAILED | Lihat/Download PDF → API 500, layar "Gagal membuka invoice"; bukan "File PDF belum tersedia" | QC-002 |
| 17 | FAILED | ORDD00002675 (DPP Rp 42.310.000, tanpa PPN/PPh): total dikirim = DPP (benar, sama dengan rumus legacy), tetapi simpan **HTTP 500** (`libnspr4.so`); invoice tidak tersimpan. 26 Nov: bank BCA diaktifkan (QC-037 tidak lagi menghambat) | QC-046 |
| 18 | PASSED | Invoice untuk order yang sudah ditagih → **HTTP 409 "Order sudah memiliki invoice"**. Karena uji 17 gagal, dipakai order migrasi yang sudah ditagih | QC-045 |
| 19 | PASSED | Total di form terkunci, jadi diuji lewat payload (totalHarga = DPP + 12.345) → **HTTP 422 "Total perhitungan tidak sesuai"** | – |
| 20 | FAILED | Periode 1–31 Okt, Jaya Sakti: order terpilih benar (3 order; 2 yang sudah ditagih tidak muncul), total DPP Rp 24.500.200 benar; simpan **HTTP 500** (`libnspr4.so`). Rumus total untuk order ber-PPh berbeda dengan legacy (QC-036) | QC-046, QC-036 |
| 21 | PASSED | Shipper melihat 83 invoice, semuanya milik ordernya | QC-023 |
| 22 | PASSED* (sebagian) | **Cek 26 Nov, 327 invoice migrasi vs PDF invoice legacy (GET):** 183 dapat diverifikasi, dan **semuanya total V2 = Grand Total legacy**. Rumus lama ditemukan: **65 invoice Darat (Jul 2022 – Mei 2024) menambahkan PPh** (Total + PPN + PPh − Diskon); totalnya dipertahankan di V2, sesuai harapan. Legacy Darat sejak Mar 2025 dan Laut: PPh dikurangi. 144 invoice tidak bisa diverifikasi (66 tanpa PDF, 49 PDF bernomor lain, 29 PDF tertimpa file bernomor sama). Angka 78 belum terbukti (65 terverifikasi + 20 invoice Darat periode lama tanpa PDF). Detail: `data/extracts/rh22-cek-invoice-migrasi.csv` | QC-036, QC-053 |

**Perbandingan rumus invoice dengan legacy (26 Nov 2026, form "Buat Invoice" transporter dibuka tanpa disimpan):**

| | Legacy Laut (20260929-06502) | Legacy Darat (20261103-46401) | V2 (ORDD00002673 = order Darat yang sama) |
|---|---|---|---|
| DPP | 4.230.000 | 2.050.000 | 2.050.000 |
| PPN | 1,1% = 46.530 | 0,99% = 20.295 | 0,99% = 20.295 |
| PPh | 2% = − 84.600 | 9,89% = − 202.745 | 9,89% = − 202.745 (tampil) |
| **Total** | **4.191.930** | **1.867.550** | **2.070.295** (PPh tidak dikurangi) |

Rumus legacy: Total = DPP + PPN − PPh. Order tanpa PPN/PPh (uji 17) memberi hasil sama di V2 dan legacy (total = DPP).
Perbandingan dengan order baru tidak dapat dilakukan: order baru V2 tidak dapat mencapai status Proses Pengiriman (syarat invoice) di staging.

**Uji nilai sama (26 Nov 2026): DPP Rp 4.230.000, PPN 1,1%, PPh 2% di ketiga sistem** (form diisi, tidak disimpan; bukti `data/extracts/invoice-same-values-*.png`):

| | Legacy Laut (order 1470) | Legacy Darat (order 2673 + biaya lainnya QA-TEST 2.180.000) | V2 (ORDL00001470) |
|---|---|---|---|
| DPP | 4.230.000 | 4.230.000 | 4.230.000 |
| PPN 1,1% | 46.530 | 46.530 | 46.530 |
| PPh 2% | − 84.600 | − 84.600 | − 84.600 (tampil) |
| **Total** | **4.191.930** | **4.191.930** | **4.276.530** (= DPP + PPN) |

Laut dan Darat identik; V2 lebih besar Rp 84.600 (= PPh). Catatan: kolom % di legacy Laut hanya menerima 1 desimal (0,99 → 0,9), Darat 2 desimal; V2 mengunci % dari order.

### 3.5 Keamanan dan hak akses
| No | Status | Hasil aktual | Temuan |
|---|---|---|---|
| 23 | PASSED | Shipper: /users "Halaman Tidak Tersedia"; `GET /api/users` ditolak 403 "Hanya admin platform…" (transporter juga 403, admin 200); Pengaturan Akun shipper hanya 4 sub-user miliknya | QC-016, QC-048 |
| 24 | PASSED | Transporter ditolak di Consignee, Pengaturan (Akun/Sistem/Notifikasi), Vendors (UI dan API 401/403) | – |
| 25 | BLOCKED | Hanya ada 1 akun shipper (akun Laut dan Darat sama), tidak ada "shipper B" | – |
| 26 | BLOCKED | Fitur organisasi dapat dibaca lewat `GET /api/organizations/<id>/features` (10 fitur, termasuk Lelang Spot/Kontrak), tetapi **tidak ada halaman admin** untuk mematikannya; endpoint tulis tidak ditebak | QC-043 |

### 3.6 Notifikasi dan lainnya
| No | Status | Hasil aktual | Temuan |
|---|---|---|---|
| 27 | BLOCKED | Notifikasi per akun (admin ±429, transporter 73); tidak ada tampilan/endpoint arsip; angka 5.332 tidak bisa diverifikasi tanpa DB | QC-017 |
| 28 | BLOCKED | Dari 29 jenis notifikasi V2 **tidak ada satu pun pengingat invoice**. Notifikasi baru non-legacy (3 "Order Baru" dari order uji) bertautan benar ke `/vendor-portal/order/...` | QC-047 |
| 29 | PASSED | WhatsApp CS kosong lalu Simpan → HTTP 200 "Pengaturan berhasil disimpan", nilai lain tidak berubah. Masalah "bisa gagal bila null" **tidak terjadi** | QC-003 (tidak terulang) |

---

## 3. Angka rekonsiliasi (§2 panduan)

| Data | Panduan (legacy → V2) | Legacy hari ini (Darat + Laut) | V2 staging | Status | Catatan |
|---|---|---|---|---|---|
| Order | 4.078 → 4.077 | 2.605 + 1.477 | 4.081 | PARTIAL | +4 = order baru 3–6 Nov. Per data: Darat 1 hanya di legacy (sesuai "tidak punya organisasi shipper"); beda isi harga (Laut 866, Darat 496) dan nomor lelang order custom (556) |
| Invoice | 326 → 326 | – | 327 | PASSED | Semua BELUM_LUNAS (FTL 151, FCL 176); +1 = invoice baru setelah export (FDSAFS534524); 2 invoice lain berubah di legacy setelah export (QC-032, terjawab) |
| Biaya tambahan | 284 → 284 | – | – | BLOCKED | Tidak ada sumber data (perlu DB) |
| Lelang | 2.958 → 2.909 | 1.841 + 1.119 | 2.914 | FAILED | Darat: 565 hanya di legacy, 245 hanya di V2 (id `tmp:`); Laut: 275 hanya di V2 (id `td:`) (QC-004, 007, 008, 031) |
| Penawaran | 3.901 → 3.336 | – | – | BLOCKED (total) | Per lelang: Darat vendor ikut 997 = 997; Laut 791 vs 623 (QC-006) |
| Penugasan | 1.042 darat / 734 laut | – | 1.041 / 734 | FAILED | Darat −1 (QC-026) |
| Tracking stop | 4.288 / 4.638 | – | – | BLOCKED | Tanpa DB dan tanpa angka legacy |

Detail per order (125 sampel, 5 per status): `data/extracts/perbandingan-detail-order.xlsx`; per data: `perbedaan-migrasi.xlsx`, `perbedaan-versi-data.xlsx`.

## 4. Hal yang memang berbeda (§4 panduan)

Sudah dicek: kode akses penugasan (uji 14), file unggahan / PDF (uji 16). **Belum dicek:** 59 nomor invoice kembar + `legacyNo`,
90.644 baris arsip GPS, petugas → penugasan, Cek Point, path foto tracking, riwayat ganti bidder.

## 5. Daftar temuan baru hari ini

| QC | Klasifikasi | Uji | Ringkas |
|---|---|---|---|
| QC-035 | LIKELY_BUG | 4 | Stack trace + path server di respons error API |
| QC-036 | BUG (rumus dikonfirmasi 26 Nov: Total = DPP + PPN − PPh) | 17, 20, 22 | Rumus total invoice V2 tidak mengurangi PPh; legacy Darat & Laut mengurangi PPh |
| QC-037 | LIKELY_BUG | 17–20 | Semua bank nonaktif; Master Bank tidak di menu |
| QC-038 | LIKELY_BUG | 10, 3 | Semua jenis kontainer nonaktif, dimensi 0 |
| QC-039 | BA/PO | 3 | Admin "Bertindak untuk" melihat 991 barang semua organisasi di pemilih barang (shipper sendiri 16) |
| QC-040 | BA/PO | 3 | "Lokasi" diuji sebagai Master Consignee |
| QC-041 | BA/PO | 3 | Tidak ada UI untuk membuat barang |
| QC-043 | BA/PO | 26 | Fitur organisasi tanpa halaman admin |
| QC-044 | LIKELY_BUG | 10, 3 | Jenis armada tanpa dimensi → order FTL ditolak |
| QC-045 | LIKELY_BUG (Rendah) | 18 | Order yang sudah ditagih masih bisa dipilih dan form-nya terbuka; ditolak baru saat simpan |
| QC-046 | ENVIRONMENT | 17, 20 | Buat invoice HTTP 500 (Puppeteer/`libnspr4.so`), satu akar dengan QC-002 |
| QC-047 | BA/PO | 28 | Tidak ada jenis notifikasi pengingat invoice |
| QC-048 | BA/PO | 23 | 1 email terdaftar sebagai sub-user admin platform dan sub-user shipper |
| QC-051 | BA/PO (go-live) | 14 | 60 sopir migrasi belum punya kode akses V2; kapan kode dibuat sistem? (ditambahkan 26 Nov) |
| QC-052 | LIKELY_BUG (perlu konfirmasi Dev) | – (di luar daftar uji) | Tambah Penugasan tidak menampilkan order Menunggu Penugasan, sehingga order baru tidak bisa ditugaskan (ditambahkan 26 Nov; pertanyaan 22) |

Observasi lain (belum jadi tiket): kode order baru V2 berformat `ORD` + 10 digit (mis. ORD5585313382), berbeda dengan order
migrasi (ORDD/ORDL + 8 digit); form invoice per periode tidak mengisi otomatis Alamat Shipper (per order terisi); simpan profil
invoice mengunggah ulang logo setiap kali.

**Dibatalkan:** QC-042 ("Pengaturan Sistem gagal disimpan") adalah positif palsu dari skrip QA (respons belum terbaca); uji 29 lulus setelah skrip diperbaiki.

## 6. Perubahan data di staging oleh QA

Master data (disetujui user, **sudah dikembalikan**, diverifikasi lewat API: bank aktif 0, jenis kontainer aktif 0, jenis armada berdimensi aktif 0):

| Data | Diubah | Dikembalikan |
|---|---|---|
| Bank "BCA" | Aktif | Tidak Aktif |
| Jenis Kontainer "20 DRY" | Aktif, dimensi 589×235×239 cm, 28.000 kg | Tidak Aktif (dimensi tetap terisi: UI menolak nilai 0) |
| Jenis Armada "QATEST CDD Box" | Dibuat (310×175×180 cm, 4.000 kg) | Tidak Aktif (tidak dihapus: dipakai 3 order uji) |

Data uji yang tertinggal (bertanda QA-TEST):
- Order ORD5585096906 (uji 3), ORD5585313382 (uji 10 FTL), ORD5585373107 (uji 10 FCL), dikirim ke vendor PT. Saksa Timur (vendor menerima notifikasi "Order Baru");
- consignee dan lelang draf `QA-TEST-2026112511xx …`; master Waktu Perjalanan Surabaya–Malang tersimpan otomatis;
- profil invoice transporter: rekening 1234567890 BCA a.n. "QA-TEST rekening uji" (sebelumnya profil kosong);
- Pengaturan Sistem disimpan ulang tanpa perubahan nilai.

**2026-11-26 11:21 WIB (permintaan user, "tambahkan bank saja"):** bank **"BCA" diaktifkan lagi** lewat Master Bank › Edit (`PATCH /api/banks/91a1bf6f-…` → 200).
Bank ini **dibiarkan aktif** sampai uji 17–20 selesai. QC-037 tetap terbuka: 13 bank lain masih nonaktif, dan Master Bank tidak ada di menu.

Log lengkap: `data/extracts/qa-master-changes.json`.

## 7. Yang dibutuhkan untuk menuntaskan sisa uji

1. Tim teknis: pasang dependensi Chrome/Puppeteer di server staging (`libnspr4` dkk.) → uji ulang 16, 17, 20.
2. Tim teknis: kembalikan master bank, jenis kontainer, dimensi jenis armada (atau jelaskan job 20 Nov 03:05 UTC) → uji ulang 3, 10, 17–20 tanpa data uji.
3. ~~Rumus total invoice~~ **dikonfirmasi 26 Nov: DPP + PPN − PPh**. Uji 22 dicek 26 Nov (183 invoice cocok, 65 rumus lama). Developer: kriteria angka 78 dan total asli 144 invoice yang tidak bisa diverifikasi → **QC-053**.
4. Akun shipper kedua dari organisasi lain (uji 25); cara/halaman mengubah fitur organisasi (uji 26); cakupan angka 5.332 dan arsip notifikasi (uji 27); rencana notifikasi pengingat invoice (uji 28).
5. Akun DB SELECT-only untuk Biaya tambahan, Penawaran, Tracking stop (§2).

## 7a. Status penyampaian ke developer (per 26 Nov 2026, sumber `docs/tiket-developer.md`)

| Uji / §2 | Status uji | Tiket | Disampaikan | Status tiket |
|---|---|---|---|---|
| 16, 17, 20 | FAILED | QC-046 (ENVIRONMENT, `libnspr4.so`; menggantikan QC-002 untuk staging) | 26 Nov | Menunggu perbaikan server; cek ulang 26 Nov 08:28 WIB masih gagal |
| 7 | FAILED | QC-050 (gabungan QC-015, QC-022, QC-033, QC-034) | 25 Nov | Menunggu jawaban developer |
| (16) | – | QC-002 (lokal) | 18 & 23 Nov | Lokal diperbaiki 19 Nov; staging dilanjutkan di QC-046 |
| §2 Order (status ORDL00001172) | – | QC-049 | **Belum** | Menunggu keputusan BA (pertanyaan 20) |
| – (di luar daftar uji) | – | QC-052 penugasan order baru | **Belum** (pertanyaan 22) | – |
| 20, 22 | FAILED / BLOCKED | QC-036 rumus PPh | 26 Nov | Rumus dikonfirmasi (DPP + PPN − PPh); menunggu perbaikan developer |
| 22 | PASSED* (sebagian) | QC-053 konfirmasi kriteria 78 + 144 invoice tidak terverifikasi | **Belum** | – |
| 26 | BLOCKED | QC-043 fitur organisasi | **Belum** | – |
| 28 | BLOCKED | QC-047 pengingat invoice | **Belum** | – |
| 3, 10 (lulus dengan data uji) | PASSED* | QC-044, QC-038, QC-037 master data | **Belum** | – |

## 8. Bukti dan laporan

- Run lengkap: `reports/phbid/run-2026-11-25T04-37-34-645Z/` (29 uji + migrasi, 43 menit).
- Run ulang terarah: `run-2026-11-25T05-34-25-*` (uji 17–19), `05-36-16` (20), `05-37-15` (3, 4), `05-41-05` (10), `06-02-51` (23, 26, 28).
- Tiap folder: `phbid-report.html`, `phbid-results.xlsx`, `evidence/` (tangkapan layar).
