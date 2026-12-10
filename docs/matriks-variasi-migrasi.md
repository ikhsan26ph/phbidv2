# Matriks Variasi Data Migrasi (draf untuk dikoreksi)

Disusun 26 Nov 2026. Status: **step 1–10 selesai (27 Nov); laporan akhir: docs/laporan-akhir-cek-migrasi-2026-11-27.md** (step 1 selesai; 26 Nov keputusan user: asset tidak ikut migrasi, lihat 7.5). Pertanyaan bagian 5 sudah dijawab user (26 Nov). Variasi bertanda [perlu detail] masih harus dipastikan dari halaman detail.

## Tujuan dan aturan

- Target (kesepakatan user + tim dev): data legacy Darat dan Laut **masuk** ke V2 dan **bisa dibuka**, **tidak hilang** dan **tidak corrupt**.
- **Corrupt** = teknis (error/blank, karakter rusak, format tanggal/angka aneh, field kosong padahal legacy terisi) **dan** nilai berbeda dari legacy.
- **Hilang** = sampel record legacy dicari di V2.
- **Bisa dibuka** = list, detail, cetak PDF, lampiran, dokumen.
- **Cakupan** = semua menu V2 (admin, shipper, transporter).
- **Pembanding** = legacy demo Darat (`phbiddaratdemo`) dan Laut (`phbidlautdemo`).
- **Sampel** = per variasi, bukan acak. Aturan (diputuskan user 26 Nov): **2 record Darat + 2 record Laut per nilai variasi** (kalau variasi hanya ada di satu sistem: 3 record dari sistem itu). Kombinasi tidak dibuat lengkap (perkalian semua dimensi). Setiap nilai dimensi muncul minimal sekali, ditambah kombinasi penting yang ditandai ★.
- Satu record boleh mewakili beberapa variasi sekaligus (misal: Order Darat MULTIDROP + dari API + biaya tambahan + SELESAI).
- Temuan lama (QC-xxx) tetap masuk daftar (bagian 4).

Sumber angka: extract legacy list (`data/extracts/legacy-*.json`, 25 Nov) dan V2 API (`data/extracts/lan-2026-11-19/v2-*.json`, 19 Nov). Variasi yang ditandai **[perlu detail]** tidak terlihat di list. Variasinya baru bisa dipastikan dari halaman detail.

---

## 1. Menu berisi data migrasi

### 1.1 Order (`/order`, transporter `/vendor-portal/order`)

| Dimensi | Darat (2.605 legacy / 2.600 V2) | Laut (1.477 / 1.477) |
|---|---|---|
| Tipe pengiriman ★ | NORMAL 1.838, **MULTIDROP 394, MULTIPICKUP 367, MULTIPOINT 1** (jumlah per tipe sama dengan legacy, dihitung dari rute asal/tujuan legacy) | NORMAL 1.145, **MULTIDROP 332** |
| Asal order ★ | Dari lelang 2.045; **custom (tanpa lelang) 555**: nomor lelang V2 kosong | Dari lelang 1.477 |
| Status legacy | Selesai 554, Proses Validasi 478, Pengiriman 432, Konfirmasi Armada 314, Dibatalkan 253, Proses Order 242, Penugasan 133, Ditolak 126 | Done 660, Pending 209, Cancel 196, Packing List 145, Konfirmasi Unit 121, Rejected 63, Cancel Shipped 59, Shipper Validated 24 |
| Sumber input | Dari API 350 / manual 2.255 | Dari API 168 / manual 1.309 |
| Jumlah unit | 1 armada 1.626; 2–3: 874; ≥4: 105 (maks 10) | 1 kontainer / ≥2 kontainer |
| Jenis unit | Tronton Box, Wing Box, Fuso Berat/Ringan, CDD Box, Trailer 20/40ft, Pickup, L300 … | DRY, REEFER, ISOTANK, OD, OT; ukuran 20/40 |
| Jadwal kapal | – | Direct 1.326 / **connecting 151** (transit 1–8) |
| Dokumen lelang (aanwijzing) ★ | Seharusnya tampil (user); ada/tidak [perlu detail] | **Ada 1.150 / tidak 327** |
| Biaya tambahan | Ada 35 / tidak 2.570 | Ada 85 / tidak 1.392 |
| Estimasi | Jam 2.246 / Hari 350 / kosong 9 | – |
| Rating | – | Sudah rating 200 / isi 22 / belum 1.255 |
| Lampiran (dipastikan user: hanya foto muat/bongkar, surat jalan, POD) | [perlu detail] | [perlu detail] |
| Tahun data ★ | 2022 – 2026 (pilih juga data 2022–2024) | 2023 – 2026 |

Kombinasi ★ wajib: multidrop/multipickup × status Selesai (sampai invoice); MULTIPOINT (satu-satunya, 1 record: ORDD00001190 / legacy 20230927-28603, rute legacy "Multipickup → Multidrop", order custom SMD/2023/22, dari API, Proses Order); order custom × Selesai; Laut connecting × multidrop; Laut dengan dan tanpa dokumen aanwijzing.

Yang dicek: list (cari nomor legacy), detail (semua titik muat/bongkar, unit, nopol, barang, harga), PDF/dokumen order, lampiran, tracking.

### 1.2 Lelang Spot Rate (`/lelang`, transporter `/vendor-portal/lelang`)

| Dimensi | Darat (1.841 legacy / 1.520 V2) | Laut (1.119 / 1.389) |
|---|---|---|
| Tipe pengiriman ★ | NORMAL 1.165, **MULTIDROP 177, MULTIPICKUP 178** | NORMAL 1.135, **MULTIDROP 254** |
| Status V2 | Selesai 985, Draf 245, Dibatalkan 186, Aktif 92, Sedang Buka 10, Belum Buka 1, Tutup 1 | Selesai 891, Draf 274, Dibatalkan 128, Aktif 87, Sedang Buka 9 |
| Penanda legacy | "Lelang hijau" 203, batal 186 | Ada riwayat 203, ada request jadwal |
| Jumlah order hasil lelang | 0 / 1 / ≥2 (maks 8+) | 0 / 1 / ≥2 |
| Penawaran | [perlu detail] | 0 penawaran 513 / ≥1: 606 (dari kolom legacy `harga_data`, diduga jumlah penawaran; belum dipastikan) |
| Proses negosiasi | Ya 17 | Ya 6 |
| Lelang ulang | – | Pernah 218 |
| Request jadwal | – | Ya 8 |
| Dokumen lelang (aanwijzing dan lampiran form, keduanya) ★ | Seharusnya tampil di legacy (user); [perlu detail] | Seharusnya tampil di legacy (user); [perlu detail] |
| Lelang custom (tidak dimigrasi) ★ | 565 legacy tanpa pasangan V2 (temuan lama) | – |
| Draf V2 tanpa pasangan legacy ★ | 245 (id `tmp:`) | 274 (id `td:`) |

### 1.3 Lelang Kontrak (`/lelang-kontrak`)

- V2: **0 lelang kontrak** dari migrasi (`isKontrak` = false untuk semua 2.909).
- **Dijawab user (26 Nov):** semua lelang legacy Darat dan Laut masuk ke Spot Rate. Menu ini cukup dicek bisa dibuka (tidak ada data migrasi).

### 1.4 Penawaran, Negosiasi, Cari Penawaran (`/negosiasi`, `/vendor-portal/penawaran`, `/vendor-portal/negosiasi`)

| Dimensi | Variasi |
|---|---|
| Hasil | Penawaran menang / kalah |
| Jumlah peserta | 1 vendor / banyak vendor |
| Negosiasi | Ada (Darat 17, Laut 6) / tidak |
| Vendor | Transporter / non-transporter (Laut: diduga non-transporter tidak dimigrasi, temuan lama) |
| Sumber | Darat / Laut |

### 1.5 Penugasan & Tracking (`/penugasan-tracking`, Monitoring, Tracking & Location, Progres Pengiriman)

| Dimensi | Variasi (V2, 3.293 baris) |
|---|---|
| Status Darat | Belum Berangkat, In Progress, Menuju Tujuan, Selesai, Dibatalkan, **Dialihkan 257** |
| Status Laut | Ambil Kontainer, Stuffing, Kapal Berlayar, Kapal Sandar, Dooring, Selesai |
| Order | Normal / multidrop / multipickup (titik tracking per drop) |
| Sopir | Ada kode akses / tanpa kode akses (QC-051) |
| Lampiran | Foto tracking / cek point [perlu detail] |

### 1.6 Invoice (`/vendor-portal/monitoring-invoice`; admin & shipper tidak punya menu, temuan lama RH-21)

| Dimensi | Variasi (V2, 326 migrasi) |
|---|---|
| Layanan | FTL 150 / FCL 176 |
| Lingkup | Per order (semua) / per periode: 0 dari migrasi |
| Pajak ★ | Tanpa PPN/PPh / PPN saja / PPN + PPh |
| Rumus ★ | **Rumus lama Darat Jul 2022 – Mei 2024 (PPh ditambah, 65)** / rumus baru (PPh dikurangi) |
| PDF legacy ★ | PDF cocok / tanpa PDF (66) / PDF bernomor lain (49) / PDF tertimpa (29) |
| Status | Semua Belum Lunas |
| Nomor | Nomor kembar (59) [belum dicek] |

### 1.7 Biaya Tambahan (di detail order)

- Ada di order Darat 35 dan Laut 85 (dari list). Total menurut panduan: 284.
- Variasi: nominal kecil / besar (5.000 s/d 10.000.000), satu / beberapa item, dengan / tanpa lampiran bukti [perlu detail].

### 1.8 Master Data

| Menu | Variasi yang diusulkan | Catatan |
|---|---|---|
| Sopir (admin `/master/sopir`, transporter) | Darat / Laut; aktif / nonaktif; dengan / tanpa foto & dokumen (SIM/KTP); dengan / tanpa kode akses | QC-051 |
| Armada (`/vendor-portal/master/armada`) | Jenis armada; dengan / tanpa dokumen (STNK, foto); aktif / nonaktif | |
| Consignee | Darat / Laut; dengan / tanpa koordinat lokasi; banyak PIC | |
| Barang | Darat / Laut; per organisasi | QC-039, QC-041 |
| Vendor / Manajemen Transporter | Darat saja / Laut saja / **keduanya (email sama → 1 akun)**; dengan / tanpa dokumen legalitas; bank | Gabung akun sesuai email |
| Wilayah (provinsi, kota, kecamatan, kelurahan) | Sudah dibandingkan sebelumnya | Hanya cek terbuka + sampel |
| Pelabuhan, Pelayaran | Laut; aktif / nonaktif | |
| Kemasan, Unit, Waktu Perjalanan | Darat / Laut; yang tidak ada di legacy cukup cek terbuka (user 26 Nov) | |
| Jenis armada / kontainer | Aktif / nonaktif, dimensi | QC-038, QC-044 |

### 1.9 Akun & Organisasi (Pengaturan Akun, Akun Saya, sub-user)

| Dimensi | Variasi |
|---|---|
| Role | Admin platform, shipper, transporter |
| Asal akun ★ | Darat saja / Laut saja / gabungan (email sama) |
| Sub-user | Ada / tidak; email terdaftar di dua organisasi (QC-048) |

---

## 2. Menu tanpa data migrasi langsung (cek terbuka, tidak error, angka masuk akal)

Dashboard Operasional, Dashboard Distribusi & Muatan, Dashboard Lelang, Monitoring, Live Bidding (spot & kontrak), Pengaturan Sistem, Pengaturan Notifikasi, Preferensi Notifikasi.
Angka dashboard dibandingkan dengan total data migrasi (misal jumlah order per status).

---

## 3. Perkiraan jumlah sampel

Dengan aturan 2 Darat + 2 Laut per nilai variasi, dan satu record mewakili banyak variasi:

| Kelompok | Perkiraan record |
|---|---|
| Order | 40–50 |
| Lelang (spot) | 25–30 |
| Penawaran / Negosiasi | 10–15 |
| Penugasan & Tracking | 20–25 |
| Invoice + Biaya tambahan | 20–25 |
| Master (±12 menu) | 40–50 |
| Akun & organisasi | 8–10 |
| **Total** | **±165–205 record** |

---

## 4. Temuan lama yang tetap masuk daftar

| QC | Ringkas | Terkait variasi |
|---|---|---|
| QC-004, 007, 008, 031 | Lelang: 565 Darat hanya di legacy; draf `tmp:`/`td:` hanya di V2 | 1.2 lelang custom, draf |
| QC-006 | Penawaran Laut 791 vs 623 (non-transporter?) | 1.4 |
| QC-026 | Penugasan Darat −1 | 1.5 |
| QC-036 | Rumus total invoice baru tidak mengurangi PPh | 1.6 pajak |
| QC-053 | Rumus lama / 144 invoice tidak bisa diverifikasi | 1.6 rumus, PDF |
| QC-051 | 60 sopir tanpa kode akses | 1.5, 1.8 sopir |
| QC-037, 038, 044 | Bank / jenis kontainer / jenis armada nonaktif | 1.8 |
| QC-039, 041, 048 | Barang lintas organisasi, tanpa UI barang, email dobel | 1.8, 1.9 |
| QC-046 / 002 | PDF invoice HTTP 500 di staging | 1.6 (menghambat cek PDF) |
| RH-21 | Admin/shipper tidak punya menu invoice | 1.6 |
| (catatan) | Harga order beda sistematis (Laut 866, Darat 494) | 1.1 |
| (catatan) | Order Darat custom: nomor lelang V2 kosong (555) | 1.1 asal order |

Nomor QC dan statusnya mengikuti `docs/rekap-uji-rehearsal-2026-11-25.md`.

---

## 5. Keputusan user (26 Nov 2026)

1. **Lelang kontrak:** tidak ada di legacy; semua lelang Darat dan Laut masuk ke Spot Rate.
2. **MULTIPOINT:** menurut user, legacy belum punya multipoint. **Data menunjukkan** 1 order Darat legacy dengan rute "Multipickup → Multidrop" (20230927-28603); V2 menyebutnya MULTIPOINT. Perlu dicek di detail: apakah semua titik muat dan bongkar ikut.
3. **Dokumen lelang:** di legacy Darat dan Laut seharusnya tampil; yang dicek aanwijzing dan lampiran form lelang.
4. **Lampiran order:** foto muat/bongkar, surat jalan, POD. Tidak ada yang lain.
5. **Menu yang tidak ada di legacy:** cukup cek bisa dibuka.
6. **Sampel:** 2 Darat + 2 Laut per variasi (sempat 3+3, diubah user ke 2+2).
7. **MULTIPOINT:** lanjut, ORDD00001190 masuk sampel wajib.
8. **Lampiran:** user mengizinkan membuka file `/uploads/` V2 (origin lain, sebelumnya diblok guard) — hanya GET.

## 6. Kendala yang sudah diketahui

- Lampiran `/uploads/` dari origin lain diblok guard → perlu izin origin.
- Cetak PDF invoice di staging HTTP 500 (QC-046).
- Kalau tombol cetak memicu POST, perlu izin.
- Server dev lambat dan sesi kadang 401 saat refresh.

---

## 7. Hasil step 1 (26 Nov 2026): letak dokumen dan lampiran

Hanya GET. Halaman yang dibuka: 10 detail order legacy + 10 V2, 5 detail lelang legacy + 7 V2, daftar dan detail penugasan tracking legacy. Halaman form legacy (Isi Data Tracking, Kendala, Upload Dokumen, Biaya Tambahan) hanya **dilihat**, tidak ada yang dikirim. Data mentah (git-ignored): `data/extracts/step1-variasi-*.json`, `step1b-*.json`, `step1c-keys.json`.

### 7.1 Di legacy, dokumen ada di mana

| Data | Legacy Darat | Legacy Laut |
|---|---|---|
| Detail order | Dokumen Tambahan (.pdf), **Dokumen Packing List per armada**, Foto barang penanganan khusus (`/assets/foto_penanganan_khusus/`), Perjanjian Pengiriman | Dokumen Aanwijzing (nama dokumen), Dokumen Tambahan (.pdf), **Dokumen Packing List per unit**, Biaya Tambahan, Lihat Gambar |
| Halaman terpisah order | – | **Upload Dokumen** (`/order/uploaddokumen/<id>`, file di `/assets/dokumen-tambahan/…`), **Biaya Tambahan** (item + harga) |
| Detail lelang | **Dokumen Aanwijzing** (PDF, `/assets/dokumenaanwijzing/…`), **Dokumen Lelang (Tambahan)** (PDF, `/assets/dok_lelang/…`), daftar penawaran | **Dokumen Aanwijzing** (PDF), Dokumen Penagihan (teks), Dokumen Lelang, daftar penawaran ("n dari m") |
| Penugasan tracking | Tahapan (Sampai Muat → Selesai Muat → … → Selesai Bongkar); **foto tidak terlihat di HTML halaman** | Tahapan; **foto tidak terlihat di HTML halaman** |

### 7.2 Di V2

| Data | V2 |
|---|---|
| Detail order (UI + API `GET /api/order/:id`, 173 field) | Bagian: Jenis Pengiriman & Rute, Pengirim, Penerima, Barang, Vendor & Harga, Jadwal Kapal (Laut). **Tidak ada field atau bagian** untuk dokumen tambahan, packing list, aanwijzing, foto penanganan khusus, maupun biaya tambahan |
| Detail lelang (API `GET /api/lelang/:id`) | Ada "Dokumen Tambahan" (`additionalDocs`). **Tidak ada field aanwijzing** |
| Penugasan tracking (API list) | Tidak ada field foto/dokumen. Halaman detail penugasan belum ditemukan oleh script |
| File `/uploads/` | Belum ada halaman yang memuat file, jadi origin-nya belum terlihat |

### 7.3 Kandidat temuan (belum final, perlu konfirmasi tim dev)

| # | Kandidat | Bukti | Klasifikasi usulan |
|---|---|---|---|
| S1-1 | **Dokumen Lelang (Tambahan) tidak ikut**: lelang Darat legacy 1843 (`Normal/2026/Nov/27`) punya PDF `Export-Perjanjian-Pengiriman-…pdf`; di V2 `additionalDocs` = [] dan layar "Dokumen Tambahan: -" | step1-variasi-legacy-darat.json, step1b-v2.json | MIGRATION_DIFFERENCE_PENDING |
| S1-2 | **Dokumen Aanwijzing tidak ada di V2**: lelang Laut legacy 1118 menampilkan PDF aanwijzing; V2 tidak punya field atau bagian aanwijzing (lelang dan order) | step1-variasi-legacy-laut.json, step1b-v2.json, step1c-keys.json | MIGRATION_DIFFERENCE_PENDING |
| S1-3 | **Dokumen order (packing list, dokumen tambahan, upload dokumen, foto penanganan khusus) tidak ada di V2 order** | step1c-keys.json (tidak ada field dokumen di 173 field) | MIGRATION_DIFFERENCE_PENDING |
| S1-4 | **Biaya tambahan tidak tampil di detail order V2**: Laut 20260928-27702 punya biaya tambahan di legacy. Mungkin ada di invoice V2, dicek di step 7 | step1c-keys.json | INCONCLUSIVE |

### 7.4 Masih terbuka

- **Foto muat/bongkar, surat jalan, POD**: di kedua legacy tidak terlihat di HTML halaman tracking (6 penugasan dibuka, termasuk yang sudah Selesai Bongkar). Kemungkinan dimuat lewat JavaScript/API yang diblok guard legacy, atau ada di aplikasi sopir. Perlu info tim dev: di legacy dan di V2, foto/surat jalan/POD tampil di halaman mana?
- Halaman detail penugasan V2 (route) belum ditemukan.

### 7.5 Keputusan user (26 Nov 2026): asset tidak ikut migrasi

User: **"Asset tidak ikut migrasi."** File di folder `/assets/` legacy tidak dipindahkan ke V2. Itu mencakup dokumen aanwijzing, dokumen lelang tambahan, dokumen tambahan / upload dokumen, packing list, dan foto penanganan khusus.
- S1-1, S1-2, S1-3 → **sesuai keputusan (bukan bug)**, dicatat sebagai "tidak dimigrasi".
- Untuk data migrasi, cek lampiran/dokumen diganti menjadi: **V2 tetap bisa dibuka tanpa error walaupun file-nya tidak ada.**
- S1-4 (biaya tambahan) **tetap dicek**, karena ini data, bukan file (step 7).
- **Catatan (user 26 Nov):** letak biaya tambahan di V2 (detail order atau invoice) **belum diketahui user**. Dicatat sebagai pertanyaan terbuka untuk tim dev. Di step 7 dicari di detail invoice V2. Kalau tidak ketemu di halaman mana pun → BLOCKED (menunggu info tim dev), bukan bug.
- Menunggu konfirmasi: apakah foto muat/bongkar, surat jalan, POD termasuk "asset", dan apakah cetak PDF yang dibuat V2 dari data (misalnya PDF invoice) tetap dicek.

### 7.6 Foto muat/bongkar, surat jalan, POD (user 26 Nov: bukan asset → harus ikut migrasi) dan PDF

- User: PDF yang dibuat V2 (misalnya invoice) **dicek dengan cetak ulang**.
- **Legacy:** foto ada di popup "Lihat Detail Tracking" per tahapan (tombol DETAIL / DATA DETAIL di Lihat Data Tracking).
  - Laut: klik DETAIL memanggil `POST /home/ceklogin` dulu, lalu diblok guard, sehingga popup tidak terbuka.
  - Darat: tidak ada request dan popup tidak terbuka. Script `dropzone` dari `unpkg.com` diblok guard; kemungkinan karena itu JavaScript-nya gagal.
  - → **Perlu izin user**: POST `ceklogin` + request detail tracking (POST yang dipakai popup, belum diketahui sampai ceklogin dibuka), dan origin `https://unpkg.com`.
- **V2:** detail penugasan `/penugasan-tracking/<id>`, API `GET /api/penugasan-tracking/<id>/events` punya field `fotos`. Untuk 1 penugasan Laut Selesai (ORDL00001488) semua `fotos` kosong. Belum bisa disimpulkan sebelum sampel yang sama dibandingkan dengan legacy.
- Contoh penugasan legacy yang punya tahapan lengkap: Darat 1500 (20260109-20902), 1200 (20241205-45402, multidrop), 900 (20230927-01705, cek point 1–3); Laut 20261017-30201, 20260929-06503 (multidrop).

### 7.7 Hasil cek foto tracking (setelah izin user 26 Nov)

Izin guard yang ditambahkan (`.env`, legacy demo saja): `POST /home/ceklogin` (Laut), `POST /home/getdetailtracking` (Darat + Laut), origin `https://unpkg.com`. Yang diklik hanya tombol DETAIL / DATA DETAIL, tidak pernah EDIT.

| Sampel | Legacy | V2 | Hasil |
|---|---|---|---|
| Darat 20260109-20902, penugasan legacy 1500 (Armada 2) → V2 ORDD00002238, penugasan `6a611f4f…` | Selesai Bongkar 09/01/2026 14:02, Sampai Tujuan 14:01, Menuju Tujuan 14:01: **masing-masing 1 foto** (`/assets/FotoTracking/CAP…jpg`) | Semua tahapan ada, **waktu dan keterangan sama** (07:02 UTC = 14:02 WIB, "cek"), tetapi **`fotos` = [] di semua tahapan** | **Kandidat temuan S1-5: foto tracking tidak ikut migrasi** (data tahapan ikut) |
| Laut 20261017-30201 → V2 ORDL00001473 | Popup: data unit (no. kontainer TAKU0011201, segel), "Foto Unit: -" | `fotos` = [] | Sama (legacy juga tanpa foto). Contoh Laut yang punya foto dicari di step 2 |

**Catatan:** foto tracking legacy disimpan di folder `/assets/FotoTracking/`. Menurut user, asset tidak ikut migrasi, tetapi foto tracking seharusnya ikut. Perlu konfirmasi tim dev apakah foto ini memang sengaja dilewati bersama folder `/assets/`.

---

## 8. Step 2 (27 Nov 2026): daftar sampel

Dipilih otomatis dari extract list (tanpa akses server): `scripts/step2_pick_samples.py` → **`data/extracts/step2-sampel.csv`** (123 baris: nomor legacy, nomor V2, variasi yang diwakili, catatan).
Aturan: setiap nilai variasi diwakili 2 record per sistem; variasi yang hanya ada di satu sistem 3 record (kalau datanya cukup). Record legacy yang dibuat setelah 2 Nov 2026 dilewati (tidak ikut export).

| Menu | Darat | Laut |
|---|---|---|
| Order (termasuk biaya tambahan) | 20 | 21 |
| Lelang Spot Rate (termasuk penawaran & negosiasi) | 16 | 13 |
| Penugasan & Tracking | 10 | 18 |
| Invoice | 14 | 11 |
| **Total transaksi** | **60** | **63** |

Sampel khusus:
- #1 Order DARAT `20230927-28603` → `ORDD00001190`: MULTIPOINT (wajib, satu-satunya)
- #2 Order DARAT `20230626-00206` → `-`: TIDAK ADA DI V2 (cek 'hilang')
- #3 Order DARAT `20220819-09103` → `ORDD00000474`: jumlah armada 1000 (nilai ekstrem)
- #42 Lelang DARAT `-` → `FTL-MDR-03/301023`: nomor lelang kosong di legacy (satu-satunya)
- #48 Lelang DARAT `SMD/2023/151` → `-`: TIDAK ADA DI V2 (temuan lama: 565 lelang custom)
- #52 Lelang DARAT `SMD/2023/150` → `-`: TIDAK ADA DI V2 (temuan lama: 565 lelang custom)
- #67 Lelang DARAT `Normal/2026/Nov/27` → `-`: Draf V2 tanpa pasangan legacy (id tmp:…, temuan lama)
- #68 Lelang DARAT `MEL-DEMO/16-10-26/MDN` → `-`: Draf V2 tanpa pasangan legacy (id tmp:…, temuan lama)
- #69 Lelang LAUT `LAUTJAYA/2026/BJM` → `-`: Draf V2 tanpa pasangan legacy (id td:…, temuan lama)
- #70 Lelang LAUT `IKANJAYA/2026/SBY` → `-`: Draf V2 tanpa pasangan legacy (id td:…, temuan lama)
- #71 Penugasan DARAT `20260109-20902` → `ORDD00002238`: Contoh foto tracking legacy (penugasan legacy 1500), kandidat S1-5

Belum dipilih di step ini:
- **Master (±12 menu) dan Akun & Organisasi**: belum ada extract list-nya. Sampel dipilih di awal step 8 dengan aturan yang sama (Darat/Laut, aktif/nonaktif, dengan/tanpa foto, akun gabungan email sama), lalu dilaporkan dulu sebelum dicek. Perkiraan 50–60 record.
- **Penugasan Laut yang punya foto di legacy**: belum diketahui dari list. Dicari di step 6 dengan membuka popup DATA DETAIL beberapa penugasan Laut.
- Penawaran & negosiasi tidak dipilih terpisah. Dicek dari lelang sampel yang punya penawaran atau negosiasi.

Perkiraan total dengan master dan akun: **±175–185 record** (sesuai perkiraan 165–205).

---

## 9. Step 3 (27 Nov 2026): alat cek

Script: `tests/migration/variant-check.spec.ts` (jalankan: `VARIANT_MENU=order|lelang|penugasan|invoice npx playwright test --project=migration tests/migration/variant-check.spec.ts`; opsi `VARIANT_NO=1,2` dan `VARIANT_LIMIT=n`). Hasil: `data/extracts/variant-check-<menu>.json`.

Per sampel:
1. **List V2:** buka list, panel Filter, isi kolom (ID Order / No. Lelang / No. Invoice), Terapkan. Dicek dari respons API filter dan baris di layar. Filter hanya mengubah query GET list.
2. **Detail V2:** halaman terbuka tanpa respons API 4xx/5xx, tanpa error JavaScript, tanpa teks error ("Oops", "Terjadi kesalahan"), tanpa nilai rusak (`NaN`, `undefined`, `Invalid Date`, `[object Object]`, karakter rusak).
3. **Detail legacy:** halaman terbuka, teks disimpan.
4. **Perbandingan field:** order memakai aturan detail-compare yang sudah ada (23 field); lelang, penugasan, invoice dibuat di step masing-masing.

Hasil uji coba (1–2 sampel per menu): list dan detail terbuka di keempat menu (order ORDD00001190 & ORDL00000718, lelang FTL-MDR-03/301023, penugasan ORDD00002238, invoice ASFF/4200023).

Catatan:
- "Order Tidak Aktif" (`/order/riwayat-pembatalan`, order dibatalkan) tidak punya filter, tapi filter di list utama tetap menemukan order selesai.
- Unit test: 144 lolos, 1 gagal karena file lama `tests/discovery/rh22-legacy-invoice-pdf.discovery.spec.ts` (memakai `context.request`, dari sesi sebelumnya). File baru lolos aturan static scan. **Pembaruan 28 Nov:** file itu diperbaiki (unduh PDF lewat `fetch` di halaman yang dijaga guard, GET saja); unit test kini 145/145 lolos.

---

## 10. Step 4 (27 Nov 2026): hasil cek Order (41 sampel: Darat 20, Laut 21)

Data: `data/extracts/variant-check-order.json` (per sampel: list, detail V2, detail legacy, 23 field). Script sempat diperbaiki (tabel Data Barang V2 dibaca per sel; percobaan ulang 1x untuk detail/list), lalu dijalankan ulang.

### 10.1 Masuk dan bisa dibuka

| Cek | Hasil |
|---|---|
| Ada di V2 | 40/41. 1 tidak ada: Darat `20230626-00206` (legacy ID 987, Proses Order 2023). Sudah diketahui, diduga "order tanpa organisasi shipper", **belum dikonfirmasi tim dev** |
| Ketemu lewat Filter di list V2 | 40/40 |
| Detail V2 terbuka tanpa error | 40/40 (setelah percobaan ulang; lihat 10.3) |
| Detail legacy terbuka | 41/41 |
| MULTIPOINT ORDD00001190 | **Sesuai**: Muat 1–2 (Surabaya) dan Bongkar 1 (PT. Alam Sentosa, Surabaya) / Bongkar 2 (PT. Jayaindo Sentosa, Jakarta Pusat), sama dengan legacy |
| Jumlah armada 1000 (ORDD00000474) | Tampil normal; "Harga" V2 Rp 1.400.000.000 = harga satuan Rp 1.400.000 × 1000 (sesuai pola label "Harga") |

### 10.2 Isi field (V2 vs legacy)

Sama di semua sampel yang termuat: nomor order, tanggal buat, tanggal muat, jenis armada/kontainer, jumlah unit, kota/alamat asal-tujuan, penerima, PIC penerima, vendor (termasuk pemetaan nama), total harga Darat, kapal/voyage/closing/jadwal Laut, jumlah titik muat/bongkar.

Beda yang **sudah ada di temuan lama**:

| Beda | Darat | Laut | Temuan lama |
|---|---|---|---|
| Deskripsi Umum Barang tidak tampil | 17/19 | 14/21 | QC-050 B (QC-022) |
| Kemasan muatan tidak tampil | 10/15 | 15/19 | QC-050 C |
| Pengirim: Darat "-", Laut berisi nama PIC dan PIC Pengirim kosong | 19/19 | 21/21 | QC-050 D (QC-015) |
| Data Barang kosong total pada status Isi Data Muatan | 2 | 2 | QC-050 A |
| "Harga" V2 = harga satuan × jumlah (bukan harga satuan) | 9 | 6 | catatan label (blockers-and-questions) |
| Nomor lelang lama kosong untuk order custom (SMD/SMP/SNO) | 3 | – | temuan lama 555 order custom |

Beda **baru** (kandidat, perlu konfirmasi):

| # | Kandidat | Bukti |
|---|---|---|
| S4-1 | **Biaya tambahan tidak masuk total harga order V2 (Laut)**: legacy 20231006-06502 = 3 × Rp 6.535.000 + biaya tambahan Rp 340.000 = **Rp 19.945.000**; V2 ORDL00000224 = **Rp 19.605.000**, tidak ada baris biaya tambahan. Terkait S1-4 | variant-check-order.json #ORDL00000224 |
| S4-2 | **Data Barang kosong juga pada order berstatus Dibatalkan** (QC-050 A sebelumnya hanya Isi Data Muatan + 1 Ditolak): ORDD00002112 (legacy "Deskripsi"), ORDD00001500 (legacy "Beras") | variant-check-order.json |

### 10.3 Kestabilan staging (bukan data)

- Detail order V2 kadang tampil **"Gagal memuat"** padahal semua respons API 200 (run 1: ORDD00002293; run 2: ORDD00002373). Dibuka ulang → normal.
- Filter list kadang belum menampilkan hasil pada percobaan pertama (ORDD00002373); percobaan kedua ketemu.
- Dicatat sebagai **ENVIRONMENT** (bisa memengaruhi user saat go-live; usul dicek tim dev bila muncul di produksi).

---

## 11. Step 5 (27 Nov 2026): hasil cek Lelang Spot Rate + Penawaran/Negosiasi (29 sampel: Darat 16, Laut 13)

Data: `data/extracts/variant-check-lelang.json` (list/detail) dan `data/extracts/step5-lelang-compare.json` (field). Pembanding: `scripts/step5_compare_lelang.py`. Run pertama gagal mencari di list karena tombol "Filter" berubah label setelah filter aktif; script diperbaiki lalu dijalankan ulang.

### 11.1 Masuk dan bisa dibuka

| Cek | Hasil |
|---|---|
| Ada di V2 | 25/27 sampel legacy. 2 tidak ada: SMD/2023/150 dan SMD/2023/151 (lelang custom Darat, temuan lama 565) |
| Ketemu lewat Filter di list V2 | 25/25 (+ 4 draf V2 tanpa nomor: dilewati) |
| Detail V2 terbuka tanpa error | 29/29 (termasuk 4 draf V2) |
| Detail legacy terbuka | 25/25 |
| Lelang legacy tanpa nomor (ID 1081) | Masuk sebagai FTL-MDR-03/301023, terbuka normal |

### 11.2 Isi field (23 pasangan dibandingkan)

Sama di semua sampel: nomor lama, tanggal dibuat, buka/tutup, rencana mulai/akhir kirim, deskripsi barang, jenis armada/kontainer, kota & alamat asal/tujuan (termasuk multidrop/multipickup), PIC asal, pelabuhan asal/tujuan (Laut), daftar peserta (Laut memakai pemetaan nama vendor).

Status: legacy dan V2 memakai istilah berbeda (DITUTUP → SELESAI / AKTIF / TUTUP; BATAL → DIBATALKAN; DIBUKA → SEDANG_BUKA). Aturan status V2 belum final; dicatat sebagai info.

Beda yang sudah ada di temuan lama:
- Jumlah peserta kurang 1: Darat "2 dari 93" → "2 dari 92" (2 lelang), Laut "1 dari 20" → "1 dari 19". Pola sama dengan QC-006 (peserta non-transporter tidak dimigrasi); ternyata juga terjadi di Darat.
- Lelang custom Darat tidak dimigrasi (565); draf V2 tanpa pasangan legacy.

Kandidat baru (dicatat, belum dilaporkan):

| # | Kandidat | Darat | Laut | Contoh |
|---|---|---|---|---|
| S5-1 | **Shipper (pemilik lelang) tidak tampil** di detail lelang V2 | 12/12 | 11/11 | FTL-MDR-02/270525: legacy "PT. Manuva Distribusi Indonesia" — **QC-061, recheck 7 Des: FIXED 23/23** (beda nama Laut = gabung akun per email) |
| S5-2 | **Jumlah armada/kontainer V2 "-"**; nilai legacy hanya ada di Catatan Tambahan ("Volume pengiriman: 1") | 10/12 | 9/11 | FTL-MDR-02/270525: legacy Jumlah Kendaraan 1 — **QC-061, recheck 7 Des: masih bug** (API jumlahUnit null 23/23) |
| S5-3 | **Biaya termasuk**: Darat "Harga yang ditawarkan telah termasuk" tidak tampil di V2; Laut checklist **"Biaya Termasuk"** legacy (Krani, THC, LOLO, Freight Kapal, …) hilang, dan kolom "Biaya Termasuk" V2 berisi teks "Harga telah termasuk" | 6 dari 9 yang berisi | 11/11 | FCL-NRM-02/271026: legacy "Freight Kapal" → V2 "-" — **QC-061, recheck 7 Des: Darat FIXED 9/9; Laut checklist masih bug 11/11** (biayaTermasuk [], V2 menampilkan teks "telah termasuk") |
| S5-4 | **Tanggal Penawaran V2 = 20/11/2026 10:05** (waktu migrasi) untuk semua penawaran yang sudah diinput | semua | semua | FCL-NRM-03/271225 |
| S5-5 | **Jumlah penawaran tidak konsisten di V2**: header "0 dari 1 Vendor", padahal baris vendor berstatus "Input Penawaran" (legacy "1 dari 1, Telah Input Penawaran") | – | 1 | FCL-NRM-03/271225 (legacy MEL/27/12-BLI) |

Catatan: lampiran dokumen lelang / aanwijzing tidak dicek (asset tidak ikut migrasi, keputusan user 7.5).

---

## 12. Step 6 (27 Nov 2026): hasil cek Penugasan & Tracking (28 sampel: Darat 10, Laut 18; + 3 penugasan order ORDD00002627)

Script: `tests/migration/penugasan-check.spec.ts` → `data/extracts/penugasan-check.json` (+ `-extra.json`); pembanding `scripts/step6_compare_penugasan.py` → `data/extracts/step6-penugasan-compare.json`.
Legacy dicari lewat Filter list Penugasan Tracking (POST yang sudah disetujui), lalu "Lihat Data Tracking" dan popup DETAIL/DATA DETAIL (POST `getdetailtracking` yang disetujui). Tombol EDIT tidak pernah diklik.

### 12.1 Masuk dan bisa dibuka

| Cek | Hasil |
|---|---|
| Ketemu lewat Filter di list V2 | 28/28 |
| Detail V2 terbuka tanpa error | 28/28 |
| Legacy bisa dibuka untuk dibandingkan | 22/28. Tidak bisa: 3 Laut (order CANCEL / CANCEL_SHIPPED → legacy "Anda Tidak Memiliki Akses"), 2 Darat Dibatalkan (tidak muncul di list penugasan legacy), 1 Darat DIALIHKAN (riwayat armada lama; di legacy ada di "Detail Armada Dialihkan") |

### 12.2 Isi (V2 vs legacy)

- **Darat** (penugasan dengan tracking): **waktu setiap tahapan sama persis** (6/6, 1/1, 8/8, 12/12, 9/9), nopol dan sopir sama. Penugasan DIALIHKAN di V2 = riwayat armada lama (urutan 101/201), tanpa tracking; tracking ada di penugasan aktif (ORDD00002627: 9/9 cocok).
- **Laut**: tanggal stuffing / kapal berlayar / kapal sandar / rencana dooring **sama** di semua order yang bisa dibandingkan; nomor kontainer sama. Beberapa "beda" kontainer/tanggal stuffing karena legacy menampilkan semua unit per order, sedangkan V2 per penugasan (per unit); unit lain dari order yang sama ada di penugasan V2 lain.

### 12.3 Kandidat (dicatat)

| # | Kandidat | Bukti |
|---|---|---|
| **S1-5 (dikonfirmasi lebih luas)** | **Foto tracking tidak ada di V2.** Semua 28 penugasan V2 yang dicek punya `fotos` = 0. Legacy punya foto di **5 penugasan Darat** (1–8 foto) dan **7 penugasan Laut** (1–2 foto) dari sampel | ORDD00002238 (7 → 0), ORDD00002655 (8 → 0), ORDD00002660 (8 → 0), ORDD00002627 (7 → 0), ORDL00000908 (2 → 0), ORDL00001321 (2 → 0), ORDL00001435 (2 → 0) |
| S6-1 | **Riwayat "Kendala" Darat tidak ada di daftar tahapan V2** (legacy: 1 kendala di ORDD00002238, 4 kendala di ORDD00002627, masing-masing dengan foto). Mungkin disimpan di tempat lain di V2; perlu dicek tim dev | penugasan-check.json |

Catatan: status V2 untuk order Laut yang dibatalkan setelah berangkat (legacy CANCEL_SHIPPED) tetap tampil sebagai status tracking terakhir (mis. KAPAL_BERLAYAR, ORDL00000451) — info, aturan status V2 belum final.

## 13. Step 7 — Invoice (27 Nov 2026)

Script: `tests/migration/invoice-check.spec.ts` (GET list saja, **tanpa** klik Lihat/Download Invoice), pembanding `scripts/step7_compare_invoice.py` → `data/extracts/step7-invoice-compare.json`. Nilai legacy diambil dari hasil RH-22 (`rh22-cek-invoice-migrasi.csv`, isi PDF legacy); PDF legacy aslinya sudah tidak ada di /tmp.

Cara buka di V2 (admin): menu **Manajemen Invoice** `/monitoring-invoice` → Filter No. Invoice / ID Order → Terapkan. **Tidak ada halaman detail invoice**; menu Aksi berisi *Lihat Invoice* (buka PDF yang dibuat server, GET `/view`), *Download Invoice*, *Tandai Lunas*, *Hapus*. Jadi "detail" invoice = baris list + PDF. Catatan: admin sekarang punya menu invoice (temuan lama RH-21 mencatat admin tidak punya menu) — info.

### 13.1 Hasil (25 sampel: Darat 14, Laut 11)

| Cek | Hasil |
|---|---|
| Ketemu di list V2 (filter No. Invoice dan ID Order) | **25/25** (tanpa error API / error halaman) |
| Nomor, ID order, shipper | 25/25 sama |
| Total sama dengan PDF legacy | **9/9** yang PDF legacy-nya cocok (termasuk 5 rumus lama PPh ditambah) |
| Total tidak bisa diverifikasi | 8 tidak ada PDF / PDF bernomor lain; 8 "PDF tertimpa" (lihat bawah) |
| Total V2 tidak berubah sejak RH-22 (25 Nov) | 25/25 |

"PDF tertimpa": legacy menyimpan PDF dengan nama file yang sama untuk dua invoice di order yang sama, jadi PDF yang tersisa milik invoice lain. Tiga di antaranya terbukti cocok dengan invoice pasangannya di V2: ASFF/4200023 → nilai PDF = "ASFF/4200023 (D288)" Rp 14.386.088; YV256 → "YV256 (L430)" Rp 2.375.000; 123456 (L443) → "123456 (L444)" Rp 360.000. Sisanya (IKINVC20250317A, INV. 12/12/12, INV/11/2025/0001, 534523523532 (L503), 001/V/24/B/BO) tetap tidak bisa diverifikasi = temuan lama QC-053.

Nomor kembar: V2 memberi akhiran `(D<id>)` / `(L<id>)` pada nomor invoice yang sama di legacy — dua-duanya masuk.

Tanggal invoice/jatuh tempo: tidak ada pembanding legacy (tanggal di CSV RH-22 ternyata tanggal V2 dalam UTC) → tidak dinilai.

### 13.2 Biaya tambahan (S1-4 / S4-1)

- Bila legacy membuat **Invoice Biaya Tambahan**, V2 memuatnya sebagai **invoice tersendiri** di order yang sama (contoh: IKINVCTMBHN20250317B Rp 1.100.010, 001/V/24/B/BO/ADDCOST Rp 1.350.000, INV. 12/12/12 (D365) Rp 12.000).
- Order dengan biaya tambahan tetapi **tanpa invoice** di legacy: ORDL00000224 (legacy 20231006-06502, biaya Rp 340.000; halaman invoice legacy "Tidak Ada Dokumen Tersedia") dan ORDL00001467 (20260928-27702, Rp 450.000, masih Kapal Berlayar) → di V2 tidak ada invoice, dan biaya tambahannya juga tidak tampil di detail order. **Biaya tambahan di tingkat order tidak terlihat di halaman V2 mana pun** → S1-4 tetap pertanyaan terbuka untuk tim dev (bukan bug sampai ada info).

### 13.3 PDF (cetak ulang) — BLOCKED (lingkungan staging)

Izin user 27 Nov ("oke jalankan dulu"). Script `tests/migration/invoice-pdf.spec.ts`: filter ID Order → Aksi → **Lihat Invoice** saja (Download/Tandai Lunas/Hapus tidak disentuh). Hasil `data/extracts/invoice-pdf.json`.

- **25/25 gagal**: toast "Gagal membuka invoice", `GET /api/invoices/<id>/view` → **HTTP 500** `Failed to launch the browser process: Code: 127 … chrome: error while loading shared libraries: libnspr4.so: cannot open shared object file`.
- Penyebab: server staging tidak bisa menjalankan Chrome (puppeteer) untuk membuat PDF — library sistem `libnspr4.so` tidak terpasang. Masalah lingkungan server, bukan data migrasi; sama dengan temuan lama QC-046.
- Isi PDF V2 belum bisa dicek. Perlu diulang setelah tim dev memasang dependensi Chrome di server staging.

## 14. Step 8 — Master + Akun & Organisasi (27 Nov 2026)

### 14.1 Persiapan

- Izin user 27 Nov ("boleh"): 25 POST list legacy demo (pencarian tabel master/akun) ditambahkan ke `READ_POST_EXCEPTIONS` (cadangan `.env` di /tmp/env.bak.step8).
- Ekstrak legacy: `tests/discovery/step8-legacy-extract.discovery.spec.ts` (limit list dinaikkan ke 400; limit 1000+ membuat list sopir Darat gagal) → `step8-legacy-{darat,laut}.json`.
- Ekstrak V2 (GET dalam browser, lewat guard): `tests/discovery/step8-v2-extract.discovery.spec.ts` → `step8-v2.json`.
- Gambaran awal: `scripts/step8_overview.py` → `step8-overview.json`. Sampel: `scripts/step8_pick_samples.py` → `step8-sampel.csv` (85 baris).

### 14.2 Gambaran awal jumlah (belum final, dicek ulang di step 8)

| Data | Legacy | V2 | Belum ketemu di V2 |
|---|---|---|---|
| Transporter (email; D+L sama email = 1 akun) | 265 (240 email unik) | 231 | 9 email |
| Shipper (email di /api/users) | 290 (263 unik) | 325 user | 9 email |
| Sub user admin | 35 (31 unik) | 31 | 1 (fitri.rahmawati19984@gmail.com) |
| Sub user shipper/transporter | 63 | tidak ada di /api/users; per organisasi | dicek per sampel |
| Sopir Darat | 221 (semua transporter) | admin: **0** (`/api/sopirs` kosong); transporter uji: 60 | admin V2 tidak bisa melihat sopir |
| Armada Darat | 200 | admin: **0**; transporter uji: 30 | sama |
| Consignee Darat | 29 | 32 | 0 |
| Kemasan D+L | 45 (25 unik) | 25 | 1: **KARUNG** (legacy ID 19 Darat & Laut) |
| Pelabuhan Laut | 64 | 64 | 0 |
| Pelayaran Laut | 24 | 16 | **8 aktif**: MERATUS, CTP Line, ICON Line, BJL, LIGITA JAYA, LKA, NCL, MMM |
| Jenis kontainer Laut | 14 | 14 | 0 |
| Bank D+L | 21 (16 unik) | 14 | 2: **Danamon, Sinarmas** |
| Barang (jenis muatan) | D 794 + L 669 = 1.463 | 1.463 (D 794, L 669) | 0 |

Catatan: foto sopir/SIM/KTP dan foto STNK/kendaraan di V2 kosong semua (60 sopir, 30 armada) — sesuai keputusan "asset tidak ikut migrasi".

### 14.3 Daftar sampel (disetujui user 27 Nov "lanjutkan")

Transporter 17 + 9 belum ketemu; Shipper 16 + 9 belum ketemu; Sub user 8; Sopir 6; Armada 4; Barang 4; Consignee 2; banding penuh 10 list kecil. Rincian di `step8-sampel.csv`.

### 14.4 Hasil (script `tests/migration/master-check.spec.ts` → `master-check.json`; banding penuh `scripts/step8_compare.py` → `step8-compare.json`)

Catatan cara buka V2: filter list baru jalan setelah **Enter**. Transporter: Aksi → Detail (`/manajemen-vendor/<id>`). Sub user: "Lihat detail". Sopir/armada (transporter): link Detail. Barang, consignee, kemasan, pelabuhan, pelayaran, bank: hanya Edit/Hapus (tidak diklik) → cek = baris tampil di list. Jenis Armada & Jenis Kontainer = tab di **Master Unit**. Master Bank hanya bisa dibuka lewat URL `/master/bank` (tidak ada di sidebar).

| Menu | Masuk (list) | Terbuka (detail) | Isi vs legacy (banding penuh) |
|---|---|---|---|
| Transporter | 17/17 sampel; 231/240 email | 17/17 | 231 dibandingkan: status sesuai aturan (1→AKTIF, 0→MENUNGGU, 99→TIDAK_AKTIF); alias kosong 5, WA kosong 4, nama "-" diganti 3; 3 akun gabungan D+L status beda (V2 pilih salah satu) |
| Shipper | 254/263 email (user); organisasi aktif semua ada di "Bertindak untuk" | (tidak ada halaman detail shipper untuk admin) | status sesuai (1→ACTIVE, 0/99→INACTIVE); shipper nonaktif tidak muncul di "Bertindak untuk" |
| Sub user admin | 30/31 | dibuka | 2 nama/bagian beda karena email sama di D dan L (V2 ambil satu) |
| Sub user shipper/transp. | org yang bisa diakses: shipper uji 3/3, transporter uji 5/5 | Hasbulla terbuka; staff transporter: "Lihat detail" tidak pindah halaman (info) | 5 sampel org lain **BLOCKED** (tidak ada akses tanpa "Bertindak untuk") |
| Sopir (transporter uji) | 6/6 | 6/6 | 23 dibandingkan: nama, WA, status sama; **nomor SIM hilang 5**; kode akses kosong (QC-051) |
| Armada (transporter uji) | 4/4; 30/30 | 4/4 | jenis & status sama 30/30; foto kosong (asset) |
| Barang | 4/4 | – | jumlah per shipper sama (1.463 = 794 D + 669 L) |
| Consignee | 2/2; 29/29 | – | nama, PIC, telp, status sama 29/29 |
| Pelabuhan | 64/64 | – | nama, UN code, kota sama |
| Kemasan | 24/25 | – | KARUNG hilang |
| Pelayaran | 16/24 | – | 8 hilang; 16 semuanya Tidak Aktif (legacy Aktif) |
| Jenis kontainer | 14/14 | tab Master Unit | semua Tidak Aktif, dimensi 0 (QC-038) |
| Jenis armada | 16/17 (Trintin hilang) | tab Master Unit hanya menampilkan **1 data (QATEST CDD Box, data uji QA)** | dimensi hilang semua (QC-044) |
| Bank | 14/16 | URL saja | Danamon, Sinarmas hilang; 13/14 Tidak Aktif (legacy Aktif). BCA Aktif = perubahan uji QA 26 Nov yang belum dikembalikan (qa-master-changes.json) |
| Master Sopir / Master Unit (admin) | **"Tidak ada data"** | – | admin tidak melihat sopir/armada transporter mana pun (`/api/sopirs/vendors`, `/api/armadas/vendors` kosong), padahal transporter uji punya 60 sopir & 30 armada |
| Waktu perjalanan | 1 data | – | tidak ada pembanding legacy |

### 14.5 Kandidat temuan baru (dicatat, belum dilaporkan ke dev)

| # | Temuan | Bukti |
|---|---|---|
| S8-1 | **Akun transporter dengan nama perusahaan sama tetapi email beda digabung jadi satu** (aturan seharusnya gabung per email): 7 akun legacy tidak ada di V2. Contoh REGIS BIDDER: yang aktif (registrasibidder@yopmail.com) hilang, yang tersisa justru MENUNGGU (testing_bidder@). Ditambah 2 akun Laut status menunggu tidak ada sama sekali (PT. Sajak Baru, PT. Gerhana Bahtera) | step8-compare.json Transporter |
| S8-2 | **8 shipper yang emailnya juga dipakai akun transporter** di legacy: organisasinya ada di V2, tetapi tidak punya user login shipper (email jadi milik vendor). Terkait QC-048. PT Maersk Kencana (Laut, menunggu) tidak ada sama sekali | step8-compare.json Shipper |
| S8-3 | **Master Sopir & Master Unit admin kosong** ("Tidak ada data") | master-check.json #85, step8-ui-probe.json |
| S8-4 | **Data master aktif di legacy jadi Tidak Aktif di V2**: Pelayaran 16/16, Bank 13/14, Jenis kontainer 14/14 (QC-038 sudah ada untuk kontainer) | step8-compare.json |
| S8-5 | **Record master hilang**: Pelayaran 8 aktif (MERATUS, CTP Line, ICON Line, BJL, LIGITA JAYA, LKA, NCL, MMM), Bank Danamon & Sinarmas, Kemasan KARUNG, Jenis armada Trintin, Sub user admin Laras (fitri.rahmawati19984@gmail.com) | step8-overview.json |
| S8-6 | **Jenis Armada hasil migrasi tidak tampil di tab Master Unit > Jenis Armada** (hanya 1 data uji QA); 16 jenis armada migrasi hanya ada di API/pilihan transporter; dimensi hilang (QC-044) | step8-unit-tabs.json |
| S8-7 | **Sopir: 29 sopir di V2 (transporter uji) yang ID legacy-nya tidak ada lagi di list legacy** (kemungkinan sudah dihapus di legacy) masuk sebagai Aktif; nomor SIM hilang di 5 sopir | step8-compare.json Sopir |
| S8-8 | Transporter: alias kosong (5) dan No. WhatsApp kosong (4) di V2 padahal ada di legacy | step8-compare.json |

## 15. Step 9 — Menu tanpa data migrasi langsung (27 Nov 2026)

Script `tests/migration/menu-open-check.spec.ts` (semua link sidebar per role, hanya navigasi) → `menu-open-check.json`; tanggal order `tests/discovery/step9-order-dates.discovery.spec.ts`.

### 15.1 Terbuka

32 halaman dibuka (admin 16, shipper 12, transporter 5 — termasuk Beranda): Monitoring, Riwayat monitoring, Tracking & Location, Progres Pengiriman, Cari Penawaran, Dashboard Operasional / Distribusi & Muatan / Lelang, Live Bidding spot & kontrak, Daftar Lelang Kontrak, Pengaturan Sistem / Notifikasi / Preferensi Notifikasi, Pusat Notifikasi transporter.
**Semua terbuka: 0 error API, 0 error halaman, 0 nilai rusak (undefined/NaN/Invalid Date).** (`/copyright` = tautan atribusi peta OpenStreetMap, bukan menu.)
Kosong (wajar, tidak ada data migrasi): daftar keterlambatan Dashboard Operasional, Riwayat kasus monitoring, Lelang Kontrak (0 — sesuai: legacy tidak punya lelang kontrak).

### 15.2 Angka masuk akal?

| Angka | Dashboard | Pembanding | Hasil |
|---|---|---|---|
| Total order Nov 2026 (admin) | 7 (FTL 6, FCL 1) | order dibuat Nov = 7 (4 migrasi + 3 uji QA setelah 25 Nov) | SAMA |
| Total order Okt 2026 (admin) | 34 | order dibuat Okt di list = 28 | **BEDA 6** — dashboard mungkin memakai tanggal lain (mis. tanggal muat); list tidak memuat tanggal itu → tanya dev |
| Shipper uji | Nov 5 / Okt 17 | – | tidak dibandingkan |
| Tracking & Location | daftar order aktif yang bisa dilacak (nopol) | – | terisi |

### 15.3 Kandidat

| # | Temuan | Bukti |
|---|---|---|
| S9-1 | Dashboard Operasional: total order Oktober 2026 = 34, sedangkan order dengan tanggal dibuat Oktober = 28 (November cocok 7 = 7). Perlu konfirmasi dev tanggal apa yang dipakai | menu-open-check.json, step9-order-dates.json |
