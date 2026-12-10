# Laporan Cek Spesifikasi Master — PHB001 / PHB002 / PHB003 (2026-11-30)

Target: **PHBID V2 staging** (admin, shipper_a, shipper_b, transporter). Pembanding: **legacy demo Darat & Laut** (admin).
Arahan user: "TMS/OMS" diabaikan → pembanding = legacy Darat & Laut; "duplikat" dan akses API non-admin → "coba dulu, hasilnya
dikonfirmasi"; CRUD boleh, **hanya dengan data baru**.

Status temuan: **sudah dibuat tiket** di `docs/tiket-developer.md` (2026-11-30, atas persetujuan user; belum disampaikan ke developer):
M-1 → QC-066 (hanya Provinsi & Pelayaran; "Kab." di Kota dibiarkan atas keputusan user), M-2 → QC-067, M-8 + kolom Logo → QC-068,
M-7 → QC-069, M-5 → QC-070, M-6 → QC-071, M-4 → QC-072 (user 1 Des: provinsi `test` harus dimigrasi). M-3 dibatalkan (user 1 Des: status tidak perlu sama persis dengan legacy). Keputusan user: "duplikat" = harus sama dengan legacy; API list master
boleh dibaca non-admin (untuk dropdown form). Belum dimasukkan ke `findings-registry.json` (registry baru sampai QC-052).

## 1. Ringkasan per spesifikasi

| Spek | Butir | Hasil | Catatan |
|---|---|---|---|
| PHB001 Master Wilayah | Hanya Provinsi & Kota | ✅ | Grup sidebar "Master Wilayah" = Master Provinsi + Master Kota |
| | Selain itu dihapus | ✅ | `/master/kecamatan`, `/master/kelurahan` (+ `/tambah`), `/desa`, `/district(s)`, `/wilayah`, `/negara` → 404; API `districts`, `kecamatan(s)`, `kelurahan(s)`, `villages`, `subdistricts` → 404 (17 Nov masih 200). Master Waktu Perjalanan masih ada di grup **Master Operasional** (catatan, bukan temuan) |
| | Hanya admin | ✅ dengan catatan | Menu & URL list/tambah tertutup untuk shipper/transporter. `/master/riwayat/provinsi|kota` masih bisa dibuka shipper (isi kosong) — M-6 |
| | Duplikat (legacy Darat) | ⚠️ ada perbedaan | Lihat §2; bug M-1, M-2, data M-3 |
| PHB002 Master Kemasan | Duplikat | ⚠️ ada perbedaan | V2 menambah Import/Download Template & Riwayat; Tambah tanpa Status; data KARUNG hilang (QC-058) |
| | Hanya admin | ✅ dengan catatan | sama seperti di atas (riwayat kemasan bisa dibuka shipper) |
| PHB003 Master Pelayaran | Duplikat (legacy Laut) | ⚠️ ada perbedaan | Kolom Logo tidak ada di list; logo hasil migrasi kosong; 8 hilang & 16 Tidak Aktif (QC-057/058); karakter khusus dibuang saat Tambah |
| | Hanya admin | ✅ dengan catatan | sama seperti di atas |

## 2. Perbandingan tampilan & fungsi (legacy vs V2)

Legacy Laut: Provinsi & Kota **hanya tampil (read-only)** dengan catatan "*) Data dari sistem PH Bid Darat" → acuan wilayah = Darat.
Legacy Darat tidak punya Master Pelayaran → acuan pelayaran = Laut.

| Aspek | Legacy | V2 | Status |
|---|---|---|---|
| Kolom list Provinsi | No, Nama Provinsi, Status, Aksi | sama | ✅ |
| Kolom list Kota | No, Nama Kota/Kab., Nama Provinsi, Status, Aksi | sama (+ sort kolom Kota & Provinsi) | ✅ |
| Kolom list Kemasan | No, Nama Kemasan, Status, Aksi | sama | ✅ |
| Kolom list Pelayaran | No, Nama Pelayaran, **Logo Pelayaran**, Status, Aksi | No, Nama, Status, Aksi | ❌ kolom Logo tidak ada |
| Tombol Export | "Export Data Provinsi", "Export Data Kota" (Darat) | tidak ada | ❌ |
| Import / Download Template | tidak ada | ada di Kemasan & Pelayaran | ➕ tambahan V2 |
| Riwayat (perubahan/penghapusan) | tidak ada | ada di keempat master, berfungsi | ➕ tambahan V2 |
| Filter | Nama (+Provinsi untuk Kota) + Status | sama | ✅ |
| Jumlah tampil | 20/30/50/100 | 10/20/50/100 | ⚠️ beda kecil |
| Form Tambah | Nama (+Provinsi) + **Status** (default Aktif) + Tambah Baris Input | Nama (+Provinsi) + Tambah Baris Input, **tanpa Status** (tersimpan Aktif) | ⚠️ |
| Form Tambah Pelayaran | Nama*, Logo* (input menerima .jpg .jpeg .png **.bmp**; teks bantuan legacy hanya menyebut .jpg .jpeg .png), Status | Nama*, Logo* (.jpg .jpeg .png, maks 4MB) | ⚠️ |
| Form Edit | Nama (+Provinsi) + Status | sama (pop-up) | ✅ |
| Validasi kosong | — | "Provinsi harus diisi", "Provinsi harus dipilih", "Kota/Kab. harus diisi", "Nama Kemasan harus diisi", "Logo harus diunggah" | ✅ |
| Validasi duplikat | — | Provinsi (juga beda huruf besar/kecil), Kota (per provinsi), Kemasan (409), Pelayaran ditolak | ✅ |
| Hapus data yang dipakai | cek pemakaian sebelum edit/hapus | Provinsi yang punya Kota → 409 "Data tidak dapat dihapus karena sudah digunakan"; Kemasan yang dipakai → "hanya status yang dapat diubah" | ✅ |
| Nonaktif di dropdown | — | Kota nonaktif **tidak** tampil di form Order/Lelang ✅; Kemasan nonaktif hilang dari lookup Master Barang ✅; Provinsi nonaktif **masih tampil** (M-5) | ⚠️ |

## 3. Perbandingan data (legacy vs V2, hari ini)

| Master | Legacy | V2 | Selisih |
|---|---|---|---|
| Provinsi | Darat 37 (Laut = view Darat 37) | 36 | `test` (ID 57, Aktif) tidak ada di V2 — kemungkinan data uji yang sengaja tidak dimigrasi (M-4) |
| Kota | 515 | 515 | nama & relasi provinsi sama; **Kota Langsa** legacy Tidak Aktif → V2 Aktif (M-3) |
| Kemasan | Darat 23, Laut 22 (digabung per nama) | 25 | KARUNG hilang (QC-058); `Tanpa Kemasan` hanya di V2 (bawaan sistem); SAK: Darat Aktif, Laut Tidak Aktif → V2 Aktif |
| Pelayaran | Laut 24 (semua Aktif, semua berlogo) | 16 | 8 hilang (QC-058), 16/16 Tidak Aktif (QC-057), `logoUrl` semua kosong (`/uploads/` tanpa nama file) |

## 4. Kandidat temuan

| ID | Temuan | Bukti / langkah | Usulan tingkat |
|---|---|---|---|
| **M-1** | **Nama Provinsi & Kota membuang karakter `. - ' ( ) / & ,`** di form Tambah dan Edit (dilakukan di sisi layar sebelum dikirim). Pelayaran membuangnya hanya di Tambah; Kemasan tidak. Akibatnya kota baru tidak bisa ditulis seperti format legacy ("Kab. …", "Kota Bau-Bau"); input `Kab. Bau-Bau (A/B)` tersimpan `Kab BauBau AB`. 3 kota hasil migrasi bertanda hubung (Kota Bau-Bau, Kab. Toli-Toli, Kab. Tojo Una-Una) dan hampir semua kota berawalan "Kab." — **belum diuji** apakah edit status pada data migrasi ikut mengubah namanya (tidak menyentuh data migrasi) | `crud-extra.json`, `crud-extra2.json` (body PATCH/POST) | Tinggi |
| **M-2** | **Paging Master Kota tidak stabil**: dengan 100 data/halaman, Kab. Kolaka & Kota Batu tampil 2x, sedangkan Kab. Kolaka Utara & Kab. Banyuwangi tidak pernah tampil (keduanya ada, ketemu lewat filter). Sama di API `/api/city?page=…&limit=100` (513 unik dari 515). Kemungkinan urutan tidak punya kunci unik | `usage.json` (kotaPaging/kotaSearch), `v2-data.json` | Sedang |
| **M-3** | Status Kota Langsa beda: legacy Tidak Aktif, V2 Aktif (V2 tidak punya kota nonaktif sama sekali) | `compare-legacy-v2.txt` | Rendah |
| M-4 | Provinsi `test` (legacy Darat ID 57, Aktif) tidak ada di V2 — perlu konfirmasi apakah sengaja | `compare-legacy-v2.txt` | Konfirmasi |
| M-5 | Provinsi nonaktif masih bisa dipilih di form Tambah Kota dan di "Provinsi Asal" form Order/Lelang shipper (kota nonaktif sudah tersaring) | `crud-extra.json` | Rendah |
| M-6 | Halaman `/master/riwayat/{provinsi,kota,kemasan,pelayaran}` bisa dibuka shipper lewat URL (list kosong; API audit 200 total 0). Transporter ditolak (403 "Audit trail tidak tersedia untuk akun vendor") | `crud-nonadmin.json` | Rendah |
| M-7 | Pelayaran: kolom Logo tidak ada di list V2, sedangkan Logo **wajib** di form Edit; 16 pelayaran migrasi tanpa logo → admin kemungkinan harus mengunggah logo dulu untuk mengaktifkan kembali (QC-057). Belum diuji pada data migrasi | `v2-pelayaran-edit.png`, `legacy-laut-pelayaran-list.png` | Sedang (perlu konfirmasi) |
| M-8 | Fitur legacy tidak ada di V2: Export Data Provinsi/Kota; field Status saat Tambah; format logo .bmp | §2 | Konfirmasi BA ("duplikat" harus sama persis?) |

Temuan lama yang tetap berlaku: QC-057 (pelayaran migrasi Tidak Aktif), QC-058 (8 pelayaran & KARUNG hilang).

## 5. Akses non-admin (langkah 6)

| Cek | shipper_a | shipper_b | transporter |
|---|---|---|---|
| Menu Provinsi/Kota/Kemasan/Pelayaran | tidak ada ✅ | tidak ada ✅ | tidak ada ✅ |
| URL `/master/{m}` dan `/master/{m}/tambah` | dialihkan ke `/akun-saya` ✅ | dialihkan ke `/akun-saya` ✅ | dialihkan ke `/vendor-portal/order` ✅ |
| URL `/master/riwayat/{m}` | **terbuka** (kosong) ⚠️ | **terbuka** (kosong) ⚠️ | dialihkan ✅ |
| API GET list `provinces`, `city`, `kemasans`, `pelayarans` | 200 | 200 | 200 |
| API audit riwayat | 200, total 0 | 200, total 0 | 403 |
| Percobaan Tambah data | tidak bisa (form tidak terjangkau) | sama | sama |

API GET list terbuka untuk non-admin karena dipakai dropdown form Order/Lelang/Master Barang/Penawaran — **keputusan user** apakah ini
wajar. Percobaan tulis langsung ke API dari akun non-admin **tidak dilakukan** (aturan repo: penulisan hanya lewat UI).

## 6. Data uji & perubahan lingkungan

- Semua data dibuat dengan nama `QATEST<yyyymmddHHMM> …` (aplikasi membuang tanda "-" dari `QA-TEST-…`, lihat M-1).
  Run: 202611301128 (terputus), 202611301131, 202611301143, 202611301158, 202611301207 (verifikasi), 202611301227 (non-admin, tidak membuat data).
- **Semua data uji sudah dihapus** (cek API akhir: provinsi/kota/kemasan/pelayaran QATEST = 0). Data migrasi tidak disentuh
  (edit/hapus hanya diizinkan pada baris bertag QATEST).
- Jejak yang tidak bisa dihapus: entri **Riwayat Perubahan / Riwayat Penghapusan** untuk data QATEST di keempat master.
- Satu request tak sengaja: `POST /api/master-import/pelayaran/parse` (logo terpasang ke input Import) → ditolak 400, tidak ada data.
- `.env`: 4 POST pencarian legacy Provinsi/Kota ditambahkan ke `READ_POST_EXCEPTIONS` (disetujui user 2026-11-30;
  backup `/tmp/env.bak.phb-master-20261130`).
- Data legacy lengkap: `legacy-replay.json` (diambil dengan memutar ulang POST pencarian yang disetujui). Spec kemudian diubah
  ke penelusuran pager di UI agar lolos static safety scan; hasil UI identik untuk semua baris yang terkumpul.

## 7. Berkas

Spec: `tests/discovery/phb-master-{v2,legacy,v2data,usage,limit,crud}.discovery.spec.ts`
(`PHB_ONLY_MASTERS=1`, `PHB_CRUD_MODE=extra|extra2|nonadmin`, `PHB_CLEAN_TAGS=…`).
Output: `data/extracts/phb-master/` — `v2.json`, `v2-masters.json`, `v2-data.json`, `legacy-replay.json`, `legacy.json`,
`compare-legacy-v2.txt`, `usage.json`, `limit.json`, `crud*.json`, screenshot `v2-*`, `legacy-*`, `usage-*`, `crud*-*`.

## 8. Uji fitur lengkap + batasan relasi (2026-12-02)

Persetujuan user 2026-12-01: semua fitur PHB001–003 dicoba. Untuk relasi dipakai opsi 1a: master QATEST baru, lalu lelang dan order baru
yang memakainya, kemudian edit/hapus master dicoba. Legacy hanya diamati. Spec: `phb-master-full`, `phb-master-relation`, `phb-master-statusfilter`,
`phb-master-namefilter`, `phb-master-detail`, `phb-master-relforms`, `phb-master-relflow`. Output: `full-*.json`, `relation-QATEST*.json`, screenshot.

### 8.1 Fitur dasar (A–G): lolos

| Fitur | Provinsi | Kota | Kemasan | Pelayaran |
|---|---|---|---|---|
| List, jumlah tampil 10/20/50/100, navigasi halaman | ✅ | ✅ (sort Kota/Provinsi ✅) | ✅ | ✅ |
| Filter nama sebagian / huruf kecil / tanpa hasil / status / Reset | ✅ | ✅ (+ filter provinsi) | ✅ (dropdown status tanpa opsi "Semua Status") | ✅ |
| Tambah: kosong, hanya spasi, Batal, multi baris | ✅ | ✅ (tanpa provinsi ditolak) | ✅ | ✅ (tanpa logo ditolak) |
| Duplikat: sama, beda kapital, spasi depan/belakang, kembar dalam 1 simpan | ✅ ditolak (cek di layar) | ✅ ditolak (nama sama di provinsi lain boleh) | ✅ ditolak (409 server) | ✅ ditolak (400/409 server) |
| Panjang nama | maxlength 255 | 255 | 255 | maks **200** ("Nama maksimal 200 karakter") |
| Edit: Batal, kosong, duplikat, ubah nama/status | ✅ | ✅ (+ pindah provinsi) | ✅ | ✅ (+ ganti logo) |
| Hapus: Batal, hapus | ✅ | ✅ | ✅ | ✅ |
| Riwayat Perubahan / Penghapusan + filter | ✅ | ✅ | ✅ | ✅ |
| Logo: .bmp/.gif/.pdf ditolak, file palsu "File tidak valid atau rusak", >4MB "Ukuran file maksimum 4 MB" | | | | ✅ |
| Import Data / Download Template | | | ⚠️ tidak teruji | ⚠️ tidak teruji |

Import tidak teruji karena **guard repo memblokir** `GET /master-import/{m}/template` (path mengandung "import"). Ini bukan bug aplikasi.
Dari kode V2: file diunggah ke `POST /master-import/{m}/parse`, server mengecek `recognizedTemplate`, lalu baris diisikan ke form Tambah dan baru tersimpan saat Simpan.

### 8.2 Batasan edit/hapus master yang dipakai (relasi)

Data: lelang `FTL-NRM-01/021226` dan `FTL-NRM-02/021226`, order `ORD6181990602` dan `ORD6182627104`, barang QATEST (kemasan QATEST).

| Master yang dipakai | Ubah nama | Nonaktifkan | Hapus |
|---|---|---|---|
| Kota (dipakai lelang + order) | diizinkan (200); order/lelang tetap menampilkan **nama lama** (disalin saat dibuat) | diizinkan | 🔴 **diizinkan (204)**; order/lelang tetap menyimpan `kotaAsalId` ke kota yang sudah dihapus |
| Provinsi (punya kota) | 🔴 **ditolak 409** "Data tidak dapat diedit karena sudah digunakan", walaupun kotanya tidak dipakai | 🔴 **ditolak 409** (sama) | ditolak selama masih ada kota; setelah kotanya dihapus → **diizinkan (204)** |
| Kemasan (dipakai barang → order) | ditolak di layar: pop-up "Kemasan sudah digunakan. Hanya status yang dapat diubah", nama tidak dikirim | diizinkan | ✅ ditolak 409 "tidak dapat dihapus, data sudah digunakan" (`usedIn: Barang`) |
| Pelayaran | **belum teruji**: pelayaran dipakai lewat penawaran/jadwal FCL transporter (`order.pelayaranId`); akun transporter uji tidak ada di daftar peserta lelang shipper uji | – | – |

Pembanding legacy (diamati saja): legacy memanggil `docheckprovinsidata`, `docheckkotadata`, dan `kemasancek` sebelum edit/hapus (POST yang diblokir guard 30 Nov).

### 8.3 Kandidat temuan baru (belum tiket)

| ID | Temuan | Usulan tingkat |
|---|---|---|
| R-1 | Kota yang dipakai order/lelang bisa dihapus, lalu provinsinya juga; order/lelang menyimpan rujukan ke kota yang sudah dihapus | Tinggi |
| R-2 | Provinsi yang punya kota tidak bisa diedit sama sekali (nama dan status) → **36/36 provinsi tidak bisa diedit/dinonaktifkan** | Tinggi |
| R-3 | Ubah nama/nonaktif kota yang dipakai diizinkan; order/lelang lama tetap menampilkan nama lama. Konfirmasi BA apakah sesuai | Konfirmasi |
| R-4 | Kunci nama kemasan yang sudah dipakai hanya terlihat di sisi layar (body PATCH tanpa `name`); `usedIn` hanya menghitung Barang | Sedang (perlu konfirmasi dev) |
| R-5 | Logo tepat 4MB lolos cek di layar, tetapi ditolak server "Ukuran file maksimum 4 MB" | Rendah |
| R-6 | Batas nama tidak seragam: Pelayaran maks 200 karakter, lainnya 255 | Rendah |
| R-7 | Pop-up "Batalkan Lelang" memakai tombol "Batalkan Order" | Rendah |
| R-8 | Filter status Kemasan tidak punya opsi "Semua Status"/"Pilih Status" (hanya bisa lewat Reset) | Rendah |
| R-9 | Sort Kota membedakan huruf besar/kecil ("kota abv" di urutan pertama saat Z→A) | Rendah |
| R-10 | Kode V2 masih memuat kunci fitur `master.kecamatan`/`master.kelurahan` (sisa master yang dihapus) | Info |
| R-11 | 0 dari 14 jenis armada aktif punya dimensi → order FTL tidak bisa dibuat ("Jenis Armada Dimensi harus dipilih"); terkait QC-038/QC-044 | Sedang |
| M-5 (penyebab) | Form Buat Lelang/Order memanggil `/api/provinces?limit=999` tanpa `status=true` | – |

### 8.4 Data uji yang tertinggal di staging
- Lelang `FTL-NRM-01/021226` dan `FTL-NRM-02/021226` (vendor diundang: BIDDER UJI COBA): **sudah DIBATALKAN**.
- Order `ORD6181990602` dan `ORD6182627104` (vendor PT. Saksa Timur, MENUNGGU_PENUGASAN): masih ada.
- Barang `QATEST202612021019RSKU` dan `QATEST202612021033SSKU`.
- Kemasan `QATEST202612021019R Kemasan` dan `QATEST202612021033S Kemasan` (dipakai barang, tidak bisa dihapus).
- Provinsi `QATEST202612021033S Prov` dan kota `…S Kota Asal Ubah` / `…S Kota Tujuan` (dipakai order/lelang).
- Kota/provinsi round R sudah terhapus (temuan R-1). Pelayaran, kota kontrol, dan provinsi kontrol sudah dihapus. Data uji fitur dasar (A–G) sudah dihapus.
- Armada QA `QATEST CDD Box` diaktifkan sementara 2× untuk membuat order, lalu dikembalikan ke Tidak Aktif.

### 8.5 Lanjutan 2026-12-02 (izin user "lakukan semuanya! saya beri izin!")
- **Guard repo:** pengecualian sempit `approved-template-download` untuk `GET {api}/master-import/<master>/template`. Hanya berlaku di sesi tulis staging.
  Ada 4 unit test baru, semua unit test (149) lulus. Backup policy lama: `/tmp/readonly-policy.ts.bak.20261202`.
- **Import Kemasan/Pelayaran:** berfungsi (template, parse, isi form, Simpan). Catatan UX → QC-084.
- **Relasi Pelayaran:** transporter uji membuat penawaran FCL dengan pelayaran QATEST di lelang uji `FCL-NRM-01/150626`.
  Pelayaran yang dipakai bisa diganti nama, dinonaktifkan, dan **dihapus (204)** → QC-074.
- **Tiket:** R-1..R-12 dan temuan import menjadi **QC-073 s/d QC-085** di `docs/tiket-developer.md` (belum disampaikan).
  Pemetaan: R-1→QC-073, R-12→QC-074, R-2→QC-075, R-3→QC-076, R-4→QC-077, R-11→QC-078, R-5→QC-079, R-6→QC-080, R-7→QC-081,
  R-8→QC-082, R-9→QC-083, import→QC-084, R-10→QC-085.

### 8.6 Penuntasan sisa case (2026-12-02 sore)
- **Lelang Kontrak:** kontrak `FTL-NRM-04/021226` dengan kota QATEST → kota tetap bisa dihapus (204) → masuk QC-073. Kontrak sudah dibatalkan.
- **Order FCL dengan pelayaran:** lelang FCL 1 jam → penawaran + jadwal kapal (pelayaran QATEST) → Pesan → order `ORD6201583349` →
  pelayaran tetap bisa dihapus (204) → masuk QC-074.
- **Kemasan, duplikat dengan spasi depan/belakang:** ditolak (nama di-trim, 409) ✅.
- **Detail baris Riwayat Perubahan:** berfungsi di 4 master; tabel "Field / Data Sebelum / Data Sesudah" ✅.
- **Provinsi yang dipakai:** semua provinsi yang punya kota ditolak diedit (409), jadi tidak ada kasus terpisah (QC-075).
- **Temuan baru:** QC-086 (label ETD/ETA tertukar), QC-087 (pesan "Penawaran tidak dapat dimuat." tanpa alasan).
  QC-078 ditambah: 0 jenis kontainer aktif, sehingga FCL tidak bisa dibuat.
- **Tetap di luar cakupan** (keputusan user belum ada): relasi Kota → Consignee/Pelabuhan/Waktu Perjalanan, dan uji hapus di legacy.

### 8.7 Penutup cakupan (2026-12-03)
**Relasi Kota → Consignee / Waktu Perjalanan / Pelabuhan (V2):** kota yang dipakai tetap bisa diganti nama, dinonaktifkan, dan dihapus (204);
setelah itu provinsinya juga terhapus → masuk QC-073. Data uji consignee, waktu perjalanan, dan pelabuhan sudah dihapus.

**Perilaku legacy (demo, sesi read-only).** Hanya POST pengecekan yang diizinkan untuk run ini: `docheckprovinsidata`, `docheckkotadata`,
`kemasancek`, `cek_harga_pelayaran`. Semua dialog dibatalkan dan tidak ada data yang berubah. Spec: `phb-master-legacyprobe`.

| Master dipakai | Legacy: Edit | Legacy: Hapus | V2 |
|---|---|---|---|
| Provinsi (punya kota) | peringatan "Data Digunakan Master Kota…", tetap boleh edit | ditolak "Tidak bisa hapus, data sudah digunakan pada kota" | edit ditolak total (QC-075); hapus ditolak selama ada kota |
| Kota (dipakai) | peringatan "…digunakan pada master pelabuhan, yakin untuk mengedit?" | ditolak "Data Digunakan di Master Pelabuhan…" | edit boleh; **hapus boleh** (QC-073) |
| Kemasan (dipakai order) | nama terkunci, hanya status | konfirmasi "Hapus?" (tanpa cek di layar) | nama terkunci (hanya di layar); hapus ditolak 409 |
| Pelayaran (dipakai harga) | peringatan "…digunakan pada master harga…" | ditolak "Data Sudah digunakan pada master harga" | edit boleh; **hapus boleh** (QC-074) |

Dengan ini seluruh cakupan PHB001–PHB003 sudah diuji.
