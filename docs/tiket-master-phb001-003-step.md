# Tiket Master PHB001–PHB003 — Langkah Detail (siap kirim)

Disusun 5 Des 2026 dari `tiket-developer.md`. Lingkungan: V2 staging `https://phbid-staging.prahu-hub.com`.
Data uji memakai awalan `QATEST` dan dihapus lagi setelah selesai.

| ID | Master | Judul singkat | Tingkat | Status |
|---|---|---|---|---|
| QC-075 | Wilayah | Edit Provinsi/Kota yang dipakai: semua kolom bisa diubah + konfirmasi | Sedang (CR) | Belum dikirim |
| QC-067 | Wilayah | Paging Master Kota: ada kota dobel & hilang | Sedang | Belum dikirim |
| QC-068 | Semua | Belum sama dengan legacy (Export, Status di Tambah, kolom Logo, jumlah tampil) | Sedang | Belum dikirim |
| QC-077 | Kemasan | Kunci nama hanya di layar; "dipakai" hanya hitung Master Barang | Sedang | **Ditutup 7 Des** (tidak ada dampak, sama dengan legacy) |
| QC-070 | Wilayah | Provinsi Tidak Aktif muncul di Tambah Kota | Rendah | **Sudah diajukan 4 Des** |
| QC-083 | Wilayah | Urutan Kota/Kab. membedakan huruf besar/kecil | Rendah | Belum dikirim |
| QC-069 | Pelayaran | Logo wajib di Edit, logo 16 pelayaran migrasi kosong | Rendah | Belum dikirim |
| QC-079 | Pelayaran | Logo tepat 4 MB lolos di layar, ditolak server | Rendah | **Recheck 7 Des: FIXED** (tepat 4 MB → 201) |
| QC-084 | Kemasan/Pelayaran | Import: baris kosong dibuang diam-diam, file salah tanpa pesan, template tanpa logo | Rendah | Belum dikirim |
| QC-071 | Semua | Halaman Riwayat master bisa dibuka shipper lewat URL | Rendah | **Recheck 10 Des: FIXED, CLOSED oleh user 10 Des** (shipper dialihkan, API 403) |
| QC-076 | Pelayaran | Konfirmasi PO: ubah nama/nonaktif pelayaran yang dipakai | Konfirmasi | **Ditutup 7 Des** (perilaku V2 diterima) |

---

## QC-075 — Edit Provinsi/Kota yang sudah dipakai: semua kolom bisa diubah + konfirmasi saat Simpan

**Akun:** admin platform, shipper · **Jenis:** Change Request (keputusan PO + developer 4 Des 2026) · **Tingkat:** Sedang

### Aturan yang diminta (hanya Provinsi & Kota)
1. Provinsi yang sudah punya kota **tetap bisa diedit**.
2. Klik **Edit** → pop-up Edit langsung terbuka, **semua kolom aktif** (Provinsi: Nama, Status; Kota: Nama, Provinsi, Status). Status Tidak Aktif boleh.
3. Klik **Simpan** → **jika master sudah dipakai**, tampil pop-up:
   > **Apakah Anda yakin ingin mengubah master data ini?**
   > Master data ini sudah digunakan. Perubahan yang Anda lakukan akan diterapkan pada seluruh data yang menggunakan master data ini.

   Jika belum dipakai → langsung tersimpan tanpa pop-up.
4. Berlaku juga untuk Kota yang dipakai di lelang/order.
5. Jika nama diubah, **semua data yang memakai ikut menampilkan nama baru**, termasuk transaksi lama (order selesai, invoice, PDF).
6. Tidak berubah: master yang dipakai tetap **tidak bisa dihapus** (QC-073). Kemasan & Pelayaran tidak ikut aturan ini.

### Langkah
**A. Siapkan data (admin)**
1. Login admin › **Master Wilayah** › **Master Provinsi** › **+ Tambah Provinsi** › isi `QATEST Prov` › **Simpan**.
2. **Master Kota** › **+ Tambah Kota** › Pilih Provinsi `QATEST Prov` › isi `QATEST Kota Asal` › **Tambah Baris Input** › `QATEST Kota Tujuan` › **Simpan**.
3. **Master Provinsi** › **+ Tambah Provinsi** › `QATEST ProvKontrol` › **Simpan** (tanpa kota, sebagai pembanding).
4. Login shipper › **Lelang Spot Rate** › **Buat Lelang** › kota asal `QATEST Kota Asal`, kota tujuan `QATEST Kota Tujuan` › lengkapi › **Simpan**.
   Setelah lelang selesai, buat order dari lelang tersebut.

**B. Provinsi yang punya kota**
5. Admin › **Master Provinsi** › **Filter** `QATEST Prov` › **Terapkan** › ikon pensil (**Edit Data**).
6. Cek: pop-up langsung terbuka, kolom **Nama** dan **Status** aktif.
7. Ubah nama jadi `QATEST Prov Ubah` › **Simpan** → cek pop-up konfirmasi (teks sesuai aturan 3) › klik **Batal** → data tidak berubah.
8. Ulangi langkah 7, klik **Ya/Simpan** → tersimpan.
9. **Master Kota** › Filter `QATEST Kota` › kolom Provinsi tampil `QATEST Prov Ubah`.
10. Edit `QATEST Prov Ubah` › Status **Tidak Aktif** › **Simpan** › konfirmasi → tersimpan. Kembalikan ke **Aktif**.

**C. Kota yang dipakai lelang & order**
11. **Master Kota** › Edit `QATEST Kota Asal` › cek kolom **Nama**, **Provinsi**, **Status** aktif.
12. Ubah nama jadi `QATEST Kota Asal Ubah` › **Simpan** → pop-up konfirmasi › **Ya/Simpan** → tersimpan.
13. Shipper › buka detail lelang dan detail order dari langkah 4 → kota asal tampil `QATEST Kota Asal Ubah`. Cek juga daftar order, tracking, invoice/PDF bila ada.
14. Admin › Edit `QATEST Kota Asal Ubah` › Provinsi ganti ke `QATEST ProvKontrol` › **Simpan** › konfirmasi → tersimpan; detail order ikut berubah.

**D. Pembanding (master belum dipakai)**
15. Tambah provinsi baru `QATEST ProvBaru` (tanpa kota) › Edit › ubah nama › **Simpan** → tersimpan **tanpa** pop-up konfirmasi.

**E. Bersihkan:** batalkan lelang/order uji bila memungkinkan, hapus kota lalu provinsi `QATEST…`.

### Hasil yang diharapkan
Sesuai aturan 1–6.

### Hasil sebenarnya (uji 2–3 Des 2026, sebelum aturan baru)
- Provinsi punya kota → ubah **nama** → `PATCH /api/provinces/<id>` **409** "Provinsi sudah digunakan pada Master Kota. Hanya status yang dapat diubah." ❌
- Provinsi punya kota → ubah **status** → 200 ✅, tetapi **tanpa** pop-up konfirmasi ❌
- Kota dipakai lelang/order → ubah nama → 200 **tanpa** pop-up konfirmasi ❌
- Setelah nama kota diubah, detail lelang/order **masih menampilkan nama lama** ❌
- Ubah Provinsi pada kota yang dipakai: belum diuji.

Catatan: aturan ini sengaja berbeda dari legacy (legacy mengunci nama provinsi/kota yang sudah dipakai). Perbaikan server 3 Des yang menolak ganti nama (409) perlu dibalik.

---

## QC-067 — Master Kota: paging tidak stabil, ada kota tampil dua kali dan ada yang tidak pernah tampil

**Akun:** admin platform · **Tingkat:** Sedang

> Masalah ini sulit dilihat di layar karena kota yang dobel/hilang jatuh di batas halaman dan bisa berganti. Pengecekan lewat **Network/API**.

### Langkah
1. Login admin di V2 staging. Buka DevTools (F12) › tab **Network**.
2. **Master Wilayah** › **Master Kota** (`/master/kota`). Pastikan tidak ada filter aktif dan jangan klik judul kolom.
3. Ubah **Tampilkan [20] data** menjadi **100**.
4. Klik halaman **1** sampai halaman terakhir satu per satu. Di Network muncul `GET /api/city?page=1&limit=100` … `page=6`.
5. Klik tiap request › tab **Response** › catat `meta.totalData` serta semua `data[].id` dan `data[].name` dari semua halaman (gabungkan di Excel, satu baris per kota).
6. Hitung jumlah `id` unik dan bandingkan dengan `meta.totalData`. Cari `id` yang muncul dua kali.
7. Untuk mencari kota yang tidak pernah muncul, bandingkan dengan `GET /api/city?limit=1000` (semua kota dalam satu respons).
8. Cek salah satu kota yang hilang di layar: **Filter** › ketik namanya › **Terapkan** → kota ditemukan (datanya ada).

### Hasil yang diharapkan
Gabungan semua halaman berisi setiap kota **tepat satu kali** (jumlah `id` unik = `meta.totalData`).

### Hasil sebenarnya
| Tanggal | Total | Unik | Muncul 2 kali | Tidak pernah muncul |
|---|---|---|---|---|
| 30 Nov 2026 | 515 | 513 | `Kab. Kolaka`, `Kota Batu` | `Kab. Kolaka Utara`, `Kab. Banyuwangi` |
| 3 Des 2026 (2× berturut-turut) | 518 | 517 | `Kab. Konawe` (hal. 1 & 2) | `Kab. Konawe Kepulauan` |

Baris yang dobel adalah data yang sama persis (id sama), bukan dua kota bernama sama.

### Dugaan penyebab
List diurutkan dari `createdAt` terbaru. Kota hasil migrasi dibuat hampir bersamaan (518 kota hanya punya 173 nilai `createdAt` berbeda).
`Kab. Konawe`, `Kab. Konawe Selatan`, `Kab. Konawe Kepulauan` sama-sama `2026-11-20T03:01:38.036Z` dan jatuh di batas halaman 1/2, sehingga urutannya bisa berbeda tiap query.
**Usul:** tambahkan urutan kedua yang unik, misalnya `ORDER BY createdAt DESC, id`.

---

## QC-068 — Master Provinsi/Kota/Kemasan/Pelayaran belum sama dengan legacy (spesifikasi "duplikat")

**Akun:** admin V2; admin legacy Darat & Laut · **Tingkat:** Sedang

### Langkah
Buka dua tab: legacy (login admin) dan V2 staging (login admin).

**1. Tombol Export (Provinsi & Kota)**
1. Legacy Darat › **MASTER** › **Provinsi** (`/adminprahu/masterprovinsi`): di atas tabel ada **Filter**, **Tambah Provinsi**, dan **Export Data Provinsi**.
2. Legacy Darat › **MASTER** › **Kota** (`/adminprahu/masterkota`): ada **Export Data Kota**.
3. V2 › **Master Wilayah** › **Master Provinsi** dan **Master Kota**: hanya ada **+ Tambah …**, **Filter**, **Riwayat**.

**2. Kolom Status di form Tambah**
4. Legacy Darat › Provinsi › **Tambah Provinsi**: kolom **Nama Provinsi** + **Status** (terisi "Aktif").
5. Legacy Darat › Kota › **Tambah Kota**: **Nama Kota**, **Nama Provinsi**, **Status** (terisi "Aktif").
6. Legacy Laut › **MASTER** › **Kemasan** › **Tambah Kemasan**: **Nama Kemasan** + **Status** ("Pilih Status").
7. Legacy Laut › **MASTER** › **Pelayaran** › **Tambah Pelayaran**: **Nama Pelayaran \***, **Logo Pelayaran \***, **Status**.
8. V2 › buka **+ Tambah Provinsi**, **+ Tambah Kota**, **+ Tambah Kemasan**, **+ Tambah Pelayaran**: tidak ada kolom Status di keempat form.

**3. Kolom Logo di list Pelayaran**
9. Legacy Laut › **MASTER** › **Pelayaran** (`/adminprahu/pelayaran`): kolom No, Nama Pelayaran, **Logo Pelayaran** (gambar tampil), Status, Aksi.
10. V2 › **Master Operasional** › **Master Pelayaran**: kolom No, Nama Pelayaran, Status, Aksi.

**4. Pilihan jumlah tampil**
11. Legacy: buka dropdown **Menampilkan [20] Data**. V2: buka dropdown **Tampilkan [20] data**. Bandingkan pilihannya.

### Hasil yang diharapkan
Tampilan dan fungsi sama dengan legacy.

### Hasil sebenarnya (dicek ulang 3 Des 2026)
| No | Bagian | Legacy | V2 |
|---|---|---|---|
| 1 | Export di Master Provinsi & Kota | "Export Data Provinsi", "Export Data Kota" | tidak ada |
| 2 | Kolom Status di form Tambah | ada di keempat master | tidak ada (selalu tersimpan Aktif) |
| 3 | Kolom Logo di list Pelayaran | ada | tidak ada |
| 4 | Pilihan jumlah tampil | 20 / 30 / 50 / 100 | 10 / 20 / 50 / 100 |

Tidak termasuk tiket: format logo `.bmp` (tidak perlu di V2), dan fitur tambahan V2 (Import, Download Template, Riwayat, sort kolom).

---

## QC-077 — Kemasan: kunci nama hanya di sisi layar; "dipakai" hanya menghitung Master Barang

**Akun:** admin platform; shipper · **Tingkat:** Sedang (bisa naik ke Tinggi bila kemasan tersebut ternyata bisa dihapus)

### Langkah
**A. Kemasan migrasi yang dipakai di legacy (jangan simpan apa pun)**
1. Legacy Darat (admin) › **MASTER** › **Kemasan** › Filter `KARDUS` › ikon edit. Di Network: `POST /adminprahu/kemasancek` → "Data sudah digunakan pada order pesanan"; kolom **Nama Kemasan** terkunci. Klik **Batal**.
2. V2 (admin) › **Master Operasional** › **Master Kemasan** › Filter `KARDUS` › ikon pensil. Perhatikan: pop-up "Kemasan sudah digunakan" **tidak muncul** dan kolom **Nama** bisa diketik. Klik **Batal**.
3. DevTools › Network › `GET /api/kemasans/<id KARDUS>` → lihat `inUse` dan `usedIn`.
4. Ulangi langkah 2–3 untuk `SAK`, `PALLET`, `BALL`. Pembanding: `KARTON` (dipakai Barang di V2) → pop-up "Kemasan sudah digunakan… Hanya status yang dapat diubah" muncul.

**B. Kemasan baru yang dipakai Barang**
5. Admin › **Master Kemasan** › **+ Tambah Kemasan** › `QATEST Kemasan` › **Simpan**.
6. Shipper › **Master Barang** › **Tambah Barang** › isi Kode SKU, Nama Barang, **Kemasan** `QATEST Kemasan`, Berat/Panjang/Lebar/Tinggi › **Simpan**.
7. Admin › Edit `QATEST Kemasan` → pop-up "Kemasan sudah digunakan…" › **Lanjutkan** › ubah Status › **Simpan**. Lihat body `PATCH /api/kemasans/<id>` di Network.
8. **Untuk developer:** kirim `PATCH /api/kemasans/<id>` dengan field `name` diubah → cek apakah server menolak.
9. Bersihkan: hapus barang uji (shipper), lalu kemasan `QATEST Kemasan` (admin).

### Hasil yang diharapkan
Seperti legacy:
- Kemasan dianggap **dipakai** bila sudah dipakai **order**, bukan hanya Master Barang.
- Kemasan dipakai → nama dikunci (juga di **server**), status tetap bisa diubah, hapus ditolak.

### Hasil sebenarnya
- Body PATCH dari layar hanya `{"status":"true"}`. Nama terkunci karena layar tidak mengirim `name`. Penolakan di server untuk PATCH yang membawa `name` belum terlihat (perlu dicek developer, langkah 8).
- `usedIn` hanya berisi `["Barang"]`.
- Legacy Darat menandai **22 dari 23** kemasan sebagai dipakai. Di V2, **11** di antaranya `inUse=false` (nama bisa diubah, kemungkinan bisa dihapus):
  `SAK`, `LEMBAR`, `CBM`, `PALLET`, `KARDUS`, `BALL`, `JERIGEN`, `RAK`, `BOTOL`, `Yogs`, `pol`.
  Contoh KARDUS di V2: `inUse: false, usedIn: []`, form Edit terbuka dengan nama bisa diketik.
- Sudah benar: kemasan yang dipakai Barang ditolak saat dihapus (409 `IN_USE`).

---

## QC-070 — Provinsi Tidak Aktif masih bisa dipilih di form Tambah Kota  *(sudah diajukan 4 Des 2026)*

**Akun:** admin platform · **Tingkat:** Rendah

### Langkah
**A. Siapkan data**
1. Login admin › **Master Wilayah** › **Master Provinsi** › **+ Tambah Provinsi** › `QATEST Prov Aktif` › **Tambah Baris Input** › `QATEST Prov Nonaktif` › **Simpan**.
2. **Filter** `QATEST Prov` › **Terapkan** › Edit `QATEST Prov Nonaktif` › Status **Tidak Aktif** › **Simpan**.

**B. Provinsi Tidak Aktif tanpa kota**
3. **Master Kota** › **+ Tambah Kota** › dropdown **Pilih Provinsi** › ketik `QATEST Prov`.
4. Cek apakah `QATEST Prov Nonaktif` muncul. `QATEST Prov Aktif` harus tetap muncul. Klik **Batal**.

**C. Provinsi yang punya kota, lalu dinonaktifkan**
5. **+ Tambah Kota** › provinsi `QATEST Prov Aktif` › `QATEST Kota A`, `QATEST Kota B` › **Simpan**.
6. **Master Provinsi** › Edit `QATEST Prov Aktif` › Status **Tidak Aktif** › **Simpan** (konfirmasi bila muncul).
7. **Master Kota** › Filter `QATEST Kota` → kedua kota tetap **Aktif**.
8. **+ Tambah Kota** › Pilih Provinsi › ketik `QATEST Prov` → `QATEST Prov Aktif` **tidak boleh muncul**. **Batal**.
9. Edit `QATEST Kota A` → kolom Provinsi tetap terisi `QATEST Prov Aktif`. **Batal**.
10. Aktifkan lagi `QATEST Prov Aktif` → ulangi langkah 8, provinsi muncul lagi.

**D. Bersihkan:** hapus `QATEST Kota A/B`, lalu kedua provinsi.

### Hasil yang diharapkan
Provinsi Tidak Aktif tidak muncul di **Tambah Kota** › **Pilih Provinsi**; kota di bawahnya tidak ikut berubah status dan tetap menampilkan provinsinya.

### Hasil sebenarnya
Langkah 3–4: provinsi Tidak Aktif **muncul dan bisa dipilih** ❌. Langkah C belum diuji.

---

## QC-083 — Urutan kolom Kota/Kab. membedakan huruf besar/kecil

**Akun:** admin platform · **Tingkat:** Rendah

### Langkah
1. Login admin › **Master Wilayah** › **Master Kota** (`/master/kota`). Pastikan tidak ada filter aktif (**Filter** › **Reset**).
2. Klik judul kolom **Kota/Kab.** satu kali (A→Z). Lihat 5 baris pertama, lalu pindah ke halaman terakhir dan lihat 5 baris terakhir.
3. Klik judul kolom **Kota/Kab.** sekali lagi (Z→A). Lihat 5 baris pertama.
4. Perhatikan posisi nama berawalan **huruf kecil** (contoh data staging `kota abv`) dibanding `Kota Yogyakarta`, `Kota Tual`, dst.

### Hasil yang diharapkan
Urutan alfabet tanpa membedakan huruf besar/kecil: `kota abv` berada di antara nama "Kota …" lain (sebelum `Kota Ambon` pada A→Z).

### Hasil sebenarnya
Z→A: baris pertama `kota abv`, baru `Kota Yogyakarta`, `Kota Tual`, …. Huruf kecil dianggap lebih besar dari semua huruf besar.

---

## QC-069 — Edit Pelayaran menandai Logo wajib, padahal 16 pelayaran hasil migrasi tidak punya logo

**Akun:** admin platform · **Tingkat:** Rendah

### Langkah
1. Login admin › DevTools › **Network**.
2. **Master Operasional** › **Master Pelayaran** (`/master/pelayaran`) — 16 data hasil migrasi.
3. Di Network, buka `GET /api/pelayarans?...` › **Response** → lihat field `logoUrl` tiap pelayaran.
4. Klik ikon pensil pada salah satu baris, contoh **SUNTRACO INTIM TRANSPORT** → pop-up "Edit Pelayaran".
5. Perhatikan: label **Logo Pelayaran \*** (wajib), kolom logo kosong ("Masukkan Logo Pelayaran"), dan pratinjau menampilkan gambar rusak "Logo preview".
6. Ubah Status (tanpa memilih logo) › **Simpan** → tersimpan (200), padahal logo bertanda wajib.
7. Pembanding legacy: Laut › **MASTER** › **Pelayaran** → semua 24 pelayaran tampil dengan logo.

### Hasil yang diharapkan
Logo legacy ikut dimigrasi; tanda wajib pada Logo konsisten dengan perilaku Simpan; tidak ada gambar rusak di pratinjau.

### Hasil sebenarnya
- `logoUrl` 16/16 pelayaran migrasi hanya berisi `/uploads/` tanpa nama file (logo kosong). Karena list V2 tidak punya kolom Logo (QC-068 no. 3), admin tidak tahu logonya kosong.
- Form Edit menandai Logo wajib dan pratinjaunya rusak, tetapi Simpan tanpa logo tetap berhasil (request hanya `name` + `status`).

### Recheck 7 Des 2026 (staging): SEBAGIAN DIPERBAIKI
- **Form Edit sudah diperbaiki.** Pratinjau rusak tidak muncul lagi. Simpan tanpa logo sekarang ditolak di layar dengan pesan "Logo harus diunggah" dan tidak ada request yang terkirim. Ini berlaku untuk Simpan tanpa perubahan dan untuk Simpan dengan Status diubah ke Tidak Aktif. Tanda wajib sekarang sesuai dengan perilaku Simpan.
- **List sudah ada kolom Logo.** Untuk pelayaran tanpa logo, kolom ini menampilkan kotak abu-abu kosong.
- **Logo legacy masih belum dimigrasi.** `logoUrl` sekarang `""` (sebelumnya `/uploads/`) untuk 15 dari 16 pelayaran migrasi. Hanya **ONE** yang punya logo, dan logo itu diunggah manual tanggal 7 Des pukul 10.03 WIB (bukan oleh QA), bukan hasil migrasi. Legacy Laut punya 24 pelayaran dan semuanya berlogo (`/public/assets/pelayaran/*.png`).
- **Dampak baru:** status atau nama pelayaran migrasi tidak bisa diubah sebelum admin mengunggah logo. Logo legacy tidak tersedia di V2.
- Server tidak diuji langsung (PATCH tanpa logo melalui API), karena layar sudah menahan request.
- Bukti: `data/extracts/phb-master/recheck069.json`, `recheck069-*.png`. Data tidak berubah (tidak ada PATCH, SUNTRACO tetap Aktif).

---

## QC-079 — Logo pelayaran tepat 4 MB lolos di layar, tetapi ditolak server

**Akun:** admin platform · **Tingkat:** Rendah

### Langkah
1. Siapkan dua PNG: `logo-4mb-exact.png` = **4.194.304 byte**, `logo-4mb-plus1.png` = **4.194.305 byte** (cek di Properties, satuan byte).
2. Login admin › DevTools › **Network**.
3. **Master Operasional** › **Master Pelayaran** › **+ Tambah Pelayaran**.
4. **Nama Pelayaran \***: `QATEST Logo 4MB`.
5. **Logo Pelayaran \***: klik **Pilih File** (bukan **Import Data**) › pilih `logo-4mb-exact.png` → tidak ada pesan error, nama file tampil.
6. Klik **Simpan** → lihat pesan di layar dan `POST /api/pelayarans/bulk` › **Response**.
7. Pembanding: ulangi dengan nama `QATEST Logo 4MB+1` dan `logo-4mb-plus1.png` → perhatikan pesan di bawah kolom logo sebelum Simpan.
8. Bersihkan: hapus pelayaran `QATEST Logo…` bila ada yang tersimpan.

### Hasil yang diharapkan
Batas "Maksimal 4MB" sama di layar dan server: file tepat 4 MB diterima, **atau** ditolak di layar seperti file 4 MB + 1 byte.

### Hasil sebenarnya
- Tepat 4 MB: layar menerima, server `POST /api/pelayarans/bulk` → **400** "Ukuran file maksimum 4 MB"; data tidak tersimpan.
- 4 MB + 1 byte: ditolak di layar sebelum Simpan (benar).
- Layar memakai batas "≤ 4 MB", server "< 4 MB".

### Recheck 7 Des 2026 (staging) — FIXED
| File | Byte | Layar | Server `POST /api/pelayarans/bulk` |
|---|---|---|---|
| `logo-4mb-minus1.png` | 4.194.303 | diterima | **201**, tersimpan (file di server 4.194.303 B) |
| `logo-4mb-exact.png` | 4.194.304 | diterima | **201**, tersimpan (file di server 4.194.304 B) |
| `logo-4mb-plus1.png` | 4.194.305 | ditolak "Ukuran file maksimum 4 MB" | tidak terkirim (benar) |

Layar dan server sekarang sama-sama "≤ 4 MB". Pembanding legacy Laut (`/adminprahu/AddPelayaran`, tanpa simpan): JS `count = file.size/1024/1024; if (count > 4) alert("Ukuran File Melebihi 4MB")` → tepat 4 MB diterima, +1 byte ditolak = sama dengan V2. Data QATEST sudah dihapus.
Bukti: `data/extracts/phb-master/logo4mb.json`, `logo4mb-legacy.json`, screenshot `logo4mb-*.png`.

---

## QC-084 — Import Kemasan/Pelayaran: baris kosong dibuang diam-diam, file bukan .xlsx tanpa pesan, template Pelayaran tanpa kolom logo

**Akun:** admin platform · **Tingkat:** Rendah

### Langkah
**A. Import Kemasan: baris nama kosong**
1. Login admin › DevTools › **Network**.
2. **Master Operasional** › **Master Kemasan** › **+ Tambah Kemasan** › **Download Template** (.xlsx terunduh).
3. Buka file. Baris 3: No `1`, nama **dikosongkan**. Baris 4: No `2`, nama `QATEST ImpY`. Simpan tetap sebagai `.xlsx`.
4. Kembali ke form › **Import Data** › pilih file.
5. Perhatikan pesan di layar dan jumlah baris yang masuk ke form › **Batal**.

**B. Import Kemasan: file bukan .xlsx**
6. Form Tambah Kemasan › **Import Data** › pilih file `.png`.
7. Perhatikan layar, lalu di Network buka `POST /api/master-import/kemasan/parse` › **Response**.

**C. Template Pelayaran tanpa kolom logo**
8. **Master Pelayaran** › **+ Tambah Pelayaran** › **Download Template** → buka file, lihat kolomnya.
9. Isi 2 baris: `QATEST ImpPel 1`, `QATEST ImpPel 2` › simpan.
10. Form › **Import Data** › pilih file → 2 baris masuk › **Simpan** → perhatikan pesan di tiap baris.

**D. Bersihkan:** hapus data `QATEST Imp…` yang tersimpan.

### Hasil yang diharapkan
- Langkah 5: baris dengan nama kosong **diberi tahu** (contoh "Baris 3: nama kosong, dilewati").
- Langkah 7: muncul pesan di layar "Hanya file .xlsx yang diperbolehkan".
- Langkah 8–10: ada cara mengisi logo untuk data import (kolom logo di template, atau pesan jelas bahwa logo harus diunggah per baris sebelum Simpan).

### Hasil sebenarnya
- Langkah 5: "1 baris dimuat dari file" — baris kosong dibuang tanpa pemberitahuan.
- Langkah 7: API → **400** "Hanya file .xlsx yang diperbolehkan", tetapi **tidak ada pesan** di layar.
- Langkah 8: template Pelayaran hanya berisi kolom **No** dan **Pelayaran**.
- Langkah 10: setiap baris ditolak "Logo harus diunggah", jadi logo tetap harus diunggah satu per satu.

---

## QC-071 — Halaman Riwayat master bisa dibuka shipper lewat URL

**Akun:** shipper; transporter (pembanding) · **Tingkat:** Rendah (isi kosong, tidak ada data bocor)

### Langkah
1. Login **shipper** di `https://phbid-staging.prahu-hub.com/login` › DevTools › **Network**.
2. Pastikan sidebar tidak berisi Master Wilayah, Master Pelayaran, Master Kemasan.
3. Pembanding: buka `https://phbid-staging.prahu-hub.com/master/provinsi` → dialihkan ke `/akun-saya` (benar).
4. Buka `https://phbid-staging.prahu-hub.com/master/riwayat/provinsi`.
5. Perhatikan: halaman "Riwayat Master Provinsi" terbuka dengan tab **Riwayat Perubahan** / **Riwayat Penghapusan**, tabel kosong.
6. Network: `GET /api/audit/master/provinsi/changes?page=1&pageSize=20` → **200**.
7. Ulangi langkah 4–6 untuk `/master/riwayat/kota`, `/master/riwayat/kemasan`, `/master/riwayat/pelayaran`.
8. Pembanding: login **transporter**, buka URL yang sama → dialihkan ke `/vendor-portal/order`, API audit → **403**.

### Hasil yang diharapkan
Shipper dialihkan (seperti `/master/provinsi`) dan API audit menolak (403), karena master ini hanya untuk admin.

### Hasil sebenarnya
Shipper: keempat halaman Riwayat terbuka (kosong), API audit → 200. Transporter sudah benar (dialihkan, 403).

### Recheck 10 Des 2026 (staging, read-only): **FIXED, CLOSED oleh user 10 Des**
- Shipper: keempat `/master/riwayat/*` → dialihkan ke `/akun-saya`; API audit `changes` + `deletions` (8 endpoint) → **403** `INSUFFICIENT_PERMISSION`.
- Transporter: dialihkan ke `/vendor-portal/order`; API audit → 403 "Audit trail tidak tersedia untuk akun vendor".
- Admin (pembanding): halaman terbuka, API 200 berisi data.

Bukti: `tests/discovery/riwayat-acl.discovery.spec.ts`; `data/extracts/qc071-recheck-20261210/`.

---

## QC-076 — Konfirmasi PO: ubah nama/nonaktif Pelayaran yang sudah dipakai

> **Ditutup 7 Des 2026 (diterima, "sudah sesuai, seperti itu dulu").** Uji 7 Des: V2 menolak ganti nama pelayaran yang dipakai order FCL
> (409 "Pelayaran tidak dapat diubah karena masih digunakan"); nonaktif tetap bisa (200). Legacy Laut membolehkan ganti nama dan
> nama baru langsung tampil di order lama (relasi langsung ke master). Perbedaan ini diterima. Bukti: `renamelegacy-run.json`,
> `relation-QATEST202612040758F-pelrename.json`.

**Akun:** admin; shipper; transporter · **Jenis:** Pertanyaan ke PO

> Bagian Kota sudah dijawab PO dan masuk QC-075. Tiket ini hanya untuk **Pelayaran** (tidak ikut aturan QC-075).

### Langkah
1. Siapkan pelayaran uji yang dipakai penawaran/order FCL (transporter input harga FCL dengan pelayaran tersebut, lalu shipper pesan).
2. Admin › **Master Pelayaran** › Edit pelayaran tersebut › ubah nama jadi `… Ubah` › **Simpan** → 200, tanpa konfirmasi.
3. Transporter/shipper › buka penawaran/order FCL → cek nama pelayaran yang tampil.
4. Admin › Edit pelayaran › Status **Tidak Aktif** › **Simpan** → 200; pelayaran hilang dari pilihan form penawaran.

### Pertanyaan
1. Apakah pelayaran yang sudah dipakai boleh diganti nama/dinonaktifkan **tanpa** pop-up konfirmasi?
2. Penawaran/order lama harus menampilkan **nama saat transaksi dibuat**, atau **mengikuti nama baru**?

### Pembanding
- Legacy (MERATUS): peringatan "Data sudah digunakan pada master harga, yakin untuk mengedit ?", lalu Nama, Logo, Status tetap bisa diubah.
- Master wilayah (QC-075): boleh diubah, ada konfirmasi, nama baru ikut tampil di semua data.
- Kemasan V2: nama dikunci bila dipakai (QC-077).
