# Tiket Developer — PHBID V2 Rehearsal

Sumber: run otomatis 2026-11-18 (`reports/phbid/run-2026-11-18T03-18-32-702Z/`), panduan `PHBIDV2_Panduan_Uji_Rehearsal.pdf` (16 Nov 2026).
Format mengikuti panduan §5. Tingkat masih **usulan QA**, belum disetujui.

**Status (2026-11-23):** QC-001 dan QC-002 disampaikan 2026-11-18 dan terverifikasi diperbaiki di server lokal 2026-11-19.
**Sejak 2026-11-23 pengujian memakai STAGING** (`https://phbid-staging.prahu-hub.com`, API `https://apiphbid-staging.prahu-hub.com/api`).
Di staging: **QC-002 TERULANG** (Lihat/Download Invoice → API 404, pesan "Gagal membuka invoice"/"Gagal mengunduh invoice";
run `reports/phbid/run-2026-11-23T01-37-56-691Z/`) — kemungkinan perbaikan di server lokal belum di-deploy ke staging; tiket QC-002 jangan
ditutup dulu. **QC-002 (staging) sudah disampaikan ke developer 2026-11-23**, menunggu deploy. **Cek ulang 2026-11-23 14:24 WIB: respons berubah dari 404 menjadi 500.** Pembuatan PDF (Puppeteer/Chrome) gagal di server staging karena library `libnspr4.so` tidak ada. Lihat bagian QC-002. QC-001 tidak terulang di staging (tautan notifikasi transporter yang dicek terbuka). QC-022 ditambahkan 2026-11-19, belum disampaikan.

**Pembaruan 2026-12-03:** QC-073/074/075/077 ditambah pembanding perilaku legacy dan relasi Kota → Consignee/Pelabuhan/Waktu Perjalanan.

**Pembaruan 2026-12-02:** tiket baru **QC-073 s/d QC-087** dari uji fitur lengkap dan batasan relasi PHB001–PHB003 ditambahkan di bagian paling akhir. **Belum disampaikan ke developer.**

**Pembaruan 2026-11-30:** tiket baru **QC-066 s/d QC-072** dari cek spesifikasi PHB001–PHB003 (Master Wilayah, Kemasan, Pelayaran) ditambahkan di bagian paling akhir. **Belum disampaikan ke developer.**

**Pembaruan 2026-11-28:** tiket baru **QC-054 s/d QC-065** dari cek migrasi per variasi (26–27 Nov) ditambahkan di bagian akhir, beserta pembaruan tiket lama. **Belum disampaikan ke developer.**

**Pembaruan 2026-11-26:** masalah staging `libnspr4.so` (HTTP 500 pada lihat/unduh PDF dan buat invoice) kini menjadi tiket sendiri, **QC-046** (ENVIRONMENT, untuk DevOps). **Disampaikan ke tim developer 2026-11-26**, menunggu perbaikan server. Cek ulang 26 Nov 08:28 WIB: masih gagal. Cek ulang **30 Nov 11:12 WIB** (`invoice-pdf.spec.ts`, invoice ASFF/4200023): **masih gagal**, `GET /api/invoices/<id>/view` → 500 `libnspr4.so` (`data/extracts/invoice-pdf-recheck-2026-11-30.json`).

**Re-test 2026-11-19 (setelah server sempat mati dan hidup lagi): keduanya TIDAK terulang.** QC-001: semua tautan notifikasi transporter yang diperiksa kini ke `/vendor-portal/...` dan terbuka. QC-002: Lihat/Download Invoice kini menghasilkan file PDF tanpa error (dicatat terpisah sebagai klarifikasi QC-021, karena panduan mengharapkan pesan "File PDF belum tersedia"). Perlu konfirmasi developer bahwa ini memang perbaikan, lalu tiket dapat ditutup.

**Verifikasi ulang 2026-11-19 13:57 WIB (developer menyatakan sudah diperbaiki): QC-001 dan QC-002 TERVERIFIKASI DIPERBAIKI — tiket dapat ditutup.** Run `reports/phbid/run-2026-11-19T06-57-41-688Z/`:
- QC-001: 70 notifikasi transporter (Lelang 42, Order 28); semua `refUrl` kini berpola `/vendor-portal/...` (contoh hasil akhir `/vendor-portal/penawaran`, `/vendor-portal/lelang/<id>`), 0 berakhir di "Halaman Tidak Tersedia". Tidak ada lagi pola path legacy.
- QC-002: Lihat Invoice membuka tab PDF dan Download Invoice mengunduh `Invoice 20220608-00601.pdf`; API `/view` dan `/download` berhasil, tidak ada pesan "Gagal …". Selisih dengan panduan (panduan mengharapkan "File PDF belum tersedia") dicatat terpisah sebagai klarifikasi QC-021.
- Catatan cakupan: tautan dicek per pola path (bukan per notifikasi), dan isi PDF belum dibandingkan dengan invoice legacy.

Lingkungan (sama untuk kedua tiket):

| Bagian | Nilai |
|---|---|
| Frontend | **Staging** `https://phbid-staging.prahu-hub.com` (sejak 2026-11-23; sebelumnya server lokal `http://192.168.0.233:3000`) |
| Backend API | **Staging** `https://apiphbid-staging.prahu-hub.com/api` (sebelumnya `http://192.168.0.233:3001/api`) |
| Database | Staging: migrasi dari snapshot legacy yang lebih baru (order sampai 6 Nov 2026); server lokal: `phbid_v2_rehearsal_dryrun` |
| Browser | Chromium (Playwright 1.62.1), locale id-ID, zona Asia/Jakarta |
| Build | Staging: `appEnv: DEV` (GET /api/system/status) |

---

## QC-001 — Tautan notifikasi transporter mengarah ke path legacy, sebagian besar "Halaman Tidak Tersedia"

| Kolom | Isi |
|---|---|
| ID | QC-001 |
| Nomor uji | 28 (Pengingat invoice transporter); terkait 27 (Notifikasi) |
| Akun dan organisasi | transporter (akun transporter uji; organisasi belum terekam otomatis — isi saat reproduksi) |
| Klasifikasi | LIKELY_BUG (perlu konfirmasi developer) |
| Tingkat | Sedang (usulan) — 4 dari 6 pola tautan berakhir di halaman tidak tersedia; halaman tujuan masih bisa dibuka lewat menu, tidak ada data rusak |

### Prasyarat
- Akun transporter yang punya notifikasi hasil migrasi (akun uji: 70 notifikasi, kategori Lelang dan Order).

### Langkah
1. Buka `https://phbid-staging.prahu-hub.com/login`, login sebagai transporter.
2. Setelah masuk ke portal transporter (`/vendor-portal/...`), klik ikon lonceng notifikasi di header.
3. Pilih satu notifikasi kategori **Order**, klik notifikasinya (atau tautan "lihat detail").
4. Perhatikan alamat di address bar dan isi halaman.
5. Ulangi langkah 3–4 untuk notifikasi kategori **Lelang** (beberapa jenis: daftar lelang, detail lelang, harga/jadwal).

> Catatan otomasi: tes tidak mengklik notifikasi (supaya status "dibaca" tidak berubah). Tes membaca `refUrl`
> dari `GET /api/vendor/notifications?page=1&limit=100`, lalu membuka setiap pola `refUrl` langsung di address bar
> (GET saja). Hasilnya mestinya sama dengan mengklik notifikasi, tetapi saat reproduksi manual sebaiknya dikonfirmasi
> dengan klik.

### Hasil yang diharapkan
Tautan notifikasi membuka halaman yang sesuai di portal transporter V2 (detail order / detail lelang yang dimaksud).
Panduan no. 28: "Tautan mengarah ke portal transporter".

### Hasil sebenarnya
`refUrl` notifikasi masih memakai path aplikasi legacy. Hasil per pola:

| Pola `refUrl` (legacy) | Halaman akhir di V2 | Hasil |
|---|---|---|
| `/order/orderdetail/<kode>` | tetap di path legacy | **Halaman Tidak Tersedia** |
| `/lelang/detaillistlelang/<kode>` | tetap di path legacy | **Halaman Tidak Tersedia** |
| `/home/detaillelang/<kode>` | tetap di path legacy | **Halaman Tidak Tersedia** |
| `/home/hargajadwal/<kode>` | tetap di path legacy | **Halaman Tidak Tersedia** |
| `/lelang/listlelang` | dialihkan ke `/vendor-portal/order` | terbuka, tetapi bukan halaman lelang yang dimaksud |
| `/lelang/daftarlelang` | dialihkan ke `/vendor-portal/order` | terbuka, tetapi bukan halaman lelang yang dimaksud |

### Bukti
- `evidence/RH-28-evidence-RH-28-bell-transporter-….png` — daftar notifikasi di lonceng.
- Daftar pola di atas dari lampiran `rh28.linkChecks` pada run tersebut.
- Belum ada tangkapan layar halaman "Halaman Tidak Tersedia" per pola — tambahkan saat reproduksi manual.

### Dugaan penyebab (belum diverifikasi)
Kolom `refUrl` notifikasi disalin apa adanya dari legacy saat migrasi, tanpa dipetakan ke route V2
(mis. `/vendor-portal/order/<id>`, `/vendor-portal/lelang/<id>`). Kemungkinan perbaikan: mapping `refUrl` di ETL,
atau resolver di frontend yang menerjemahkan path legacy ke route V2.

### Belum dicek
- Notifikasi pengingat invoice (inti uji no. 28): akun uji tidak punya notifikasi pengingat invoice, dan memicunya berarti mengubah data.
- Notifikasi akun shipper dan admin (admin: 0 notifikasi).
- Notifikasi baru yang dibuat V2 (bukan hasil migrasi) — apakah `refUrl`-nya sudah benar.

---

## QC-002 — Lihat/Download PDF invoice hasil migrasi: pesan umum "Gagal …" dengan API 404, bukan "File PDF belum tersedia"

| Kolom | Isi |
|---|---|
| ID | QC-002 |
| Nomor uji | 16 (Buka invoice hasil migrasi, klik PDF) |
| Akun dan organisasi | transporter (akun transporter uji; organisasi belum terekam otomatis — isi saat reproduksi) |
| Klasifikasi | LIKELY_BUG (perlu konfirmasi developer) |
| Tingkat | Rendah (usulan) — file PDF memang belum dimigrasi (panduan §4); yang salah adalah pesannya. Responsnya 404, bukan error server 5xx |

### Prasyarat
- Akun transporter dengan invoice hasil migrasi (akun uji: 95 invoice, semua `BELUM_LUNAS`, semua hasil migrasi).
- Panduan §4: "File unggahan belum dipindahkan", jadi PDF invoice lama memang tidak ada.

### Langkah
1. Buka `https://phbid-staging.prahu-hub.com/login`, login sebagai transporter.
2. Buka menu **Keuangan › Monitoring Invoice** (`/vendor-portal/monitoring-invoice`).
3. Pada baris invoice pertama di tabel, klik tombol **Aksi** (ikon menu di kolom aksi).
4. Pilih **Lihat Invoice**.
5. Perhatikan pesan (toast) yang muncul di layar, dan di DevTools › Network lihat request ke
   `GET /api/vendor/finance/invoices/<id>/view`.
6. Tutup pesan, klik **Aksi** lagi pada baris yang sama, pilih **Download Invoice**.
7. Perhatikan pesan yang muncul dan request `GET /api/vendor/finance/invoices/<id>/download`.

### Hasil yang diharapkan
Muncul pesan **"File PDF belum tersedia"** (bukan error server). Panduan no. 16.

### Hasil sebenarnya
| Aksi | Pesan di layar | Respons API |
|---|---|---|
| Lihat Invoice | "Gagal membuka invoice" | `GET /api/vendor/finance/invoices/<id>/view` → **404** |
| Download Invoice | "Gagal mengunduh invoice" | `GET /api/vendor/finance/invoices/<id>/download` → **404** |

Tidak ada tab baru dan tidak ada file yang terunduh. Tidak ada respons 5xx.

### Bukti
- `evidence/RH-16-evidence-RH-16-Lihat-Invoice-toast-….png` — pesan setelah klik Lihat Invoice.
- `evidence/RH-16-evidence-RH-16-Download-Invoice-toast-….png` — pesan setelah klik Download Invoice.
- `evidence/RH-16-test-failed-1.png`, `RH-16-test-failed-2.png` — kondisi halaman saat tes gagal.

### Dugaan penyebab (belum diverifikasi)
Backend mengembalikan 404 ketika file PDF tidak ada, dan frontend menampilkan pesan gagal generik untuk semua
error. Kemungkinan perbaikan: backend mengembalikan kode/pesan khusus "file belum tersedia" (mis. 404 dengan
`code: PDF_NOT_AVAILABLE`), dan frontend memetakannya ke pesan "File PDF belum tersedia". Perlu dipastikan juga
404 ini memang "file tidak ada", bukan "invoice tidak ditemukan".

### Belum dicek
- Hanya satu invoice (baris pertama) yang diuji; perilaku invoice lain belum dicek.
- Sisi shipper (shipper melihat invoice dari transporter, uji no. 21) belum diuji.
- Invoice baru buatan V2 (apakah PDF-nya bisa dibuka) — butuh membuat invoice, di luar cakupan read-only.


### Cek ulang 2026-11-23 14:24 WIB (staging, setelah dilaporkan)
Run `reports/phbid/run-2026-11-23T07-24-19-043Z/` (RH-16). Akunnya transporter PT. Saksa Timur Mandiri Jaya Abadi (IK), dengan langkah yang sama.

| Aksi | Pesan di layar | Respons API |
|---|---|---|
| Lihat Invoice | "Gagal membuka invoice" | `GET /api/vendor/finance/invoices/<id>/view` → **500** (sebelumnya 404) |
| Download Invoice | "Gagal mengunduh invoice" | `GET /api/vendor/finance/invoices/<id>/download` → **500** (sebelumnya 404) |

Isi respons (sama untuk kedua API):
```
{"success":false,"message":"Failed to launch the browser process: Code: 127
stderr: /root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome:
error while loading shared libraries: libnspr4.so: cannot open shared object file: No such file or directory ..."}
```

**Kesimpulan:** perbaikan kode QC-002 tampaknya sudah ter-deploy ke staging. Backend sekarang membuat PDF, sama seperti di server lokal 19 Nov.
Yang gagal adalah **lingkungan server staging**: Chrome milik Puppeteer tidak bisa jalan karena library sistemnya belum terpasang.
Jadi ini **masalah konfigurasi server/deploy**, bukan bug aplikasi. Tingkatnya naik menjadi **Sedang (usulan)**, karena sekarang ini error server 5xx dan tidak ada invoice yang bisa dibuka atau diunduh.

**Saran perbaikan untuk developer/DevOps:**
- Pasang dependensi Chrome headless di image atau server staging. Untuk Debian/Ubuntu, minimal `libnspr4` dan `libnss3`, biasanya juga `libatk-bridge2.0-0`, `libgbm1`, `libxkbcommon0`, `libasound2` dan lain-lain. Alternatifnya, pakai image Docker resmi Puppeteer.
- Pastikan juga hal yang sama di **production** sebelum go-live.
- Jangan kirim isi error mentah (path server, detail stack) ke klien. Kembalikan pesan umum, dan catat detailnya di log server.

**Bukti:** `evidence/RH-16-evidence-RH-16-Lihat-Invoice-toast-….png`, `RH-16-evidence-RH-16-Download-Invoice-toast-….png` di run di atas.

**Cek ulang 2026-11-23 14:30 WIB (developer menyatakan sudah diperbaiki):** **masih gagal**, dengan error yang sama (500, `libnspr4.so` tidak ada).
Run `reports/phbid/run-2026-11-23T07-30-32-191Z/`. Server LAN (192.168.0.233) tidak bisa dijangkau saat itu, jadi tidak bisa dibandingkan.
Yang perlu dicek developer langsung di server staging:
- `ldd /root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome | grep "not found"` harus kosong.
- Proses atau container backend sudah di-restart atau di-redeploy setelah library dipasang.
- Library dipasang di container yang menjalankan API, bukan di host atau di container lain.

**Cek ulang 2026-11-24 14:15 WIB:** **masih gagal**, error sama (500, `libnspr4.so` tidak ada). Run `reports/phbid/run-2026-11-24T07-14-59-913Z/`.

**Cek ulang 2026-11-26 08:28 WIB:** **masih gagal**, error sama (`/view` dan `/download` → 500, `libnspr4.so` tidak ada; layar "Gagal membuka invoice"/"Gagal mengunduh invoice"). Run `reports/phbid/run-2026-11-26T01-27-51-050Z/`. Sudah 4 hari sejak dilaporkan; perlu tindakan DevOps, bukan perbaikan kode.

> **2026-11-26: masalah staging (HTTP 500, `libnspr4.so`) dipindah ke tiket tersendiri QC-046** (di bawah), karena akar, pemilik, dan
> dampaknya berbeda. Isi QC-002 tetap: pesan untuk PDF yang tidak ada (bug kode, 404). Ini terverifikasi diperbaiki di server lokal 19 Nov,
> dan selisihnya dengan panduan dicatat di QC-021. QC-002 dapat ditutup setelah QC-046 beres dan RH-16 di staging diuji ulang.

---

## QC-046 — Staging: Chrome/Puppeteer tidak bisa jalan (`libnspr4.so` tidak ada), semua fitur PDF invoice HTTP 500

| Kolom | Isi |
|---|---|
| ID | QC-046 |
| Nomor uji | 16 (Lihat/Download PDF invoice), 17 (Buat invoice per order), 20 (Buat invoice per periode); ikut memblokir 22 |
| Akun dan organisasi | transporter PT. Saksa Timur Mandiri Jaya Abadi (IK); uji 20: periode 1–31 Okt, Jaya Sakti |
| Klasifikasi | ENVIRONMENT (konfigurasi server/deploy staging, bukan bug kode) |
| Pemilik | DevOps / tim deploy backend |
| Tingkat | Tinggi (usulan): invoice tidak bisa dibuat, dan PDF invoice tidak bisa dibuka atau diunduh. Ini menghalangi uji alur keuangan |
| Pertama terlihat | 2026-11-23 14:24 WIB (sebelumnya dicatat di bawah QC-002) |
| Cek terakhir | **2026-12-08 ±08:40 WIB: masih gagal** di keempat aksi: Lihat, Download, simpan per order, dan simpan per periode, semuanya 500 `libnspr4.so`. Cek ulang sebelumnya: 26 Nov, 27 Nov, 30 Nov, 4 Des, hasilnya sama |

### Langkah
**A. Lihat/Download PDF (uji 16, hanya membaca)**
1. Login transporter di `https://phbid-staging.prahu-hub.com/login`.
2. Buka **Keuangan › Monitoring Invoice**. Di invoice mana pun, klik **Aksi › Lihat Invoice**, lalu **Aksi › Download Invoice**.
3. Di DevTools › Network, lihat `GET /api/vendor/finance/invoices/<id>/view` dan `/download`.

**B. Buat invoice (uji 17 dan 20, menulis data, khusus staging)**
1. Buat invoice per order (contoh: ORDD00002675) atau per periode (1–31 Okt, Jaya Sakti), lalu klik simpan.

### Hasil yang diharapkan
- A: PDF terbuka atau terunduh. Kalau file tidak tersedia, muncul pesan "File PDF belum tersedia" (panduan no. 16).
- B: Invoice tersimpan (panduan no. 17, 20).

### Hasil sebenarnya
| Aksi | Layar | API |
|---|---|---|
| Lihat Invoice | "Gagal membuka invoice" | `GET …/invoices/<id>/view` → **500** |
| Download Invoice | "Gagal mengunduh invoice" | `GET …/invoices/<id>/download` → **500** |
| Simpan invoice per order (uji 17) | gagal, invoice tidak tersimpan | **500** |
| Simpan invoice per periode (uji 20) | gagal, invoice tidak tersimpan | **500** |

Isi respons:
```
{"success":false,"message":"Failed to launch the browser process: Code: 127
stderr: /root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome:
error while loading shared libraries: libnspr4.so: cannot open shared object file: No such file or directory ..."}
```

Bagian lain dari uji 17 dan 20 sudah benar: total yang dikirim, pilihan order, dan total DPP. Yang gagal hanya langkah membuat PDF saat menyimpan.

### Penyebab
Backend membuat PDF dengan Puppeteer, yang menjalankan Chrome headless. Binary Chrome di server/container API staging butuh library sistem
yang belum terpasang (minimal `libnspr4`). Di server lokal (19 Nov) fitur yang sama berjalan, jadi kodenya sudah benar.

### Yang perlu dilakukan
1. Pasang dependensi Chrome headless **di container/proses yang menjalankan API staging**. Untuk Debian/Ubuntu: `libnspr4 libnss3`, biasanya juga
   `libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libgbm1 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libpango-1.0-0 libasound2`.
   Alternatifnya, pakai image Docker resmi Puppeteer.
2. Verifikasi dengan `ldd /root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome | grep "not found"`. Hasilnya harus kosong.
3. Restart atau redeploy backend.
4. Masukkan langkah 1 ke skrip deploy/image, supaya tidak hilang saat redeploy. Terapkan juga di **production** sebelum go-live.
5. (Terkait QC-035) Jangan kirim pesan error mentah (path server, stderr) ke klien.

### Bukti
- Uji 16: `reports/phbid/run-2026-11-23T07-24-19-043Z/`, `run-2026-11-23T07-30-32-191Z/`, `run-2026-11-24T07-14-59-913Z/`,
  `run-2026-11-26T01-27-51-050Z/` (`evidence/RH-16-evidence-RH-16-Lihat-Invoice-toast-….png`, `…Download-Invoice-toast-….png`).
- Uji 17: `reports/phbid/run-2026-11-25T05-34-25-395Z/`. Uji 20: `reports/phbid/run-2026-11-25T05-36-16-484Z/`.
- Cek ulang 8 Des: `data/extracts/qc046-recheck-20261208/`. Isinya screenshot RH-16, RH-17, dan RH-20, hasil JSON, serta `admin-invoice-pdf.json`.

### Risiko: rilis bersama QC-036
Saat ini simpan invoice selalu dibatalkan karena error PDF, jadi **belum ada invoice baru yang tersimpan**.
Begitu QC-046 diperbaiki, invoice akan benar-benar mulai tersimpan. Hasil cek QC-036 pada 8 Des: form dan payload frontend sudah memakai
DPP + PPN − PPh (FIXED). Yang belum teruji adalah **validasi di server**, yaitu apakah server menolak total yang salah. Pengujian itu
baru bisa dilakukan kalau simpan sudah berhasil. Usulan: setelah QC-046 beres, uji ulang 17/20 sekaligus validasi server QC-036.

### Setelah diperbaiki, QA akan menguji ulang
Uji 16 (hanya membaca), lalu 17 dan 20 (menulis di staging, data diberi tag QA-TEST), dan 22 kalau PDF bisa dibuka.
Hasil uji 16 sekaligus menjawab QC-021 (yang muncul PDF atau pesan "File PDF belum tersedia").

---

## QC-036 — Buat Invoice V2: Total Harga = DPP + PPN, PPh tidak dikurangi (legacy: DPP + PPN − PPh)

| Kolom | Isi |
|---|---|
| ID | QC-036 |
| Nomor uji | 20 (Buat invoice per periode); berdampak ke 17 (order ber-PPh) dan 22 (invoice PPh) |
| Akun dan organisasi | transporter PT. Saksa Timur Mandiri Jaya Abadi (IK); shipper PT. Jaya Sakti Mandiri Abadi |
| Klasifikasi | BUG — rumus dikonfirmasi 2026-11-26: **Total = DPP + PPN − PPh** (sebelumnya LIKELY_BUG / BA_PO_CLARIFICATION; acuan legacy Laut & Darat dibandingkan 26 Nov) |
| Tingkat | Tinggi (usulan): nilai tagihan lebih besar sebesar PPh untuk setiap invoice ber-PPh (contoh: Rp 490.004 pada satu invoice periode) |
| Status | Disampaikan ke tim developer 2026-11-26, menunggu perbaikan |
| Cakupan | Hanya invoice **baru** yang dibuat di V2. Invoice hasil migrasi (termasuk "rumus lama" Darat Jul 2022 – Mei 2024, PPh ditambah) **jangan diubah** — ditangani terpisah di QC-053 |

### Langkah
1. Login transporter → **Invoice › Monitoring Invoice**.
2. Buat invoice untuk order ber-PPN/PPh. **Kedua jalur terdampak**:
   - per order, mis. **ORDL00001470** (`/vendor-portal/order/96d77c8f-98a8-50ab-bfdf-f5551d3b5216/proses-invoice/buat-invoice`) — bagian A/B;
   - Invoice Per Periode (uji 20; 1–31 Okt 2026, PT. Jaya Sakti Mandiri Abadi) — bagian C.
3. Lihat bagian **Informasi Harga** (PPN % dan PPh % terkunci, diambil dari order).
4. Klik **Lanjutkan** › simpan, lalu lihat isi request di DevTools › Network.

### Hasil yang diharapkan
Total Harga = **DPP + PPN − PPh − Diskon**, sama seperti legacy Laut dan Darat, dan sama di layar, request simpan, validasi server, dan API `invoice-detail`.

### Hasil sebenarnya
**A. Nilai sama di tiga sistem (26 Nov, form diisi tanpa disimpan): DPP 4.230.000, PPN 1,1%, PPh 2%**

| | Legacy Laut (order 1470) | Legacy Darat (order 2673: 2.050.000 + biaya lainnya 2.180.000)¹ | V2 (ORDL00001470) |
|---|---|---|---|
| DPP | 4.230.000 | 4.230.000 | 4.230.000 |
| PPN 1,1% | + 46.530 | + 46.530 | + 46.530 |
| PPh 2% | − 84.600 | − 84.600 | − 84.600 (tampil) |
| **Total** | **4.191.930** | **4.191.930** | **4.276.530** |

¹ Biaya lainnya 2.180.000 sengaja ditambahkan agar DPP legacy Darat = 4.230.000, sama dengan Laut/V2. Order yang sama tanpa tambahan ada di bagian B.

**B. Order yang sama di legacy Darat dan V2 (ORDD00002673 / 20261103-46401): DPP 2.050.000, PPN 0,99%, PPh 9,89%**

| | Legacy Darat | V2 form | V2 API `invoice-detail` |
|---|---|---|---|
| Total | 1.867.550 | **2.070.295** | 1.867.550 |

**C. Uji 20 (25 Nov), invoice per periode: DPP 24.500.200, PPN 11%, PPh 2%**
- Layar: DPP 24.500.200, PPN 2.695.022, PPh − 490.004, **Total Harga 27.195.222**.
- Request simpan: `totalHarga: 27195222`. **Lolos validasi server**; simpan baru gagal di tahap pembuatan PDF (QC-046), jadi **belum ada invoice tersimpan dengan total salah**. Begitu QC-046 diperbaiki, setiap invoice ber-PPh akan tersimpan kelebihan → sebaiknya QC-036 diperbaiki **bersamaan/sebelum** QC-046 dirilis.
- Seharusnya: 24.500.200 + 2.695.022 − 490.004 = **26.705.218** (selisih Rp 490.004).

Inkonsistensi di V2 sendiri: layar menampilkan "PPh − Rp…" dan API `invoice-detail` mengurangi PPh, tetapi Total Harga di form dan validasi server tidak.

### Dugaan penyebab (belum diverifikasi)
Rumus total di form Buat Invoice (per order dan per periode) = DPP + PPN − Diskon; PPh hanya ditampilkan. Validasi server
("Total perhitungan tidak sesuai", uji 19) memakai rumus yang sama, sehingga total tanpa potongan PPh diterima.

### Saran perbaikan
1. Frontend (per order & per periode): Total Harga = DPP + PPN − PPh − Diskon.
2. Backend: validasi `totalHarga` dengan rumus yang sama (tolak DPP + PPN bila PPh > 0).
3. Pastikan PDF invoice dan API `invoice-detail` memakai rumus yang sama.
4. Cek invoice V2 **baru** yang sudah tersimpan dengan PPh > 0 (bila ada) — totalnya perlu dikoreksi. Jangan sentuh invoice migrasi (QC-053).

### Bukti
- `data/extracts/invoice-same-values-legacy-laut.png`, `…-legacy-darat.png`, `…-v2.png` (tabel A).
- `reports/phbid/run-2026-11-25T05-36-16-484Z/` (uji 20: `evidence/RH-20-evidence-RH-20-konfirmasi-….png`, `…-hasil-….png`).

### Catatan
- Kolom % di legacy Laut hanya menerima 1 desimal (mask `99[,9]`), Darat 2 desimal; V2 mengunci % dari order. Tidak mempengaruhi tiket ini.
- Order tanpa PPN/PPh (uji 17, ORDD00002675) tidak terdampak: total = DPP di V2 dan legacy.
- Acuan rumus dikonfirmasi 2026-11-26: DPP + PPN − PPh (sama dengan legacy).

### Recheck 2026-12-08 (staging) — semua poin FIXED
| Yang dicek | Hasil | Status |
|---|---|---|
| Form per order ORDL00001470 (DPP 4.230.000, PPN 1,1%, PPh 2%) | Total Harga **4.191.930** = legacy | ✅ FIXED |
| Form per order ORDD00002673 (DPP 2.050.000, PPN 0,99%, PPh 9,89%) | Total Harga **1.867.550** = legacy & API `invoice-detail` | ✅ FIXED |
| Form per periode 1–31 Okt 2026, PT. Jaya Sakti Mandiri Abadi (3 order, DPP 24.500.200) | Total Harga **26.705.218** (sebelumnya 27.195.222) | ✅ FIXED |
| Request simpan per order (POST dicegat di browser, tidak terkirim) | `totalHarga: 4191930`, `ppn: 1.1`, `pph: 2` | ✅ FIXED |
| Validasi server: POST sungguhan ORDL00001470 dengan `totalHarga` diubah ke 4.276.530 (DPP + PPN), nomor `QA-TEST-202612080145-QC036` | **HTTP 422** `"Total perhitungan tidak sesuai"` (`TOTAL_MISMATCH`), invoice tidak tersimpan | ✅ FIXED |

Bukti: `tests/discovery/qc036-recheck|qc036-periode|qc036-payload|qc036-server.discovery.spec.ts`; `data/extracts/qc036-recheck/`.

---

## QC-053 — Uji 22: konfirmasi kriteria "78 invoice rumus lama"; 144 invoice migrasi tidak dapat diverifikasi (PDF legacy hilang/tertimpa)

| Kolom | Isi |
|---|---|
| ID | QC-053 |
| Nomor uji | 22 (Periksa invoice dengan PPh, 78 invoice rumus lama) |
| Akun | platform_admin (V2 dan legacy demo Darat/Laut) |
| Klasifikasi | BA_PO_CLARIFICATION / TEST_DATA (bukan bug V2) |
| Tingkat | Rendah (usulan) |
| Status | Dibuat 2026-11-26 (diperbarui setelah pengecekan penuh), belum disampaikan |

### Langkah (QA, hanya GET)
1. V2: `GET /api/monitoring-invoice` (327 invoice, `totalHarga`) + `GET /api/order/:id` (legacyNo, ppn, pph).
2. Legacy demo: `order/uploadinvoice/{id}` (Laut) / `home/uploadinvoice/{id}` (Darat) → unduh PDF invoice → baca Total, Diskon, PPN, PPh, Grand Total.
3. Cocokkan per invoice: nomor invoice + ORDER ID di PDF = order V2.

### Hasil
| Hasil | Jumlah |
|---|---|
| Total V2 = Grand Total legacy (rumus legacy biasa) | 118 |
| Total V2 = Grand Total legacy, **rumus lama: PPh DITAMBAH** (semua Darat, invoice Jul 2022 – Mei 2024) | 65 |
| Total V2 ≠ legacy | **0** |
| Tidak bisa diverifikasi | 144 |

Rumus lama Darat: Grand Total = Total + PPN + PPh − Diskon (contoh ORDD00000285: 15.000.000 + 750.000 + 450.000 = 16.200.000).
Sejak Mar 2025 Darat, dan Laut seluruhnya: Grand Total = Total − Diskon + PPN − PPh. V2 menyimpan total lama apa adanya → sesuai harapan uji 22.

Catatan:
- Ke-65 order rumus lama di V2 punya `ppn` = 0 dan `pph` = 0 di order (di legacy pajak diisi saat buat invoice). Rincian pajak invoice lama tidak ada di V2.
- Tidak bisa diverifikasi: 66 order tanpa PDF invoice di legacy; 49 PDF di order legacy bernomor lain; 29 PDF tertimpa — file legacy disimpan sebagai `Invoice <nomor> <vendor>.pdf`, jadi invoice lain/biaya tambahan dengan nomor sama menimpa file (8 di antaranya tertimpa PDF Biaya Tambahan order yang sama); 3 link PDF ke host `lautdemo.prahu-hub.com` yang tidak ada.
- Daftar per invoice: `data/extracts/rh22-cek-invoice-migrasi.csv`.

### Yang diminta dari developer
1. Kriteria/query angka **78**. QA menemukan 65 invoice rumus lama yang terverifikasi; 20 invoice Darat lain dari periode yang sama tidak punya PDF. Apakah 78 = 65 + 13 dari kelompok itu?
2. Total asli untuk 144 invoice yang tidak bisa diverifikasi (ekspor tabel invoice legacy, atau akses SELECT-only).
3. Apakah rincian PPN/PPh invoice lama perlu tampil di V2 (saat ini tidak ada halaman detail invoice dan PDF HTTP 500, QC-046)?

### Terkait
QC-036 (rumus invoice baru di V2), QC-046 (PDF HTTP 500).

---

## QC-022 — Data Barang kosong pada order Laut hasil migrasi berstatus "Isi Data Muatan" (legacy PACKING_LIST)

Sumber: run `reports/phbid/run-2026-11-19T07-37-55-524Z/` (RH-07) dan discovery `data/extracts/discovery-qc022*.json` (2026-11-19).

| Kolom | Isi |
|---|---|
| ID | QC-022 |
| Nomor uji | 7 (Cari order lama di daftar order: order tampil dengan pengirim, penerima, barang, armada) |
| Akun dan organisasi | admin platform – Platform |
| Klasifikasi | MIGRATION_DIFFERENCE_PENDING (kandidat bug migrasi; perlu konfirmasi developer) |
| Tingkat | Sedang (usulan) — data barang tidak tampil pada sekitar 145 order Laut; order lain tetap bisa dibuka dan tidak ada error. Turun ke Rendah / bukan bug bila memang by design (lihat "Pertanyaan") |

### Prasyarat
- Order Laut hasil migrasi yang di legacy berstatus `PACKING_LIST`. Di V2 statusnya **Isi Data Muatan** (`ISI_DATA_MUATAN`).
- Menurut ekstrak legacy ada **145 order** dengan status ini. Contoh: ORDL00001119, ORDL00001298, ORDL00001350, ORDL00000283.

### Langkah
1. Buka `https://phbid-staging.prahu-hub.com/login`, login sebagai admin platform.
2. Buka menu **Order**, klik **Filter**, isi ID Order `ORDL00001119`, klik **Terapkan**.
3. Buka detail order (badge status di kanan atas: **Isi Data Muatan**).
4. Gulir ke bagian **Data Barang**. Klik judul **Kontainer 1**, **Kontainer 2**, **Kontainer 3**.
5. Sebagai pembanding, buka order Laut berstatus lain, misalnya `ORDL00001489` (Proses Pengiriman) atau `ORDL00000001` (Menunggu Konfirmasi).

### Hasil yang diharapkan
Bagian Data Barang menampilkan barang order tersebut (minimal deskripsi barang dari legacy). Panduan no. 7: "Order tampil dengan pengirim, penerima, barang, armada".

### Hasil sebenarnya
- ORDL00001119: Data Barang **hanya berisi judul "Kontainer 1/2/3"**, tanpa nomor DO, deskripsi, berat, ataupun tabel barang. Judulnya juga tidak bisa dibuka. Di legacy, order ini (ID 1119, No. Order Lama 20250912-06513) mencatat Deskripsi Barang **"Sembako"** dengan 3 x 20 DRY.
- Bagian lain order ini tampil normal: pengirim, 3 titik bongkar, vendor dan harga, jadwal kapal.
- Cakupan pengecekan (discovery 2026-11-19, hanya baca):

| Kelompok order Laut | Dicek | Data Barang kosong |
|---|---|---|
| Legacy `PACKING_LIST` / V2 Isi Data Muatan (direct dan connecting) | 20 | **20** |
| Status lain (PENDING, DONE, CANCEL, REJECTED, SHIPPER_VALIDATED, dsb.) | 20 | 0 |

  Order berstatus lain menampilkan "Deskripsi Barang" per kontainer (contoh ORDL00000001: "Bawang Merah") atau tabel SKU/Nama Barang (contoh ORDL00001489: "Ban Mobil").

### Bukti
- `evidence/RH-07-evidence-RH-07-detail-ORDL00001119-….png` — detail order, bagian Data Barang hanya berisi judul kontainer.
- `evidence/RH-07-evidence-RH-07-detail-ORDL00001489-….png` — pembanding, barang tampil dalam tabel.
- Daftar 20 order yang dicek: `data/extracts/discovery-qc022-codes.json` (Isi Data Muatan) dan `discovery-qc022.json` (status lain).

### Dugaan penyebab (belum diverifikasi)
Di legacy, `PACKING_LIST` berarti rincian muatan per kontainer belum diisi, tetapi deskripsi barang di tingkat order sudah ada (`Deskripsi_Barang`). Kemungkinan ETL hanya memindahkan barang dari rincian muatan per kontainer, sehingga order yang belum punya rincian tidak mendapat barang sama sekali, dan deskripsi di tingkat order tidak ikut dipindah atau tidak ditampilkan.

### Pertanyaan untuk developer/BA
- Apakah Data Barang yang kosong pada status Isi Data Muatan memang by design (shipper belum mengisi muatan)? Kalau ya, apakah deskripsi barang legacy tetap perlu ditampilkan atau disimpan?
- Apakah `Deskripsi_Barang` legacy untuk 145 order ini ada di database V2?

### Hasil perbandingan detail order legacy vs V2 (2026-11-23, staging; 5 order per status, 125 order)

Sumber: `data/extracts/perbandingan-detail-order.xlsx` (sheet "Ringkasan per kolom", "Per status", "Detail per order"),
run `reports/phbid/run-2026-11-23T03-36-06-861Z/` (DETAIL-COMPARE-laut / -darat, temuan QC-034 / QC-033).

**Inti QC-022 dipertajam:**
- Order yang **di legacy pun belum punya rincian muatan** — Laut status "Order Baru" (5/5) dan Darat status "Proses Order" (5/5) —
  di V2 tampil tanpa barang sama sekali. Contoh: ORDL00001119 = legacy 20250912-06513 (Order Baru): legacy hanya punya
  "Deskripsi Umum Barang: Sembako", tanpa Data Muatan.
- Yang hilang di V2 adalah **"Deskripsi Umum Barang"** (tingkat order) — tidak tampil di halaman V2 pada 64/80 order Laut dan
  41/45 order Darat, **di semua status** (yang "tampil" hanya kebetulan sama dengan nama barang). Untuk order yang belum punya
  rincian muatan, akibatnya Data Barang V2 kosong total.
- Rincian muatan (jenis muatan) yang ada di legacy **tampil** di V2 (Laut 75/75, Darat 40/40). ORDD00000652 (Darat, Ditolak)
  perlu dicek terpisah (legacy "Sapi Kupang", V2 hanya "Armada 1").

**Asumsi QA (keputusan user 2026-11-23):** `Deskripsi Umum Barang` legacy dianggap **sudah ikut dimigrasi** ke database V2.
Jadi QC-022 dilaporkan sebagai **masalah tampilan**. Datanya ada, tetapi detail order V2 tidak menampilkannya.

**Hasil yang diharapkan (diperbarui):** detail order V2 menampilkan Deskripsi Umum Barang dari legacy untuk semua status.
Untuk order yang belum punya rincian muatan (Laut Order Baru, Darat Proses Order), Data Barang minimal menampilkan deskripsi ini.
Contoh: ORDL00001119 menampilkan "Sembako".

**Permintaan ke developer:** tampilkan Deskripsi Umum Barang di detail order V2 untuk semua status.
Kalau ternyata kolom ini tidak ada di database V2, mohon kabari, karena itu berarti data hilang saat migrasi dan tingkat tiket naik.

### Tambahan 2026-11-23 (staging)
- Juga terjadi pada order **Darat**: `ORDD00000652` (status Ditolak; legacy Deskripsi Barang "Sapi Kupang") — Data Barang hanya berisi judul
  "Armada 1" tanpa isi. Bukti: `evidence/RH-07-evidence-RH-07-detail-ORDD00000652-….png` (run `run-2026-11-23T01-37-56-691Z`).
  Pola Darat belum dipetakan (baru 1 order); ORDL00001119 tetap kosong di staging.

### Belum dicek
- Pola untuk order Darat (baru 1 order ditemukan, lihat di atas).
- Tampilan dari sisi shipper dan transporter untuk order yang sama.
- Isi database secara langsung (tidak ada akun DB read-only).

---

## QC-049 — ORDL00001172: status order di legacy tidak konsisten (daftar "Order Selesai", detail "Dooring"), V2 menampilkan "Proses Pengiriman"

| Bagian | Nilai |
|---|---|
| ID | QC-049 (ditambahkan 2026-11-25, belum disampaikan) |
| Akun dan organisasi | admin platform – Platform (V2 dan legacy Laut) |
| Klasifikasi | MIGRATION_DIFFERENCE_PENDING (status hasil migrasi; sumber status legacy perlu dipastikan) |
| Tingkat | Rendah (usulan) — 1 dari 1.477 order Laut; data lain order ini tampil benar. Naik bila ternyata ada order lain dengan pola yang sama |
| Lingkungan | V2 staging `https://phbid-staging.prahu-hub.com`; legacy Laut `https://phbidlautdemo.prahu-hub.com/` |

### Ringkasan
Order Laut ORDL00001172 (No. Order Lama 20251107-06502) tampil **"Order Selesai"** di **daftar** order legacy, tetapi **halaman detail**
order legacy yang sama menampilkan **"Dooring : Pengiriman sedang diproses."** V2 menampilkan **"Proses Pengiriman"** dan ketiga unit di Penugasan
Tracking masih **"Dalam Perjalanan"** (status API `DOORING`), jadi V2 mengikuti halaman detail legacy, bukan daftar order. Ini satu-satunya order Laut yang status V2-nya tidak sesuai
status daftar order legacy.

### Data order
| Bagian | Nilai |
|---|---|
| ID Order V2 | ORDL00001172 |
| No. Order Lama / ID legacy | 20251107-06502 / 1172 (LAUT) |
| Tanggal dibuat | 07/11/2025 13:37 |
| Shipper | PT. Cipta Karya Abadi Sejahtera Sentora Mujur Selalu |
| Rute | Dobo → Bitung, multidrop 3 bongkar, 3 × 20 DRY, kapal KM. Anjasmara |
| Kontainer | EMCU2830001, EMCU0273441, EMCU1083732 |

### Langkah reproduksi

**A. Legacy — daftar order**
1. Buka `https://phbidlautdemo.prahu-hub.com/` dan login sebagai admin.
2. Klik menu **DAFTAR ORDER**.
3. Cari nomor order `20251107-06502`.
4. Lihat kolom **Status** di baris order tersebut → **ORDER SELESAI**.

**B. Legacy — detail order**
5. Pada baris yang sama, buka **detail order** (halaman "ID ORDER : 20251107-06502").
6. Di kartu **DETAIL ORDER**, lihat kotak hijau di bawah "Catatan Untuk Transporter" → **"Dooring : Pengiriman sedang diproses."**
7. Gulir ke **3. STATUS PENGIRIMAN → DATA TRACKING**. Entri paling atas (terbaru) adalah **"Dooring 1 (3/3) - 22/11/2025"**,
   padahal di bawahnya ada entri yang tanggalnya lebih baru, misalnya "Dooring 3 (3/3) - 30/11/2025".
8. Perhatikan bagian **4. PENILAIAN ORDER** **tidak ada** (pada order yang benar-benar selesai bagian ini muncul).

**C. V2 — detail order**
9. Buka `https://phbid-staging.prahu-hub.com/login`, login sebagai admin platform.
10. Klik menu **Order** → **Filter** → isi ID Order `ORDL00001172` → **Terapkan**.
11. Buka detail order. Badge status di kanan atas kartu **Jenis Pengiriman dan Rute** → **Proses Pengiriman**.

**D. V2 — penugasan tracking**
12. Klik menu **Penugasan Tracking** → klik **Filter** → isi kolom **ID Order** dengan `ORDL00001172` → klik **Terapkan**.
13. Muncul 3 baris (3 kontainer). Kolom **Status** ketiganya **"Dalam Perjalanan"**, dengan tahapan:
    - EMCU2830001 → **Selesai Muat**
    - EMCU0273441 → **Selesai Bongkar 3**
    - EMCU1083732 → **Selesai Bongkar 3**

    Dua kontainer sudah "Selesai Bongkar 3" (bongkar terakhir dari 3 titik) tetapi tetap "Dalam Perjalanan"; satu kontainer baru "Selesai Muat".

**E. Pembanding (order yang benar)**
14. Ulangi langkah 3–11 untuk `20251107-06506` / **ORDL00001176** (shipper, rute, dan tanggal sama):
    - Legacy daftar: **ORDER SELESAI**; legacy detail: **"Order Selesai : Order telah selesai."**; bagian **4. PENILAIAN ORDER** ada;
      entri tracking teratas **"Dooring 3 (3/3)"** (bongkar terakhir).
    - V2: badge **Terkirim** (status `SELESAI`), tracking semua unit **Selesai**.

### Hasil yang diharapkan
Aturan status PHBID V2 **belum final dan memang tidak akan sama** dengan legacy Laut/Darat (catatan user 2026-11-25), jadi tiket ini
**tidak menuntut status V2 sama dengan legacy**. Yang diharapkan: satu order legacy dipetakan ke status V2 dengan aturan yang sama seperti
order lain yang kondisi legacy-nya sama. Saat ini 227 order Laut "Order Selesai" menjadi Selesai, sedangkan order ini tidak.

### Hasil sebenarnya
| Tempat | Status |
|---|---|
| Legacy — daftar order | **ORDER SELESAI** |
| Legacy — detail order | **Dooring : Pengiriman sedang diproses.** (tanpa Penilaian Order) |
| V2 — detail order | **Proses Pengiriman** |
| V2 — penugasan tracking | 3 unit **Dalam Perjalanan** (API `DOORING`); tahapan: Selesai Muat, Selesai Bongkar 3, Selesai Bongkar 3 |

- Sudah begini di semua snapshot V2 yang dicek (19, 23, 25 Nov 2026). Daftar order legacy sudah "Order Selesai" sejak ekstrak 17 Nov,
  jadi **bukan perubahan data setelah migrasi**.
- Seluruh order Laut "Order Selesai" di legacy: **227 → V2 Selesai**, **1 (order ini) → V2 Proses Pengiriman**.

### Dugaan penyebab (perlu dikonfirmasi developer)
Tracking order ini diinput tidak berurutan: entri yang **terakhir diinput** adalah "Dooring 1" (22/11/2025), bukan bongkar terakhir
"Dooring 3". Halaman detail legacy dan migrasi V2 tampaknya mengambil status dari **entri tracking terakhir** (→ Dooring), sedangkan
daftar order legacy mengambil dari **status order** (`DONE` → Order Selesai). Pada ORDL00001176 entri terakhir adalah "Dooring 3",
sehingga keduanya sama-sama Selesai.

### Pertanyaan ke developer
1. Dari kolom/tabel mana migrasi menentukan status order Laut dan status tracking unit? Apakah dari entri tracking terakhir?
2. Kenapa tahapan tracking V2 berbeda antar kontainer (Selesai Muat vs Selesai Bongkar 3), padahal di legacy ketiganya tercatat
   "Dooring 1 (3/3)"?
3. Apakah dugaan di atas benar? Bila ya, mohon cek apakah ada order lain (Laut atau Darat) yang entri tracking terakhirnya bukan
   tahap akhir — dari ekstrak, hanya order ini yang statusnya berbeda, tetapi pengecekan QA terbatas pada data yang terlihat di UI.
4. Bila status yang benar adalah Selesai: perbaiki status order dan tracking ORDL00001172 di V2 (perbaikan data, bukan perubahan kode).

### Bukti
Run `reports/phbid/run-2026-11-25T06-56-53-356Z/evidence/` (2026-11-25 13:57 WIB, hanya baca):
- `DISC-QC049-evidence-QC049-legacy-detail-ORDL00001172-….png` — detail legacy: "Dooring : Pengiriman sedang diproses.", tracking teratas "Dooring 1 (3/3)".
- `DISC-QC049-evidence-QC049-v2-detail-ORDL00001172-….png` — detail V2: badge "Proses Pengiriman".
- `DISC-QC049-evidence-QC049-legacy-detail-ORDL00001176-….png` dan `…-v2-detail-ORDL00001176-….png` — pembanding: "Order Selesai" / "Terkirim".
- Data: `data/extracts/legacy-laut-order.json` dan `legacy-2026-11-17/legacy-laut-order.json` (ID 1172: Status "ORDER SELESAI", status_order "DONE"),
  `data/extracts/v2-orders.json` (status `PROSES_PENGIRIMAN`), `data/extracts/v2-penugasan.json` (3 baris `DOORING`), `data/extracts/discovery-qc049.json`.
- Run `reports/phbid/run-2026-11-25T07-02-52-415Z/evidence/` (14:02 WIB): `DISC-QC049-evidence-QC049-v2-penugasan-ORDL00001172-….png` —
  Penugasan Tracking difilter ID Order, 3 baris "Dalam Perjalanan"; `…-v2-penugasan-filter-ORDL00001172-….png` — isian filter.

### Belum dicek
- Tangkapan layar daftar order legacy (status "ORDER SELESAI" diambil dari ekstrak daftar order, bukan screenshot).
- Tampilan dari sisi shipper dan transporter.

---

## QC-050 — Data order lama tidak tampil di halaman Detail Order V2 (barang, deskripsi umum barang, kemasan, pengirim)

| Bagian | Nilai |
|---|---|
| ID | QC-050 (ditambahkan 2026-11-25, **disampaikan ke developer 2026-11-25**). Menggabungkan QC-022, QC-015, QC-033, QC-034 |
| Akun dan organisasi | admin platform – Platform (V2); admin legacy Laut dan Darat (pembanding) |
| Halaman | V2: **Order → Detail Order** (`/order/<id>`), bagian **Data Pengirim** dan **Data Barang** |
| Klasifikasi | MIGRATION_DIFFERENCE_PENDING — data ada di legacy, tidak tampil di V2 |
| Tingkat | Sedang (usulan) — terjadi pada order lama Laut dan Darat di hampir semua status; data lain order tetap tampil dan tidak ada error |
| Lingkungan | V2 staging `https://phbid-staging.prahu-hub.com`; legacy Laut `https://phbidlautdemo.prahu-hub.com/`; legacy Darat `https://phbiddaratdemo.prahu-hub.com/` |

### Catatan tentang status
Aturan status PHBID V2 belum final dan tidak akan sama dengan legacy. **Status di tiket ini hanya untuk menunjukkan di mana data tidak tampil**,
bukan meminta status V2 disamakan dengan legacy.

### Cara pengecekan
Untuk **5 order per status legacy** (Laut 16 status = 80 order; Darat 9 status = 45 order), halaman Detail Order legacy dan halaman
Detail Order V2 dari order yang sama dibuka dan dibandingkan kolom per kolom (2026-11-25, hanya baca). Angka "4/5" = 4 dari 5 order yang dicek.

### Ringkasan
| # | Data | Di legacy | Di V2 | Status V2 yang terkena |
|---|---|---|---|---|
| A | **Data Barang kosong total** | Ada deskripsi barang | Bagian Data Barang hanya berisi judul "Kontainer n"/"Armada n" | Hanya **Isi Data Muatan** (+1 order Ditolak) |
| B | **Deskripsi Umum Barang** | Ada di kartu Detail Order | Tidak tampil di mana pun | **Semua status** |
| C | **Kemasan muatan** | Ada per jenis muatan (SAK, KARTON, …) | Tidak tampil | **Semua status** yang punya muatan |
| D | **Pengirim** | Nama perusahaan pengirim + PIC | Darat: Pengirim "-". Laut: Pengirim berisi nama PIC, PIC Pengirim kosong | **Semua status** |

---

### A. Data Barang kosong total

**Langkah**
1. Login V2 sebagai admin platform.
2. Klik menu **Order** → **Filter** → isi **ID Order** `ORDL00001119` → **Terapkan** → buka detail order.
3. Gulir ke bagian **Data Barang**.
4. Bandingkan dengan legacy Laut: **DAFTAR ORDER** → cari `20250912-06513` → buka detail → kartu **DETAIL ORDER**, baris **Deskripsi Umum Barang**.
5. Ulangi untuk Darat: V2 `ORDD00000041` vs legacy Darat `20220316-00620`.

**Hasil yang diharapkan:** bagian Data Barang menampilkan barang order, minimal Deskripsi Umum Barang dari legacy.

**Hasil sebenarnya:** Data Barang hanya berisi judul "Kontainer 1/2/3" (Laut) atau "Armada 1" (Darat), tanpa nomor DO, deskripsi, berat, atau tabel barang.

| Status legacy | Status V2 | Kosong | Contoh (V2 / legacy) | Barang di legacy |
|---|---|---|---|---|
| Laut **Order Baru** | **Isi Data Muatan** | 5/5 | ORDL00001119 / 20250912-06513 | "Sembako" |
| Laut Order Baru | Isi Data Muatan | | ORDL00000012 / 20230818-02402 | "Barang atau komoditas dalam pengertian ekonomi…" |
| Darat **Proses Order** | **Isi Data Muatan** | 5/5 | ORDD00000041 / 20220316-00620 | "Sapi Kupang" |
| Darat Order Ditolak | Ditolak | 1 order | ORDD00000652 / 20221107-23702 | "Sapi Kupang" |
| Semua status lain | – | 0 | – | barang tampil |

- Order di status ini **di legacy pun belum punya rincian muatan**; yang ada hanya Deskripsi Umum Barang (lihat B). Karena V2 tidak menampilkan
  Deskripsi Umum Barang, Data Barang jadi kosong total.
- Perkiraan jumlah terdampak: seluruh order berstatus **Isi Data Muatan = 386** (145 Laut + 241 Darat).
- ORDD00000652 (Ditolak) adalah pengecualian: legacy punya muatan, tetapi V2 tetap kosong. Mohon dicek tersendiri.

---

### B. Deskripsi Umum Barang tidak tampil

**Langkah**
1. Legacy Darat: **DAFTAR ORDER** → cari `20220314-00301` → buka detail → kartu **DETAIL ORDER**, baris **Deskripsi Umum Barang**:
   "Bahan pangan yang dikirimkan adalah bantuan untuk masa PPKM di kota Ja…".
2. V2: **Order** → **Filter** → **ID Order** `ORDD00000001` → **Terapkan** → buka detail.
3. Cari teks tersebut di seluruh halaman (Jenis Pengiriman dan Rute, Data Pengirim, Data Penerima, Data Barang).

**Hasil yang diharapkan:** Deskripsi Umum Barang dari legacy tampil di detail order V2.

**Hasil sebenarnya:** teks tidak ditemukan di halaman V2. Data Barang hanya berisi nama barang per armada ("Makanan Ringan", "BERAS", dll.).

| Sistem | Status legacy → V2 | Tidak tampil |
|---|---|---|
| Laut | Proses Validasi → Menunggu Konfirmasi | 3/5 |
| Laut | Proses Perjanjian → Review Order | 4/5 |
| Laut | Order Baru → Isi Data Muatan | 5/5 |
| Laut | Konfirmasi Unit → Menunggu Penugasan | 5/5 |
| Laut | Proses Penugasan → Proses Pengiriman | 5/5 |
| Laut | Stuffing / Ambil Kontainer / Kapal Berlayar / Kapal Sandar / Dokumen Dikirim / SJ Diterima Agen / Rencana Dooring / Dooring → Proses Pengiriman | 3–4/5 per status |
| Laut | Order Selesai → Selesai | 4/5 |
| Laut | Dibatalkan → Dibatalkan | 4/5 |
| Laut | Order Ditolak → Ditolak | 5/5 |
| Darat | Proses Validasi → Menunggu Konfirmasi | 5/5 |
| Darat | Proses Perjanjian → Review Order | 5/5 |
| Darat | Proses Order → Isi Data Muatan | 5/5 |
| Darat | Konfirmasi Armada → Menunggu Penugasan | 5/5 |
| Darat | Proses Penugasan → Ditugaskan | 4/5 |
| Darat | Proses Pengiriman → Proses Pengiriman | 4/5 |
| Darat | Order Selesai → Selesai | 4/5 |
| Darat | Dibatalkan → Dibatalkan | 5/5 |
| Darat | Order Ditolak → Ditolak | 4/5 |

Total: Laut 64/80, Darat 41/45. Order yang dihitung "tampil" hanya karena deskripsinya kebetulan sama dengan nama barang.

Contoh lain: ORDL00000033 / 20230822-02601 ("Barang sangat berat dan mudah pecah…"), ORDL00000004 / 20230816-02603 ("Segera kirim"),
ORDD00000048 / 20220317-00607 ("Sapi Kupang").

---

### C. Kemasan muatan tidak tampil

**Langkah**
1. Legacy Darat: buka detail order `20220314-00301` → bagian data muatan → kolom **Kemasan**: "KARTON", "LEMBAR".
2. V2: buka detail `ORDD00000001` → bagian **Data Barang**.

**Hasil yang diharapkan:** jenis kemasan per barang tampil.

**Hasil sebenarnya:** Data Barang V2 hanya menampilkan Nomor DO, Deskripsi Barang, Berat, Kubikasi. Kemasan tidak tampil.

| Sistem | Status legacy → V2 | Tidak tampil |
|---|---|---|
| Laut | semua 15 status yang punya muatan (Order Baru tidak punya muatan) | 3–5/5 per status, total 66/75 |
| Darat | semua 8 status yang punya muatan (Proses Order tidak punya muatan) | 4–5/5 per status, total 35/40 |

Contoh: ORDL00000033 / 20230822-02601 (legacy "SAK, LEMBAR"), ORDL00000002 / 20230816-02601 ("SAK"), ORDD00000022 / 20220316-00701 ("KOLI, KARTON"),
ORDD00000003 / 20220314-00303 ("LEMBAR").

---

### D. Data Pengirim tidak lengkap

**Langkah — Darat**
1. Legacy Darat: buka detail order `20220314-00301` → nama perusahaan pengirim: **PT. Rizky Spare Parts Computer**.
2. V2: buka detail `ORDD00000001` → bagian **Data Pengirim**.

**Hasil sebenarnya (Darat):** baris **Pengirim** = "-"; **PIC Pengirim** terisi benar ("Pak Sulaiman").

**Langkah — Laut**
1. Legacy Laut: buka detail order `20230822-02601` → pengirim **PT. Katalisator Asa Indonesia - Manuva**, PIC pemuatan **pras**.
2. V2: buka detail `ORDL00000033` → bagian **Data Pengirim**.

**Hasil sebenarnya (Laut):** baris **Pengirim** = "pras" (nama PIC), baris **PIC Pengirim** = "-". Nama perusahaan pengirim tidak tampil.

**Hasil yang diharapkan:** Pengirim = nama perusahaan pengirim dari legacy; PIC Pengirim = nama PIC dari legacy.

| Sistem | Status yang terkena | Jumlah |
|---|---|---|
| Darat | semua 9 status (Proses Validasi s.d. Order Ditolak) | 45/45 — Pengirim kosong |
| Laut | semua 16 status | 80/80 — PIC Pengirim kosong; 79/80 Pengirim berisi nama PIC |

Contoh lain Darat: ORDD00000022 (legacy "PT. BID OWNER JAYA"), ORDD00000048 ("PT. IKHLAS JAYA (IK)"), ORDD00000003 ("PT. Rizky Spare Parts Computer").
Contoh lain Laut: ORDL00000002 / 20230816-02601 (legacy pengirim "PT. Katalisator Asa Indonesia - Manuva", PIC "Michel"; V2 Pengirim "Michel").

---

### Yang TIDAK bermasalah (sama dengan legacy di semua status)
Nomor dan tanggal order, tanggal permintaan muat, penerima, PIC penerima, kota dan alamat asal/tujuan, jumlah titik muat/bongkar, jenis armada/kontainer,
jumlah unit, vendor (sesuai tabel pemetaan vendor), total harga. Untuk Laut juga kapal, voyage, closing, pelabuhan.

Tidak dimasukkan ke tiket ini:
- **Harga**: V2 menampilkan harga satuan × jumlah. Angkanya berbeda karena arti kolomnya berbeda, bukan data hilang.
- **No. lelang lama kosong** pada 8 order Darat: semuanya order custom (SNO/SMD/SMP), sesuai QC-020 / uji 11.

### Pertanyaan / permintaan ke developer
1. Apakah Deskripsi Umum Barang, kemasan, dan nama perusahaan pengirim **ikut dimigrasi** ke database V2? (QA mengasumsikan ya — keputusan user
   2026-11-23.) Bila **tidak**, ini data hilang dan tingkat tiket naik.
2. Bila datanya ada: tampilkan di Detail Order V2.
   - Deskripsi Umum Barang untuk semua status; untuk order tanpa rincian muatan (Isi Data Muatan) minimal deskripsi ini di Data Barang.
   - Kemasan per barang.
   - Pengirim = perusahaan pengirim, PIC Pengirim = PIC (Laut saat ini tertukar/terisi PIC; Darat kosong).
3. Cek ORDD00000652 (Darat, Ditolak): legacy punya muatan "Sapi Kupang", V2 Data Barang kosong.

### Bukti
- Rincian per order dan per status: `data/extracts/perbandingan-detail-order.xlsx` (sheet "Ringkasan per kolom", "Per status", "Detail per order"),
  `data/extracts/detail-compare-laut.json`, `data/extracts/detail-compare-darat.json` (2026-11-25).
- Tangkapan layar V2 (uji 7, run `reports/phbid/run-2026-11-25T04-37-34-645Z/evidence/`):
  - `RH-07-evidence-RH-07-detail-ORDL00001119-….png` — A: Data Barang hanya judul Kontainer 1/2/3.
  - `RH-07-evidence-RH-07-detail-ORDD00000652-….png` — A: Data Barang hanya "Armada 1"; D: Pengirim "-".
  - `RH-07-evidence-RH-07-detail-ORDD00000001-….png` — B, C, D: tanpa Deskripsi Umum Barang, tanpa kemasan, Pengirim "-".
  - `RH-07-evidence-RH-07-detail-ORDL00000001-….png` — D (Laut).

### Belum dicek
- Tangkapan layar halaman legacy untuk contoh di atas (nilai legacy diambil dari teks halaman detail legacy saat perbandingan otomatis).
- Seluruh order (baru sampel 5 per status), kecuali A yang dihitung dari jumlah order Isi Data Muatan.
- Tampilan dari sisi shipper dan transporter.
- Isi database V2 secara langsung (tidak ada akun DB read-only).

---

# Tiket dari cek migrasi per variasi (26–27 Nov 2026)

Sumber: `docs/laporan-akhir-cek-migrasi-2026-11-27.md` dan `docs/matriks-variasi-migrasi.md` bagian 7–15. Lingkungan sama dengan tabel di atas (staging). Pembanding: **legacy demo** Darat `https://phbiddaratdemo.prahu-hub.com` dan Laut `https://phbidlautdemo.prahu-hub.com` (login admin).
Semua pengecekan read-only. Tingkat = usulan QA. **Status: dicatat, belum disampaikan ke developer.**
Keputusan user yang berlaku: file `/assets/` legacy (dokumen, foto sopir/armada) **tidak ikut migrasi**; foto muat/bongkar, surat jalan, POD **bukan** asset.

---

## QC-054 — Akun transporter dengan nama perusahaan sama tetapi email berbeda digabung jadi satu; akun lain hilang

| Kolom | Isi |
|---|---|
| ID | QC-054 |
| Akun | admin platform (V2 dan legacy) |
| Klasifikasi | LIKELY_BUG (migrasi akun) |
| Tingkat | **Kritis** (usulan): pemilik akun yang hilang tidak bisa login; untuk REGIS BIDDER yang hilang justru akun aktif |
| Aturan acuan | Akun Laut + Darat digabung **per email** (keputusan 25 Nov, lihat QC-024) |

### Langkah
1. Legacy Darat: login admin → **Validasi Transporter** (`/adminprahu/bidder`) → ketik `REGIS` di kolom pencarian.
   Muncul 2 akun: ID 191 "REGIS BIDDER" `registrasibidder@yopmail.com` status **Aktif**, dan ID 27 "regis bidder" `testing_bidder@yopmail.com` status Menunggu.
2. V2: login admin → **Manajemen Transporter** (`/manajemen-vendor`) → kolom **Masukkan Email** isi `registrasibidder@yopmail.com` → **Enter**.
3. Ulangi langkah 2 dengan `testing_bidder@yopmail.com`, lalu dengan kolom **Masukkan Nama Vendor** = `regis bidder`.
4. Ulangi untuk pasangan lain di tabel bawah.

### Hasil yang diharapkan
Setiap email legacy menjadi satu akun V2 (dua akun dengan nama sama tetapi email beda = dua akun V2). Status mengikuti legacy.

### Hasil sebenarnya
Langkah 2: **Tidak ada data.** Langkah 3: hanya ada `regis bidder` / `testing_bidder@yopmail.com` status **MENUNGGU**.

| Nama perusahaan | Akun legacy | Yang ada di V2 | Yang hilang |
|---|---|---|---|
| REGIS BIDDER | D 191 `registrasibidder@` (aktif), D 27 `testing_bidder@` (menunggu) | `testing_bidder@` MENUNGGU | `registrasibidder@` (aktif) |
| BIDDER | D 391 + L `bidder@yopmail.com` (aktif), D 169 `bidderdaratutama@` (aktif) | `bidderdaratutama@` | `bidder@yopmail.com` |
| PT BIDDER 1 | D 257 `bidderpgr1@` (menunggu), D 19 `mybidder1@` (aktif) | `mybidder1@` | `bidderpgr1@` |
| PT SID BIDDER | L `1satriatama2000@gmail.com`, L `SIDBIDDER23@` (keduanya aktif) | `sidbidder23@` | `1satriatama2000@gmail.com` |
| PT Satria Jaya | D 459 `satria3@`, L `satria1@` (aktif) | `satria3@` | `satria1@yopmail.com` |
| PT. QC BIDDER | D 14 `operator.tes@gmail.com`, L `tesmentari@gmail.com` (aktif) | `operator.tes@` | `tesmentari@gmail.com` |
| PT OKE | D 387 `bidderdaftar@`, L `xafia@` (menunggu) | `bidderdaftar@` | `xafia@yopmail.com` |
| PT. Sajak Baru | L `sajakbaru@yopmail.com` (menunggu) | – | **tidak ada sama sekali** |
| PT. Gerhana Bahtera | L `gerhana@yopmail.com` (menunggu) | – | **tidak ada sama sekali** |

Ringkasan: legacy 265 akun transporter (240 email unik) → V2 231; 9 email tidak ada.

### Dugaan penyebab (belum diverifikasi)
Skrip migrasi menggabungkan transporter berdasarkan **nama perusahaan** (tanpa membedakan huruf besar/kecil), bukan email, lalu memilih satu akun. Dua akun Laut berstatus menunggu mungkin tersaring.

### Bukti
`data/extracts/step8-compare.json` (bagian Transporter), `step8-legacy-darat.json`, `step8-legacy-laut.json`, `step8-v2.json`, `master-check.json` (no. 18–26).

### Dampak ke order, lelang, dan peserta (dicek 2026-11-28, read-only)
**Tidak ada order yang hilang.** Semua order milik akun yang hilang ikut pindah ke akun V2 yang namanya sama. Akibatnya, riwayat akun yang hilang kini tercatat atas nama akun lain, dan untuk REGIS BIDDER akun penerimanya berstatus MENUNGGU.

Pemilik order legacy bisa dipastikan dari ejaan nama di daftar order: `REGIS BIDDER` (ID 191) vs `regis bidder` (ID 27), `BIDDER` (169) vs `Bidder` (391), `PT. QC BIDDER` (Darat) vs `PT. QC Bidder` (Laut). Relasi di V2 dicek lewat `GET /api/order/<id>` (`vendorId`).

| Akun legacy yang hilang | Order legacy | Di V2 menempel ke (`vendorId`) | Contoh order |
|---|---|---|---|
| D 191 REGIS BIDDER `registrasibidder@` (aktif) | 13 | `e437b431…` "regis bidder" `testing_bidder@`, **MENUNGGU** | `20220905-19012` → ORDD00000515 |
| L PT. QC Bidder `tesmentari@` | 57 | `b80bb747…` "PT. QC BIDDER" `operator.tes@` (akun Darat) | `20240318-03201` → ORDL00000582 |
| L PT Satria Jaya `satria1@` | 2 | `11b7620a…` "PT Satria Jaya" `satria3@` (akun Darat) | `20250704-25805` → ORDL00001036 |
| L PT SID BIDDER (salah satu dari `1satriatama2000@` / `SIDBIDDER23@`) | 2 | `bb3641ea…` `sidbidder23@` | ORDL00001134, ORDL00001135. Nama di legacy identik, jadi pemilik aslinya belum bisa dipastikan |
| D 391 / L Bidder `bidder@`, D 257 `bidderpgr1@`, L `xafia@`, L Sajak Baru, L Gerhana Bahtera | 0 | – | 20 order Darat "BIDDER" milik D 169 (akun yang tersisa), jadi tidak terdampak |

Peserta lelang: lelang Darat `FTL-NRM-02/161026` di legacy punya 93 peserta, termasuk `BIDDER` (169) dan `Bidder` (391) sebagai dua peserta terpisah. Di V2 (`GET /api/lelang/<id>` → `data.peserta`) hanya ada 92, dengan satu "BIDDER" (`ebc5bd20…`). **Selisih "kurang 1" di QC-006 untuk lelang ini disebabkan QC-054.** Peserta `REGIS BIDDER` di lelang itu kini menjadi "regis bidder" (`e437b431…`, MENUNGGU).

Dampaknya:
- Pemilik akun yang hilang tidak bisa login dan tidak bisa melihat riwayatnya.
- Pemilik akun yang tersisa bisa melihat order dan invoice perusahaan lain yang namanya sama (data dari akun lain dan dari sistem Laut/Darat lain).
- Untuk REGIS BIDDER, 13 order (termasuk yang masih PROSES PENGIRIMAN, PROSES PENUGASAN, dan KONFIRMASI ARMADA) menempel ke akun MENUNGGU.

#### Lelang dan penawaran (dicek 2026-11-28, read-only, semua lelang)
Semua 2.960 halaman detail lelang legacy dibuka (Darat 1.841, Laut 1.119; 6 halaman Darat HTTP 500 di legacy: ID 755, 791, 792, 823, 824, 1015), lalu baris "Transporter Penerima Lelang" dicari dengan nama akun yang hilang. Lelang yang terkait (semua yang ada penawaran dan 3 sampel peserta "belum input" per akun, total 57) dibuka di V2 (`GET /api/lelang/<id>` → `data.peserta`).

**Tidak ada lelang atau penawaran yang hilang.** Semua lelang yang diikuti akun yang hilang ada di V2, dan setiap penawarannya pindah ke akun V2 yang namanya sama:

| Akun legacy yang hilang | Peserta legacy (lelang) | Telah input harga / penawaran | Di V2 menempel ke | Status V2 (yang sudah menawar) |
|---|---|---|---|---|
| D 191 REGIS BIDDER | 31 | 3 | `e437b431…` "regis bidder" (**MENUNGGU**) | 3/3 INPUT_PENAWARAN |
| L PT. QC Bidder `tesmentari@` | 56 | 25 | `b80bb747…` "PT. QC BIDDER" (akun Darat) | 25/25 (12 INPUT_HARGA, 13 INPUT_PENAWARAN) |
| L PT Satria Jaya `satria1@` | 96 | 8 | `11b7620a…` "PT Satria Jaya" (akun Darat) | 8/8 (2 INPUT_HARGA, 6 INPUT_PENAWARAN) |
| L PT SID BIDDER (2 akun, nama sama) | 188 baris di 95 lelang | 3 | `bb3641ea…` `sidbidder23@` | 3/3 INPUT_PENAWARAN |
| D 391 Bidder `bidder@` | 12 | 0 | `ebc5bd20…` "BIDDER" | – (BELUM_INPUT) |
| L bidder `bidder@` | 82 | 0 | `ebc5bd20…` "BIDDER" (akun Darat D 169) | – (BELUM_INPUT) |
| D 257 PT Bidder 1, L PT OKE `xafia@`, L PT. Sajak Baru, L PT. Gerhana Bahtera | 0 | 0 | – | – |

**Dua peserta jadi satu.** Bila dua akun legacy yang digabung sama-sama diundang ke satu lelang, V2 hanya menyimpan satu peserta. Ini terjadi di **12 lelang Darat** (`BIDDER` 169 + `Bidder` 391) dan **93 lelang Laut** (`PT SID BIDDER` dua akun). Akibatnya jumlah peserta V2 kurang 1, dan itulah penyebab QC-006. Contohnya `FTL-NRM-02/161026` (93 → 92) dan `FCL-NRM-01/150626` (legacy ID 1060: 20 baris peserta, `PT SID BIDDER` muncul dua kali → V2 19). Catatan sebelumnya yang menyebut daftar peserta legacy lelang ini hanya 19 nama ternyata salah: daftarnya punya 20 baris. Pada lelang-lelang ini tidak ada yang dua akunnya sama-sama sudah menawar, jadi tidak ada harga yang hilang.

#### Sopir dan armada akun yang hilang (dicek 2026-11-30, read-only)
**Master:** di Master Sopir (221) dan Master Armada (200) legacy Darat tidak ada satu pun sopir atau armada atas nama akun Darat yang hilang (`REGIS BIDDER` 191, `Bidder` 391, `PT Bidder 1` 257; dicek dengan ejaan persis). Legacy Laut tidak punya master sopir/armada di admin; sopir dan nopol Laut diisi sebagai teks per kontainer. **Jadi tidak ada record master sopir/armada yang hilang karena QC-054.**

**Penugasan order akun yang hilang** (`GET /api/penugasan-tracking/<id>/detail`, 67 penugasan dari 74 order):

| Akun legacy | Order / penugasan V2 | Hasil |
|---|---|---|
| D 191 REGIS BIDDER | 13 / 12 | Nopol penugasan aktif sama dengan legacy di **8/8** order (contoh ORDD00000515 `RWERWER`). Armada selalu teks (`armada.id` kosong). Sopir: 8 terhubung ke master, 4 teks (`AAA`, `Freelancenya ini`). 6 penugasan memakai sopir master "Sopir (Ikhsan)" milik **PT. Saksa Timur** (Tidak Aktif), sama seperti di legacy: sopir ID 1 di legacy juga milik PT. Saksa Timur. Ini data uji lama, bukan akibat migrasi. 2 sopir master lain (`53473735646`, `SSSSSSS`) tidak ada lagi di list legacy, dan pemiliknya tidak bisa dilihat dari admin (S8-3) |
| L PT. QC Bidder `tesmentari@` | 57 / 53 (33 order punya penugasan) | Nomor kontainer per order sama dengan legacy di **33/33**. Sopir/armada muat dan bongkar berupa teks (contoh `L5564WG` / Alamsyah). 5 penugasan kosong (BELUM_BERANGKAT/DIBATALKAN, legacy juga belum ada kontainer) |
| L PT Satria Jaya `satria1@` | 2 / 1 | ORDL00001036 kontainer `12` sama, `W123DFA` / RETNO |
| L PT SID BIDDER | 2 / 1 | ORDL00001134 kontainer `WGRG467` sama, `WEWERGF` / WGRWG |

Kesimpulan: sopir dan armada di order akun yang hilang ikut terbawa dan menempel ke akun V2 yang namanya sama. Karena Laut menyimpannya sebagai teks, tidak ada master yang perlu dipindah. Nama sopir per penugasan **belum** dibandingkan dengan halaman tracking legacy, karena list order legacy hanya memuat nopol (Darat) dan nomor kontainer (Laut).

#### Status penawaran V2 vs legacy, satu per satu (dicek 2026-11-30, read-only)
Arti status di V2 (keterangan di layar Detail Lelang › Peserta Lelang): **"Penawaran = Telah input harga dan jadwal"**. Jadi `INPUT_HARGA` = harga ada, jadwal belum; `INPUT_PENAWARAN` = harga dan jadwal ada.

Ada 40 penawaran di lelang terkait akun yang hilang: 39 dari tabel di atas, ditambah 1 penawaran milik akun 27 "regis bidder" sendiri.

| Sistem | Status legacy | Status V2 | Jumlah | Penilaian |
|---|---|---|---|---|
| Darat | Telah Input Harga | INPUT_PENAWARAN | 4 | Sesuai: Darat tidak memakai jadwal kapal |
| Laut | Telah Input Harga | INPUT_HARGA | 6 | Sesuai |
| Laut | Telah Input Penawaran | INPUT_PENAWARAN | 22 (2 di antaranya lelang SID dengan dua peserta digabung) | Sesuai |
| Laut | Telah Input Penawaran | **INPUT_HARGA** | **8** | **Tidak sesuai**: di legacy penawaran sudah lengkap, tetapi di V2 jadwalnya tidak ada |

8 lelang yang tidak sesuai: Laut ID 72 `FCL-NRM-10/010923` (SELESAI, **10 order**, badge "Belum input Jadwal"), 73, 77, 168, 226, 234 (PT. QC BIDDER), 723 dan 857 (PT Satria Jaya). Masalah ini **tidak khusus QC-054**: di 57 lelang yang sama, vendor lain juga kena (ID 51 PT. Logisticsplus International, 226 PT. Express Sumber, 241 PT. Bidder Fitri). Untuk ID 72, lelang punya 10 order (order Laut legacy selalu punya jadwal kapal), tetapi penawarannya tercatat tanpa jadwal. Kemungkinan jadwal penawaran legacy tidak ikut migrasi untuk sebagian penawaran Laut. Usulan: tiket baru atau sub-temuan lelang (S5). Developer perlu cek sumber jadwal penawaran Laut di skrip migrasi. Tanggal penawaran V2 masih waktu migrasi (20/11/2026), temuan lama S5.

Bukti: `data/extracts/qc054-sopir-targets.json`, `qc054-sopir-armada-v2.json` (spec `tests/discovery/qc054-sopir-armada.discovery.spec.ts`), `qc054-lelang-full-v2.json`, `qc054-status-penawaran-compare.json`, `qc054-laut-penawaran-detail.json` (spec `qc054-laut-penawaran-detail.discovery.spec.ts`), `qc054-lihat-penawaran.json` (spec `qc054-lihat-penawaran.discovery.spec.ts`).

Bukti: `data/extracts/qc054-legacy-peserta.json` (spec `tests/discovery/qc054-penawaran.discovery.spec.ts`), `qc054-v2-targets.json`, `qc054-v2-peserta.json` (spec `tests/discovery/qc054-v2-peserta.discovery.spec.ts`).

Bukti: `data/extracts/qc054-impact.json` (spec `tests/discovery/qc054-impact.discovery.spec.ts`), `legacy-darat-order.json`, `legacy-laut-order.json`, `v2-orders.json`, `step5-lelang-compare.json`.

---

## QC-055 — Shipper yang emailnya juga dipakai akun transporter di legacy: organisasi ada, tetapi tidak punya user login shipper

| Kolom | Isi |
|---|---|
| ID | QC-055 |
| Akun | admin platform |
| Klasifikasi | DATA_DEMO (terkait QC-048 email dobel). Jawaban user 28 Nov: kasus ini diperkirakan **tidak terjadi di production** |
| Tingkat | Rendah (usulan): hanya data demo/uji; tetap dicatat |

### Langkah
1. Legacy Darat: admin → **Validasi Shipper** (`/adminprahu/bidowner`) → cari `Demo Rieska`: ID 322 "PT Demo Rieska", email `rieska.prahu@gmail.com`, Aktif.
2. Legacy Laut: admin → **Validasi Transporter** (`/home/bidder`) → cari `rieska.prahu`: transporter "PT. Bidder Nusantara" dengan email yang sama, Aktif.
3. V2 admin: buka menu apa pun dengan pemilih **Bertindak untuk** (contoh `/master/barang`) → buka daftar shipper: **"PT Demo Rieska" ada**.
4. V2 admin: daftar user platform `GET /api/users?page=1&limit=100` (dipakai halaman admin; atau cek di database tabel user shipper) → cari `rieska.prahu@gmail.com`: **tidak ada**.
5. V2 admin: **Manajemen Transporter** → Masukkan Email `rieska.prahu@gmail.com` → Enter: muncul vendor **PT. Bidder Nusantara**.

### Hasil yang diharapkan
Shipper legacy tetap bisa login ke organisasi shipper-nya di V2 (atau ada aturan yang jelas bila satu email dipakai shipper dan transporter).

### Hasil sebenarnya
Email hanya menjadi akun **vendor**; organisasi shipper tidak punya user login.

| Shipper legacy | Email | Akun transporter legacy dengan email sama | Di V2 |
|---|---|---|---|
| D 451 PT Indonesia Jaya | azizbagus80@gmail.com | L PT Indonesia Jaya | org ada, email = vendor |
| D 436 PT Duta | rozyfatchur8@gmail.com | L PT Khusus | org ada, email = vendor |
| D 322 PT Demo Rieska | rieska.prahu@gmail.com | L PT. Bidder Nusantara | org ada, email = vendor |
| D 321 PT. Putri Demo | putri.prahu@gmail.com | L PT. Putri Cahaya Mentari | org ada, email = vendor |
| D 320 PT Intan Demo Darat | intan.prahu@gmail.com | L PT. Santosa | org ada, email = vendor |
| L PT. JATUH BANGUN | yoghi1220@gmail.com | D 450 PT. JATUH BANGUN | org ada, email = vendor |
| L PT OKE | cobadaftar@yopmail.com | D 334 PT. Trikasikta | org ada, email = vendor |
| L PT Adiguna Adigung | yuniarmislachul@gmail.com | D 87 PT Rina Catering | org ada, email = vendor |
| L PT Maersk Kencana (menunggu) | maersk@yopmail.com | – | **org dan user tidak ada** |

### Bukti
`data/extracts/step8-compare.json` (Shipper), `master-check.json` (no. 43–51).

### Dampak ke order dan lelang (dicek 2026-11-28, read-only)
Data shipper **ikut pindah**: semua order dan lelang milik shipper ini ada di V2. Tapi tidak ada user shipper yang bisa login untuk melihatnya.

| Shipper | Order legacy → di V2 | Lelang legacy → di V2 |
|---|---|---|
| D PT Indonesia Jaya | 6 → 6 | 6 → 6 |
| D PT Duta | 2 → 2 | 3 → 3 |
| D PT. Putri Demo | 2 → 2 | 3 → 3 |
| D PT Intan Demo Darat | 0 | 2 → 2 |
| L PT. JATUH BANGUN | 2 → 2 | 5 → 5 |
| L PT Adiguna Adigung | 0 | 1 → 1 |
| D PT Demo Rieska, L PT OKE, L PT Maersk Kencana | 0 | 0 |

Jadi ada 12 order dan 20 lelang di V2 yang pemiliknya tidak bisa login sebagai shipper. Pencocokan memakai ID legacy, dari ekstrak V2 tanggal 23–25 Nov.

### Jawaban (user, 28 Nov 2026)
Satu email yang dipakai sebagai shipper **dan** transporter diperkirakan tidak terjadi di production; semua contoh di atas adalah akun demo/uji. Kasus yang mungkin terjadi di production adalah **PT yang sama di legacy Darat dan Laut dengan email berbeda**. Kasus itu dicatat di **QC-054** (akun digabung per nama, akun lain hilang). Karena itu QC-055 diturunkan ke prioritas rendah, dan QC-054 tetap kritis.

---

## QC-056 — Master Sopir dan Master Unit (admin) "Tidak ada data", padahal transporter punya sopir dan armada

| Kolom | Isi |
|---|---|
| ID | QC-056 |
| Akun | admin platform; pembanding transporter PT. Saksa Timur Mandiri Jaya Abadi (IK) |
| Klasifikasi | LIKELY_BUG |
| Tingkat | Tinggi (usulan): admin tidak bisa memantau sopir/armada transporter mana pun |

### Langkah
1. V2 admin → **Master Operasional › Master Sopir** (`/master/sopir`).
2. V2 admin → **Master Operasional › Master Unit** (`/master/unit`), tab **Armada**.
3. Pembanding: login transporter PT. Saksa Timur → **Master Sopir** (`/vendor-portal/master/sopir`) dan **Master Armada** (`/vendor-portal/master/armada`).
4. Pembanding legacy Darat: admin → **Sopir** (`/home/mastersopir`) dan **Armada** (`/home/masterarmada`).

### Hasil yang diharapkan
Admin melihat daftar/ringkasan sopir dan armada per transporter (legacy admin: 221 sopir, 200 armada).

### Hasil sebenarnya
| Halaman | Hasil | API |
|---|---|---|
| Admin Master Sopir | "Tidak ada data." | `GET /api/sopirs/vendors?page=1&limit=20` → 200, data kosong |
| Admin Master Unit › Armada | "Tidak ada data." / "Menampilkan 0–0 data dari 0 data" | `GET /api/armadas/vendors?page=1&limit=20` → 200, data kosong |
| Transporter Saksa Timur | 60 sopir, 30 armada | `GET /api/vendor/sopirs`, `/api/vendor/armadas` |

### Bukti
`data/extracts/step8-ui-probe.json`, `master-check.json` (no. 85), `step8-v2.json` (`/api/sopirs` dan `/api/armadas` admin = 0 baris).

---

## QC-057 — Master Pelayaran hasil migrasi semuanya Tidak Aktif, padahal aktif di legacy

| Kolom | Isi |
|---|---|
| ID | QC-057 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG (pola sama dengan QC-037 bank dan QC-038 jenis kontainer: dinonaktifkan 20 Nov) |
| Tingkat | Tinggi (usulan): pelayaran tidak bisa dipilih untuk order/lelang FCL |

### Langkah
1. Legacy Laut: admin → **Pelayaran** (`/adminprahu/pelayaran`): 24 pelayaran, semuanya **Aktif**.
2. V2 admin → **Master Pelayaran** (`/master/pelayaran`).

### Hasil yang diharapkan
Status sama dengan legacy (Aktif).

### Hasil sebenarnya
"Menampilkan 1–16 data dari 16 data", **16/16 Tidak Aktif** (SAMUDERA, TEMAS, SPIL, TANTO, ASDP, KALOG, SAMAS, SRIL, PSSD, LOTUS PRAKASA, TARUNA KUSAN, TIMUR ASRI LAUT, HARAPAN BARU, SUNTRACO INTIM TRANSPORT, ONE, AUTOTEST-FIXTURE-PELAYARAN-01). `updatedAt` semua 2026-11-20. 8 pelayaran lain tidak ada sama sekali (lihat QC-058).

### Bukti
`data/extracts/step8-compare.json` (Pelayaran), `master-check.json` (no. 78).


### Pembaruan 1 Des 2026
Atas instruksi user ("ubah statusnya jadi aktif semua untuk pelayaran"), QA **mengaktifkan ke-16 pelayaran** di staging lewat layar
(Master Pelayaran › Edit › Status Aktif › Simpan; `PATCH /api/pelayarans/<id>` 200 ×16, nama dan logo tidak berubah). Sekarang 16/16 **Aktif**.
Keputusan user 1 Des: status master tidak perlu sama persis dengan legacy. Catatan untuk developer: bila migrasi dijalankan ulang (misalnya saat
go-live), pastikan pelayaran tidak kembali Tidak Aktif. Bukti `data/extracts/phb-master/pelayaran-aktif.json`.
---

## QC-058 — Record master hilang saat migrasi (pelayaran, bank, kemasan, jenis armada, sub user admin)

| Kolom | Isi |
|---|---|
| ID | QC-058 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG (data hilang) |
| Tingkat | Tinggi (usulan): pelayaran besar (MERATUS) dan bank umum tidak bisa dipakai |

### Langkah
Buka halaman legacy di kolom 2, lalu cari nama yang sama di halaman V2 kolom 3 (kolom pencarian + Enter).

| Data | Legacy (admin) | V2 (admin) | Hilang di V2 |
|---|---|---|---|
| Pelayaran | Laut `/adminprahu/pelayaran` (24, semua Aktif) | `/master/pelayaran` (16) | **MERATUS** (ID 10), MMM (14), CTP Line (19), ICON Line (21), BJL (24), LIGITA JAYA (25), LKA (26), NCL (29) |
| Bank | Darat `/adminprahu/masterbank` (12), Laut `/adminprahu/masterbank` (9) | `/master/bank` (14) | **Danamon** (Darat ID 15, Laut ID 5), **sinarmas** (Darat ID 16) |
| Kemasan | Darat `/adminprahu/masterKemasan` ID 19, Laut `/adminprahu/masterkemasan` ID 19 | `/master/kemasan` (25) | **KARUNG** (Aktif di kedua legacy) |
| Jenis armada | Darat **Jenis Kendaraan** `/adminprahu/masterjeniskendaraan` | Master Unit › Jenis Armada / pilihan transporter (17) | **Trintin** (ID 30 dan 32, Aktif, 240×240×240 cm, 12 kg) |
| Sub user admin | Darat **Sub User Admin** `/adminprahu/subuseradmin` | **Pengaturan Akun** `/pengaturan-akun` (31) | **Laras** `fitri.rahmawati19984@gmail.com` (ID 316, Admin Staff, aktif) |

### Hasil yang diharapkan
Semua record legacy ada di V2.

### Bukti
`data/extracts/step8-overview.json`, `step8-compare.json`.

---

## QC-059 — Foto tracking dan riwayat "Kendala" penugasan tidak ikut ke V2

| Kolom | Isi |
|---|---|
| ID | QC-059 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG (data hilang). User: foto muat/bongkar, surat jalan, POD **bukan** asset yang dikecualikan |
| Tingkat | Tinggi (usulan): bukti pengiriman lama tidak bisa dilihat |

### Langkah
1. Legacy Darat: buka `https://phbiddaratdemo.prahu-hub.com/home/lihatdatatrackingpenugasan/1896` (order 20260928-50102). Pada setiap tahap klik **DETAIL**: foto tampil (8 foto, file `assets/FotoTracking/…`).
2. V2 admin: **Penugasan Tracking** → Filter ID Order `ORDD00002655` → buka detail (`/penugasan-tracking/7104fbeb-49d2-5f19-81fd-7eaf41b6cb41`).
3. Di DevTools › Network lihat `GET /api/penugasan-tracking/<id>/events`.
4. Untuk riwayat kendala: legacy `…/lihatdatatrackingpenugasan/1500` (ORDD00002238) dan `/1875` (ORDD00002627) → baris "Kendala n – tanggal" di daftar tahap; V2 detail penugasan yang sama.

### Hasil yang diharapkan
Foto tiap tahap dan riwayat kendala (beserta foto) tampil di detail penugasan V2.

### Hasil sebenarnya
- Semua 28 penugasan V2 yang dicek: `fotos` = [] di setiap tahap/stop. Tidak ada foto di layar.
- Riwayat kendala tidak ada di daftar tahapan V2 (waktu tahap lain sama persis dengan legacy).

| Order V2 | Legacy | Foto legacy | Foto V2 | Kendala legacy |
|---|---|---|---|---|
| ORDD00002655 | Darat penugasan 1896 | 8 | 0 | – |
| ORDD00002660 | Darat penugasan 1902 | 8 | 0 | – |
| ORDD00002238 | Darat penugasan 1500 | 7 | 0 | 1 |
| ORDD00002627 | Darat penugasan 1875 | 7 | 0 | 4 |
| ORDL00001321 | Laut `/home/lihatdatatracking/NEd4T095Q0RYRG1SaUdINTdXQnc4Zz09` (DATA DETAIL) | 2 | 0 | – |

### Bukti
`data/extracts/penugasan-check.json`, `step6-penugasan-compare.json`.

### Surat jalan dan dokumen (dicek 2026-11-28, read-only)
Letak di legacy:
- **Laut**: ada dua tahap tracking per kontainer, **"SJ Diterima Agen"** (tanggal SJ diberikan ke agen, isian "SJ Ditahan Consignee", Foto Dokumen) dan **"Dokumen Dikirim"** (tanggal, Nomor Bukti, foto). Keduanya ada di Lihat Data Tracking → DATA DETAIL. Di daftar order legacy, 62 kontainer berstatus Sj Diterima Agen dan 458 berstatus Dokumen Dikirim. Kata "POD" di halaman Laut berarti Port of Discharge, bukan proof of delivery.
- **Darat**: halaman admin legacy (Detail Penugasan, Lihat Data Tracking) tidak punya surat jalan atau POD. Bukti bongkar hanya foto tahap "Selesai Bongkar" (sudah tercakup di atas).
- Menu Laut **Upload Dokumen** (`/order/uploaddokumen/<id>`) berisi file `/assets/dokumen-tambahan/`. File ini termasuk asset yang tidak ikut migrasi (keputusan user), jadi tidak dicek.

Hasil di V2: diperiksa 10 order Laut, yaitu 2 sampel awal ditambah ORDL00001412, 1228, 1058, 0961, 1254, 0770, 0398, 0082. Kedua tahap **ikut masuk**: `SURAT_JALAN` (7/7 order) dan `DOKUMEN` (4/4), dengan tanggal yang sama dengan legacy (WIB). Ada tiga masalah:

| Masalah | Legacy | V2 | Order |
|---|---|---|---|
| **Foto surat jalan / dokumen tidak ada** | 5 order punya foto (`/public/assets/tracking/surat_jalan-…jpeg`, `dokumen-…jpeg`, dll.) | `fotos` = [] | ORDL00001412 (SJ), 1254, 0770, 0398, 0082 (Dokumen Dikirim) |
| **Label salah**: isian "SJ Ditahan Consignee" tampil sebagai "Nomor Resi" | SJ Ditahan Consignee: `Ya` / `tidyak` | keterangan `Nomor Resi: Ya` | 7/7 tahap SURAT_JALAN (untuk DOKUMEN, "Nomor Bukti" → "Nomor Resi", artinya masih sama) |
| **Teks tambahan yang tidak ada di legacy** | Keterangan `-` | `Lokasi GPS: Di isi dari Apps : kebutuhan spreadsheet` | ORDL00001420, 1412, 1058, 0770, 0398 |

Bukti: `data/extracts/penugasan-check-sjpod.json` (spec `tests/migration/penugasan-check.spec.ts`, `PENUGASAN_EXTRA=…`, `PENUGASAN_OUT_SUFFIX=-sjpod`), `qc059-sj-pod.json` (spec `tests/discovery/qc059-sj-pod.discovery.spec.ts`).

---

## QC-060 — Biaya tambahan order (tanpa invoice biaya tambahan) tidak tampil di V2 dan tidak masuk total harga

| Kolom | Isi |
|---|---|
| ID | QC-060 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG (data tidak tampil). User 28 Nov: biaya tambahan hasil migrasi **harus tetap muncul** |
| Tingkat | Sedang (usulan): total order di V2 lebih kecil dari legacy |

### Langkah
1. Legacy Laut: buka `https://phbidlautdemo.prahu-hub.com/order/orderdetail/YWNQQzZKaUwvNGR6WTNmK2tkcUNKUT09` (order 20231006-06502, Selesai): 3 unit × Rp 6.535.000 + **biaya tambahan Rp 340.000** = **Rp 19.945.000**.
2. Legacy Laut: buka `/order/uploadinvoice/224`: "Tidak Ada Dokumen Tersedia" (tidak ada invoice).
3. V2 admin: **Order** → Filter ID Order `ORDL00000224` → detail (`/order/5166662d-416f-5c3a-b7e1-ac11336ee8b4`).
4. V2 admin: **Manajemen Invoice** (`/monitoring-invoice`) → Filter ID Order `ORDL00000224` → Enter.

### Hasil yang diharapkan
Biaya tambahan Rp 340.000 tetap muncul di V2 (keputusan user 28 Nov) dan total order sama dengan legacy (Rp 19.945.000).

### Hasil sebenarnya
- Detail order V2: total **Rp 19.605.000**, tidak ada baris biaya tambahan.
- Invoice: tidak ada (sesuai legacy).
- Contoh kedua: Laut 20260928-27702 / ORDL00001467 (biaya tambahan Rp 450.000, status Kapal Berlayar) — sama.
- **Cakupan (dicek 28 Nov dari ekstrak list):** 120 order legacy punya biaya tambahan (Laut 85, Darat 35). Di V2, **tidak satu pun** yang `totalHarga`-nya sudah termasuk biaya tambahan. Pada 73 order, total V2 sama dengan harga legacy tanpa biaya. Pada 47 order, total V2 berbeda dari harga list legacy karena sebab lain yang belum dianalisis.
- Pembanding: bila legacy membuat **Invoice Biaya Tambahan**, V2 memuatnya sebagai invoice tersendiri (contoh IKINVCTMBHN20250317B, 001/V/24/B/BO/ADDCOST) — itu benar.

### Keputusan (user, 28 Nov 2026)
Biaya tambahan tingkat order hasil migrasi **harus tetap muncul** di V2, walaupun di legacy tidak dibuatkan Invoice Biaya Tambahan. Letak tampilannya (detail order, total harga, atau menu biaya tambahan) ditentukan tim dev.

### Bukti
`data/extracts/variant-check-order.json` (#ORDL00000224), `invoice-check-extra.json`, `step7-legacy-inv.json`.

### Recheck 7 Des 2026 (staging, read-only) — **FIXED, CLOSED oleh user 7 Des**
| Order | Legacy Laut | V2 detail order (Vendor dan Harga) |
|---|---|---|
| ORDL00000224 / 20231006-06502 | Harga Satuan 6.535.000, **Biaya Tambahan 340.000**, Total 19.945.000 | Total Harga Rp 19.605.000 · **Biaya Tambahan: Sorage Demurage Rp 340.000** · **Total termasuk Biaya Tambahan Rp 19.945.000** (= legacy) |
| ORDL00001467 / 20260928-27702 | Harga Satuan 11.111.000, **Biaya Tambahan 450.000**, Total 11.561.000 | Harga DPP 11.111.000 + PPN 1,1% 122.221 − PPh 2% 222.220 = Total Harga Rp 11.011.001 · **Biaya Tambahan: Ganti ban Rp 450.000** · Total termasuk Biaya Tambahan Rp 11.461.001 |

- API `GET /api/order/{id}` sekarang punya `extraCosts` (`namaItem`, `harga`). `totalHarga` tetap **tanpa** biaya tambahan (19605000 / 11011001); total gabungan dihitung di tampilan.
- Manajemen Invoice filter ID Order: 0 data untuk kedua order (sama seperti legacy). Invoice biaya tambahan pembanding masih tampil: IKINVCTMBHN20250317B (ORDD00002037, Rp 1.100.010), 001/V/24/B/BO/ADDCOST (ORDL00000378, Rp 1.350.000).
- Catatan ORDL00001467: selisih V2 11.461.001 vs legacy 11.561.000 (−99.999) berasal dari PPN/PPh pada harga pokok (rumus QC-036/QC-053), bukan dari biaya tambahan.
- Bukti: `data/extracts/qc060-recheck.json`, `qc060-harga.json`, `qc060-v2-ORDL*.png`; spec `tests/discovery/qc060-recheck.discovery.spec.ts`, `qc060-harga.discovery.spec.ts`. Tidak ada request tulis (writes = []).

#### Darat (7 Des 2026, 35 order legacy dengan biaya tambahan): **35/35 OK**
- Semua order punya `extraCosts` di V2, dan jumlahnya **sama persis** dengan kolom biaya di daftar order legacy. Contoh: ORDD00001919 punya 12 item dengan total Rp 1.476.000. ORDD00001702 punya biaya Rp 9.
- Semua detail order V2 menampilkan blok "Biaya Tambahan" dan "Total termasuk Biaya Tambahan", dengan nilai = Total Harga + biaya tambahan. Hasil ini sama untuk semua status: Konfirmasi Armada, Penugasan, Pengiriman, Selesai, dan Dibatalkan.
- Ada 4 order yang punya invoice biasa di V2: ORDD00002064 (ASFF/4200022), ORDD00001738, ORDD00001570, dan ORDD00001192. Tidak satu pun dari ke-35 order punya invoice biaya tambahan.
- Ada 6 order (ORDD00002670, 2596, 2352, 2200, 2137, 2072) yang Total Harga V2-nya berbeda dari harga legacy. Penyebabnya PPN/PPh (QC-036/QC-053), bukan biaya tambahan.
- Di halaman detail order legacy Darat (`/orderlist/orderdetail`), saya tidak menemukan baris biaya tambahan; sebagai acuan dipakai kolom biaya di daftar order legacy.
- Bukti: `data/extracts/qc060-darat.json`, `qc060-darat-targets.json`; spec `tests/discovery/qc060-darat.discovery.spec.ts`. writes = [].

---

## QC-061 — Detail lelang hasil migrasi: shipper tidak tampil, jumlah armada "-", "Biaya Termasuk" hilang/berubah

| Kolom | Isi |
|---|---|
| ID | QC-061 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG (data tidak tampil) |
| Tingkat | Sedang (usulan) |

### Langkah
1. Legacy Darat: `https://phbiddaratdemo.prahu-hub.com/home/detaillelang/1647` (lelang "Lelang/Multidrop"). Catat Shipper, Jumlah Kendaraan, "Harga yang ditawarkan telah termasuk".
2. V2 admin: **Lelang Spot Rate › Daftar Lelang** → Filter No. Lelang `FTL-MDR-02/270525` → detail (`/lelang/69339fb8-23ab-50ff-bbc8-61a19db9ab9c`).
3. Legacy Laut: `https://phbidlautdemo.prahu-hub.com/lelang/detaillistLelang/1112` → checklist **Biaya Termasuk**.
4. V2: lelang `FCL-NRM-02/271026` (`/lelang/791dc64b-ba26-5c40-a3a0-73915453e24f`) → kolom "Biaya Termasuk".

### Hasil yang diharapkan
Shipper, jumlah armada/kontainer, dan daftar biaya termasuk sama dengan legacy.

### Hasil sebenarnya
| Field | Legacy | V2 | Sampel terdampak |
|---|---|---|---|
| Shipper (pemilik lelang) | "PT. Manuva Distribusi Indonesia" | tidak tampil | 23/23 (Darat 12, Laut 11) |
| Jumlah armada/kontainer | Jumlah Kendaraan 1 | "-" (nilai hanya di Catatan Tambahan "Volume pengiriman: 1") | Darat 10/12, Laut 9/11 |
| Biaya termasuk (Darat) | teks "Harga yang ditawarkan telah termasuk …" | tidak tampil | 6 dari 9 yang berisi |
| Biaya termasuk (Laut) | checklist (Krani, THC, LOLO, Freight Kapal, …), contoh "Freight Kapal" | teks "Harga telah termasuk" | 11/11 |

### Bukti
`data/extracts/variant-check-lelang.json`, `step5-lelang-compare.json`.

### Recheck 7 Des 2026 (staging, read-only, 23 sampel: Darat 12, Laut 11; UI + API) — **SEBAGIAN FIXED, masih OPEN**

| Field | Hasil 7 Des | Bukti UI | Bukti API `GET /api/lelang/<id>` |
|---|---|---|---|
| Shipper | ✅ **FIXED** 23/23 tampil. Darat 12/12 sama persis. Laut 9/11 beda nama, tapi semuanya karena akun legacy Laut + Darat dengan email yang sama digabung (aturan RH-05/QC-024): "PT. Cipta Karya Abadi…" → "PT. Jaya Sakti Mandiri Abadi" (7), "PT. Haier Sales Indonesia" → "PT. Haier Sales" (2, kampusmail8), "PT. Katalisator Asa Indonesia - Manuva" → "PT. Kawasaki Indonesia" (1, prasstyo.944) | label "Shipper" | `shipperName` terisi 23/23 |
| Jumlah armada/kontainer | ❌ **MASIH BUG**, tidak berubah: V2 "-" di Darat 10/12 dan Laut 9/11 (2+2 sisanya legacy juga kosong/"-"). Nilai legacy hanya ada di Catatan Tambahan ("Volume pengiriman: 1"). Laut legacy berupa teks bebas ("2 Unit Tiap Minggu", "5 Kendaraan Tiap Hari", "1TEST") | "Jumlah Armada" / "Jumlah Kontainer" = "-" | `jumlahUnit` = null dan `jumlahUnitCatatan` = null di 23/23 |
| Biaya termasuk (Darat) | ✅ **FIXED** 9/9 yang berisi sama dengan legacy "Harga yang ditawarkan telah termasuk" (contoh 1647: "Biaya Tol"). 3 sisanya kosong di legacy dan V2 | kolom "Biaya Termasuk" | disimpan di `biayaLainnya` |
| Biaya termasuk (Laut, checklist) | ❌ **MASIH BUG** 11/11: checklist legacy **"Biaya Termasuk"** (Krani, Buruh Muat, THC, LOLO, Freight Kapal, …) tidak termigrasi. Kolom "Biaya Termasuk" V2 berisi teks legacy **"Harga yang ditawarkan telah termasuk"**, misalnya "Buruh bongkar, Buruh muat, Pajak PPN & PPH, Asuransi sekitar 500jt". Kalau teks itu kosong, V2 menampilkan "-" (contoh 1112 / FCL-NRM-02/271026: legacy "Freight Kapal" → V2 "-", 4 lelang) | kolom "Biaya Termasuk" | `biayaTermasuk` = [] di 11/11; `biayaLainnya` = teks "telah termasuk" |

Catatan: dua catatan lama tidak bertentangan. Teks "Harga telah termasuk" di tiket artinya V2 menampilkan teks legacy "telah termasuk", sedangkan "-" di matriks adalah sampel yang teks itu kosong.

Usulan untuk dev: (1) isi `jumlahUnit` (atau `jumlahUnitCatatan` untuk teks bebas Laut) dari Jumlah Kendaraan Darat / Volume Pengiriman Laut; (2) migrasikan checklist Biaya Termasuk Laut ke `biayaTermasuk`.

Bukti: `data/extracts/variant-check-lelang-recheck-20261207.json` (teks UI legacy + V2), `qc061-recheck.json` (JSON API), `step5-lelang-compare-recheck-20261207.json` (hasil `scripts/step5_compare_lelang.py`), `qc061-v2-FTL-MDR-02_270525.png`, `qc061-v2-FCL-NRM-02_271026.png`, `qc061-legacy-darat-1647.png`, `qc061-legacy-laut-1112.png`; spec `tests/discovery/qc061-recheck.discovery.spec.ts`. Tidak ada request tulis (writes = []).

---

## QC-062 — Penawaran hasil migrasi: tanggal = waktu migrasi; header "0 dari 1 Vendor" padahal vendor sudah menawar

| Kolom | Isi |
|---|---|
| ID | QC-062 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG |
| Tingkat | Sedang (usulan) |

### Langkah
1. Legacy Laut: `https://phbidlautdemo.prahu-hub.com/lelang/detaillistLelang/970` (MEL/27/12-BLI) → bagian peserta: "1 dari 1", vendor "Telah Input Penawaran", tanggal penawaran asli.
2. V2 admin: lelang `FCL-NRM-03/271225` (`/lelang/39c90ce0-5314-5134-b0e1-b612544ff2da`) → bagian **Peserta Lelang**.

### Hasil yang diharapkan
Tanggal penawaran = tanggal di legacy; header jumlah penawar sesuai baris vendor.

### Hasil sebenarnya
- Kolom Tanggal Penawaran: **20/11/2026 10:05** (waktu migrasi) — pada semua penawaran yang sudah diinput di semua sampel lelang.
- Header "**0 dari 1 Vendor**", padahal baris vendor berstatus "Input Penawaran".

### Bukti
`data/extracts/variant-check-lelang.json`, `step5-lelang-compare.json`.

---

## QC-063 — Master Sopir: sopir yang sudah tidak ada di legacy masuk sebagai Aktif; nomor SIM hilang

| Kolom | Isi |
|---|---|
| ID | QC-063 |
| Akun | transporter PT. Saksa Timur Mandiri Jaya Abadi (IK); legacy Darat admin |
| Klasifikasi | LIKELY_BUG |
| Tingkat | Sedang (usulan) |

### Langkah
1. Legacy Darat admin → **Sopir** (`/home/mastersopir`), pencarian nama transporter "Saksa Timur": 27 sopir.
2. V2 transporter Saksa Timur → **Master Sopir** (`/vendor-portal/master/sopir`): 60 sopir (Darat 52, Laut 8). Field `legacyId` di `GET /api/vendor/sopirs` berbentuk `petugas_data:<ID legacy>`.
3. Bandingkan ID: 29 sopir Darat di V2 punya ID legacy yang **tidak muncul** di daftar Sopir legacy (semua transporter).
4. Nomor SIM: legacy sopir ID 97 kolom SIM `SIMNOMOR001`; V2 `GET /api/vendor/sopirs` untuk sopir yang sama → `nomorSIM: null` (halaman Detail Sopir V2 tidak menampilkan nomor SIM, hanya Foto SIM "-").

### Hasil yang diharapkan
Hanya sopir yang masih ada (tidak terhapus) di legacy yang masuk; nomor SIM ikut.

### Hasil sebenarnya
- 29 sopir "ekstra", semuanya **Aktif** di V2, contoh `petugas_data:233`–`239` (nama "why", 7 baris), 310 Radit, 281 Jaenab, 211 Yura Yunani, 98 Jamian Jumina.
- Nomor SIM kosong di V2 untuk 5 sopir: ID 1 (`73638363836775`), 2 (`231231440001`), 97 (`SIMNOMOR001`), 111 (`SIM536523521`), 223 (`442355235-423523`).
- Info: 5 sopir legacy "Jaya ndaru" (ID 69–73, Tidak Aktif, data duplikat) menjadi 1 di V2.
- Kode akses kosong: sudah QC-051.

### Dugaan penyebab (belum diverifikasi)
Daftar legacy menyembunyikan sopir yang dihapus (soft delete), sedangkan migrasi mengambil semua baris tabel `petugas_data`.

### Bukti
`data/extracts/step8-compare.json` (Sopir), `master-check.json` (no. 60–65).

---

## QC-064 — Manajemen Transporter: alias dan No. WhatsApp kosong padahal ada di legacy

| Kolom | Isi |
|---|---|
| ID | QC-064 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG (data hilang, kecil) |
| Tingkat | Rendah (usulan) |

### Langkah
1. Legacy Darat admin → **Validasi Transporter** (`/adminprahu/bidder`) → cari email di tabel bawah, catat Alias dan Telp/WA.
2. V2 admin → **Manajemen Transporter** → Masukkan Email = email yang sama → Enter → Aksi › **Detail**.

### Hasil sebenarnya
| Email | Field | Legacy | V2 |
|---|---|---|---|
| przara04@gmail.com | Alias | ZARA (D) / ZR (L) | kosong |
| dunia.darat@yopmail.com | Alias | SLT250 | kosong |
| wnzahrah18@yopmial.com | Alias | ZARA | kosong |
| rozyfatchur8@gmail.com | Alias | ROZY | kosong |
| subuserfia1@yopmail.com | WhatsApp | 085878718877 | kosong |
| alinaptr0202@gmail.com | WhatsApp | 081228324278 | kosong |
| aherirhakruhejz@yopmail.com | WhatsApp | 0895397310385 | kosong |
| widyrahmat272@gmail.com | WhatsApp | 081938318975 | kosong |

Total: alias kosong 5, WA kosong 4 dari 231 transporter. Info: 3 akun bernama "-" di legacy tampil dengan nama lain di V2 (contoh `percobaan@yopmail.com` → "BIDDER COBA").

### Bukti
`data/extracts/step8-compare.json` (Transporter).

---

## QC-065 — Dashboard Operasional: total order Oktober 2026 tidak sama dengan jumlah order dibuat Oktober

| Kolom | Isi |
|---|---|
| ID | QC-065 |
| Akun | admin platform |
| Klasifikasi | BA_PO_CLARIFICATION |
| Tingkat | Rendah (usulan) |

### Langkah
1. V2 admin → **Dashboard › Operasional** (`/dashboard-operasional`), periode bawaan (mingguan, jendela 1–30 Nov, pembanding 1–31 Okt).
2. DevTools › Network: `GET /api/dashboard-operasional?period=mingguan` → `volume.totalOrder`.
3. V2 admin → **Order**: hitung order dengan tanggal buat Oktober 2026 (`GET /api/order`, field `createdAt`, WIB).

### Hasil sebenarnya
| Periode | Dashboard | Order dibuat (list) |
|---|---|---|
| November 2026 | 7 | 7 (sama) |
| Oktober 2026 | **34** | **28** |

### Pertanyaan
Tanggal apa yang dipakai dashboard untuk total order (tanggal buat, tanggal muat, atau lainnya)? Bila tanggal buat, selisih 6 order perlu dicek.

### Bukti
`data/extracts/menu-open-check.json`, `step9-order-dates.json`.

---

## Pembaruan untuk tiket lama (dari cek 26–27 Nov)

| Tiket | Pembaruan |
|---|---|
| QC-046 | Cek ulang 27 Nov: **masih terjadi**. Admin **Manajemen Invoice** → Aksi › **Lihat Invoice** pada 25 invoice migrasi: semuanya "Gagal membuka invoice", `GET /api/invoices/<id>/view` → 500 `libnspr4.so`. Bukti `data/extracts/invoice-pdf.json` |
| QC-046 | Cek ulang **4 Des** (laporan Jam user 18 Nov, LAN, transporter Monitoring Invoice): **masih terjadi di staging**. Transporter: Lihat Invoice → "Gagal membuka invoice" (`GET /api/vendor/finance/invoices/<id>/view` 500), Download Invoice → "Gagal mengunduh invoice" (`/download` 500). Admin: ASFF/4200023 dan 2022080854764 → `/api/invoices/<id>/view` 500. Semua 500 = `libnspr4.so` tidak ada. Bukti `data/extracts/invoice-pdf.json`, screenshot RH-16 di test-results |
| QC-046 | Cek ulang **8 Des ±08:40 WIB**: **masih terjadi**, keempat aksi gagal. (1) Transporter IK, Monitoring Invoice: Lihat → "Gagal membuka invoice" (`…/view` 500), Download → "Gagal mengunduh invoice" (`…/download` 500). (2) Admin: ASFF/4200023 dan 2022080854764, `/api/invoices/<id>/view` 500. (3) Uji 17: simpan invoice per order ORDD00002675 (DPP 42.310.000, total dikirim 42.310.000 = benar) → 500, order tetap `alreadyInvoiced=false`. (4) Uji 20: simpan per periode 1–30 Nov, PT. Jaya Sakti Mandiri Abadi (order ORDD00002673 tampil, DPP 2.050.000 benar) → 500. Semua 500 = `libnspr4.so` tidak ada. Bukti `data/extracts/qc046-recheck-20261208/`. Catatan otomasi: pemilih tanggal jatuh tempo diperbaiki (bulan Des 2026 diawali "30" milik November) |
| QC-037 | 13 dari 14 bank masih Tidak Aktif (BCA aktif karena uji QA). Ditambah 2 bank hilang (lihat QC-058). Master Bank masih hanya bisa dibuka lewat URL `/master/bank` |
| QC-038 / QC-044 | Jenis kontainer 14/14 Tidak Aktif, dimensi 0 (kecuali 20 DRY yang diubah QA). Jenis armada: 16 dari 17 hasil migrasi **tidak tampil** di **Master Unit › Jenis Armada** (tab hanya menampilkan 1 data uji "QATEST CDD Box"); semuanya tanpa dimensi padahal legacy punya (contoh CDD Box 420×200×170 cm). Bukti `step8-unit-tabs.json` |
| QC-050 A | Data Barang kosong juga pada order **Dibatalkan**: ORDD00002112 (legacy "Deskripsi"), ORDD00001500 (legacy "Beras") |
| QC-048 | Terkait QC-055 (email yang dipakai shipper sekaligus transporter) |
| QC-006 | Terlihat lagi di cek lelang: jumlah peserta V2 kurang 1 (93 → 92, 20 → 19). Untuk 93 → 92 penyebabnya QC-054 (BIDDER + Bidder digabung, dicek 28 Nov); 20 → 19 juga QC-054 (dua akun `PT SID BIDDER`, dicek 28 Nov). Total 105 lelang terdampak (Darat 12, Laut 93) |
| RH-21 | Admin kini punya menu **Manajemen Invoice** (`/monitoring-invoice`) — perlu diperbarui/ditutup |

Pertanyaan lain untuk developer (bukan tiket): order Darat `20230626-00206` tidak ada di V2; shipper nonaktif tidak muncul di "Bertindak untuk"; tombol "Lihat detail" staff transporter (`/vendor-portal/pengaturan-akun`) tidak pindah halaman.

---

# Tiket dari cek spesifikasi PHB001–PHB003 (Master Wilayah, Kemasan, Pelayaran) — 2026-11-30

Sumber: `docs/laporan-cek-spek-master-2026-11-30.md`, bukti di `data/extracts/phb-master/`. Pembanding: legacy demo Darat (Provinsi, Kota, Kemasan)
dan Laut (Kemasan, Pelayaran; Provinsi/Kota Laut hanya tampilan dari Darat). Keputusan user 30 Nov: "duplikat" = **harus sama dengan legacy**;
format "Kab." di Master Kota dibiarkan (tidak dijadikan temuan); API list master boleh dibaca akun non-admin (dipakai dropdown form).
Data uji bernama `QATEST<waktu>`, sudah dihapus semua. **Belum disampaikan ke developer.**

Alamat yang dipakai di semua tiket di bawah:

| Sistem | Alamat |
|---|---|
| V2 staging | `https://phbid-staging.prahu-hub.com` (API `https://apiphbid-staging.prahu-hub.com/api`) |
| Legacy Darat (demo) | `https://phbiddaratdemo.prahu-hub.com/adminprahu/...` |
| Legacy Laut (demo) | `https://phbidlautdemo.prahu-hub.com/adminprahu/...` |

Letak menu di V2 (admin): **Master Wilayah** › Master Provinsi, Master Kota. **Master Operasional** › Master Pelayaran, Master Kemasan.
Saran saat reproduksi: buka DevTools (F12) › tab **Network** sebelum mulai, supaya body request bisa dilihat. Pakai nama data uji berawalan `QATEST`
dan hapus lagi setelah selesai.

---

## QC-066 — DIBATALKAN (bukan tiket)

Keputusan user 4 Des 2026: perilaku nama Provinsi/Pelayaran yang membuang karakter `. - ' ( ) / & ,` **tidak dianggap tiket**.
Nomor QC-066 tidak dipakai ulang. Detail uji lama ada di `crud-extra.json`, `crud-extra2.json`.

---

## QC-067 — Master Kota: paging tidak stabil, 2 kota tampil dua kali dan 2 kota tidak pernah tampil

> **Status tiket: sudah diajukan ke developer (5 Des 2026).**

| Kolom | Isi |
|---|---|
| ID | QC-067 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG |
| Tingkat | Sedang (usulan): admin tidak bisa menemukan sebagian kota dengan menelusuri halaman; data tetap ada |

### Langkah
Catatan: masalah ini **tidak bisa dilihat dengan jelas di layar** (list hanya menampilkan per halaman, kota yang dobel/hilang berganti-ganti
dan jatuh di batas halaman). Pengecekan dilakukan lewat **Network/API** dari sesi admin yang sama.

1. Login sebagai admin platform di V2 staging. Buka DevTools (F12) › tab **Network**.
2. Sidebar: **Master Wilayah** › **Master Kota** (`/master/kota`). Pastikan tidak ada filter aktif dan jangan klik judul kolom.
3. Di kanan atas tabel, ubah **Tampilkan [20] data** menjadi **100**.
4. Klik halaman **1** s/d halaman terakhir (**6**) satu per satu. Di Network akan muncul `GET /api/city?page=1&limit=100` s/d `page=6`.
5. Klik tiap request › tab **Response** (atau klik kanan › **Copy** › **Copy response**): catat `meta.totalData` (total data) dan semua
   `data[].id` + `data[].name` dari keenam halaman (gabungkan di Excel/teks, 1 baris per kota).
6. Hitung jumlah `id` unik dan bandingkan dengan `meta.totalData`; cari `id` yang muncul dua kali. Untuk mencari kota yang tidak pernah muncul, bandingkan dengan
   `GET /api/city?limit=1000` (semua kota dalam satu respons).
7. Cek salah satu kota yang hilang lewat layar: **Filter** › ketik namanya › **Terapkan** → kota ditemukan (datanya ada).

### Hasil yang diharapkan
Gabungan halaman 1–6 berisi setiap kota **tepat satu kali** (jumlah `id` unik = `meta.totalData`).

### Hasil sebenarnya (dari respons API `GET /api/city?page=…&limit=100`)
| Tanggal | Total | Unik | Muncul 2 kali | Tidak pernah muncul |
|---|---|---|---|---|
| 30 Nov 2026 | 515 | 513 | `Kab. Kolaka`, `Kota Batu` | `Kab. Kolaka Utara`, `Kab. Banyuwangi` |
| 3 Des 2026 (cek ulang, 2× berturut-turut) | 518* | 517 | `Kab. Konawe` (hal. 1 dan 2) | `Kab. Konawe Kepulauan` |

\*518 = 515 + 3 kota uji QATEST yang masih tersisa.
- Kota yang dobel/hilang berubah setelah data bertambah, tetapi masalahnya tetap ada. Kota yang hilang tetap ditemukan lewat Filter.
- Baris yang dobel adalah **data yang sama persis** (id sama `572d452f-…`, bukan dua kota bernama sama).

### Penyebab (dari data respons API, 3 Des 2026)
- **Urutan list:** diurutkan dari tanggal dibuat (`createdAt`) yang terbaru. Kota hasil migrasi dibuat hampir bersamaan, sehingga 518 kota hanya punya 173 nilai tanggal yang berbeda.
- `Kab. Konawe`, `Kab. Konawe Selatan`, `Kab. Konawe Kepulauan` sama-sama `2026-11-20T03:01:38.036Z` dan jatuh tepat di batas halaman 1/2
  (baris 99–101). Karena nilainya seri, database bebas menentukan urutannya di tiap query: halaman 1 mengambil Konawe di baris 100,
  halaman 2 mengambil Konawe lagi di baris 1, dan Konawe Kepulauan terlewat.
- Usul: tambahkan `id` sebagai urutan kedua (`ORDER BY createdAt DESC, id`).

### Bukti
`usage.json` (`kotaPaging`, `kotaSearch`), `v2-data.json`; cek ulang 3 Des: `recheck-sedang-20261203.json`, `recheck-sedang-city2-20261203.json`.

---

## QC-068 — Master Provinsi/Kota/Kemasan/Pelayaran tidak sama dengan legacy (spesifikasi "duplikat")

> **Keputusan user 5 Des 2026: DIBATALKAN** — fitur Export, Status di form Tambah, kolom Logo, dan pilihan jumlah tampil memang tidak ada di V2 (bukan tiket).

| Kolom | Isi |
|---|---|
| ID | QC-068 |
| Akun | admin platform (V2); admin legacy Darat & Laut |
| Klasifikasi | LIKELY_BUG (tidak sesuai spesifikasi PHB001–PHB003 "duplikat legacy"; keputusan user 30 Nov: harus sama) |
| Tingkat | Sedang (usulan) |

### Langkah
Buka dua tab browser: legacy (login admin) dan V2 staging (login admin platform).

**1. Tombol Export (Provinsi & Kota)**
1. Legacy Darat: menu **MASTER** › **Provinsi** (`/adminprahu/masterprovinsi`). Di atas tabel ada tombol **Filter**, **Tambah Provinsi**, dan
   tautan **Export Data Provinsi**.
2. Legacy Darat: **MASTER** › **Kota** (`/adminprahu/masterkota`): ada tautan **Export Data Kota**.
3. V2: **Master Wilayah** › **Master Provinsi** dan **Master Kota**: di atas tabel hanya **+ Tambah …**, **Filter**, **Riwayat**.

**2. Field Status di form Tambah**
4. Legacy Darat: **Provinsi** › **Tambah Provinsi**: kolom **Nama Provinsi** dan **Status** (pilihan, terisi "Aktif").
5. Legacy Darat: **Kota** › **Tambah Kota**: kolom **Nama Kota**, **Nama Provinsi**, **Status** (terisi "Aktif").
6. Legacy Laut: **MASTER** › **Kemasan** › **Tambah Kemasan**: kolom **Nama Kemasan** dan **Status** ("Pilih Status").
7. Legacy Laut: **MASTER** › **Pelayaran** › **Tambah Pelayaran**: **Nama Pelayaran \***, **Logo Pelayaran \***, **Status** ("Pilih Status").
8. V2: buka **+ Tambah Provinsi**, **+ Tambah Kota**, **+ Tambah Kemasan**, **+ Tambah Pelayaran**: tidak ada kolom Status di keempat form.

**3. Kolom Logo di list Pelayaran**
9. Legacy Laut: **MASTER** › **Pelayaran** (`/adminprahu/pelayaran`): kolom tabel No, Nama Pelayaran, **Logo Pelayaran**, Status, Aksi (gambar logo tampil).
10. V2: **Master Operasional** › **Master Pelayaran**: kolom tabel No, Nama Pelayaran, Status, Aksi.

**4. Pilihan jumlah tampil**
11. Legacy: dropdown **Menampilkan [20] Data** di kanan atas list. V2: dropdown **Tampilkan [20] data**. Buka dan bandingkan pilihannya.

### Hasil yang diharapkan
Tampilan dan fungsi sama dengan legacy.

### Hasil sebenarnya
| No | Bagian | Legacy | V2 |
|---|---|---|---|
| 1 | Tombol Export di Master Provinsi & Master Kota | "Export Data Provinsi", "Export Data Kota" (Darat) | tidak ada |
| 2 | Field **Status** di form Tambah | ada di keempat master (Provinsi/Kota terisi "Aktif"; Kemasan/Pelayaran "Pilih Status") | tidak ada (selalu tersimpan Aktif) |
| 3 | Kolom **Logo Pelayaran** di list Pelayaran | ada | tidak ada |
| 4 | Pilihan jumlah tampil | 20 / 30 / 50 / 100 | 10 / 20 / 50 / 100 |

Dicek ulang 3 Des 2026 (V2 staging): poin 1, 2, 3 masih sama (`recheck068.json`, `recheck068-*-list.png`, `recheck068-*-tambah.png`).

Format logo `.bmp` (legacy menerima, V2 tidak) **tidak perlu** di V2 (keputusan user 4 Des 2026), jadi tidak termasuk tiket ini.
Tambahan V2 yang tidak ada di legacy (bukan temuan, untuk informasi): Import Data & Download Template (Kemasan, Pelayaran), Riwayat
Perubahan/Penghapusan (keempat master), sort kolom di Kota.

### Bukti
Screenshot `legacy-darat-masterprovinsi-list.png`, `legacy-darat-masterkota-list.png`, `legacy-darat-masterprovinsi-tambah.png`,
`legacy-darat-masterkota-tambah.png`, `legacy-laut-masterkemasan-tambah.png`, `legacy-laut-pelayaran-list.png`, `legacy-laut-pelayaran-tambah.png`
vs `v2-*-list.png`, `v2-*-tambah.png`; `legacy.json` (atribut `accept`), `v2-masters.json`.

---

## QC-069 — Edit Pelayaran mewajibkan Logo, padahal 16 pelayaran hasil migrasi tidak punya logo

> **Status tiket: sudah diajukan ke developer (5 Des 2026).**

| Kolom | Isi |
|---|---|
| ID | QC-069 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG / BA_PO_CLARIFICATION (terkait QC-057) |
| Tingkat | Rendah (usulan; turun dari Sedang 1 Des): Edit tetap bisa disimpan tanpa logo, tetapi logo 16 pelayaran migrasi kosong dan pratinjau rusak |

### Langkah
1. Login sebagai admin platform di V2 staging. Buka DevTools › Network.
2. Sidebar: **Master Operasional** › **Master Pelayaran** (`/master/pelayaran`). Ada 16 data, semuanya **Tidak Aktif** (QC-057).
3. Di Network, klik request `GET /api/pelayarans?...` › tab **Response**: lihat field `logoUrl` tiap pelayaran.
4. Klik ikon pensil (**Edit**) pada baris mana pun, contoh **SUNTRACO INTIM TRANSPORT**. Muncul pop-up "Edit Pelayaran".
5. Perhatikan: label **Logo Pelayaran \*** (bertanda wajib), kolom logo kosong ("Masukkan Logo Pelayaran"), dan kotak pratinjau menampilkan
   gambar rusak "Logo preview".
6. Klik **Batal** (QA tidak menyimpan karena ini data migrasi).
7. **Untuk developer (di data uji/salinan):** pada pelayaran migrasi tanpa logo, ubah **Status** menjadi **Aktif**, jangan pilih logo, klik
   **Simpan**. Catat apakah tersimpan atau muncul pesan "Logo harus diunggah".
8. Pembanding legacy: Laut › **MASTER** › **Pelayaran**: semua 24 pelayaran tampil dengan gambar logo.

### Hasil yang diharapkan
Logo legacy ikut dimigrasi (24 pelayaran legacy semuanya berlogo); tanda wajib pada Logo konsisten dengan perilaku Simpan.

### Hasil sebenarnya
- `logoUrl` 16/16 pelayaran migrasi berisi `/uploads/` saja, tanpa nama file (logo kosong). List V2 juga tidak punya kolom Logo (QC-068 no. 3),
  jadi admin tidak melihat bahwa logonya kosong.
- Form Edit menandai Logo wajib dan pratinjaunya rusak.
- Langkah 7 **sudah diuji QA 1 Des 2026** (saat mengaktifkan 16 pelayaran atas instruksi user, lihat QC-057): Simpan **berhasil tanpa logo**.
  Request hanya berisi `name` dan `status`; `logoUrl` tetap `/uploads/` (kosong). Jadi label "Logo Pelayaran \*" (wajib) **tidak ditegakkan**
  saat Edit, dan logo pelayaran migrasi tetap kosong.

### Bukti
`v2-pelayaran-edit.png`, `v2-data.json` (`pelayarans[].logoUrl`), `legacy-laut-pelayaran-list.png`, `crud.json` (edit pelayaran QA tanpa ganti logo → 200), `pelayaran-aktif.json` (16 pelayaran migrasi, Simpan tanpa logo → 200).

---

## QC-070 — Provinsi Tidak Aktif masih bisa dipilih di form Tambah Kota

| Kolom | Isi |
|---|---|
| ID | QC-070 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG |
| Tingkat | Rendah (usulan) |
| Status tiket | **Sudah diajukan ke developer (4 Des 2026)** |

> **Perubahan 4 Des 2026 (jawaban PO):** provinsi yang dinonaktifkan **disembunyikan di form Tambah Kota**, dan kota-kota di bawahnya
> **tidak** ikut berubah status. Dengan aturan QC-075, provinsi yang sudah punya kota juga boleh dinonaktifkan, jadi Langkah C ditambahkan.
> Form lain yang memakai pilihan provinsi/kota (Buat Order/Buat Lelang) **belum dibahas** di tiket ini, menunggu modul tersebut final.

### Langkah
**A. Siapkan data (admin platform)**
1. Login sebagai admin platform di V2 staging (`https://phbid-staging.prahu-hub.com/login`).
2. Sidebar: **Master Wilayah** › **Master Provinsi** › **+ Tambah Provinsi**. Isi **Provinsi \*** `QATEST Prov Aktif`, klik **Tambah Baris Input**,
   isi baris kedua `QATEST Prov Nonaktif` › **Simpan**.
3. Di list, klik **Filter** › ketik `QATEST Prov` › **Terapkan**. Klik ikon pensil (**Edit Data**) pada `QATEST Prov Nonaktif` › ubah **Status \***
   menjadi **Tidak Aktif** › **Simpan**. Pastikan kolom Status di list menjadi "Tidak Aktif".

**B. Cek form Tambah Kota (provinsi Tidak Aktif tanpa kota)**
4. **Master Kota** › **+ Tambah Kota**. Klik dropdown **Pilih Provinsi**, ketik `QATEST Prov`.
5. Lihat apakah `QATEST Prov Nonaktif` muncul dan bisa dipilih. `QATEST Prov Aktif` harus tetap muncul (pembanding).
6. Klik **Batal** (tidak perlu menyimpan).

**C. Provinsi yang sudah punya kota, lalu dinonaktifkan (mengikuti aturan QC-075)**
7. **Master Kota** › **+ Tambah Kota** › provinsi `QATEST Prov Aktif` › isi `QATEST Kota A`, **Tambah Baris Input**, isi `QATEST Kota B` › **Simpan**.
8. **Master Provinsi** › Filter `QATEST Prov` › Edit `QATEST Prov Aktif` › **Status \*** **Tidak Aktif** › **Simpan**.
   Jika muncul pop-up konfirmasi "Apakah Anda yakin ingin mengubah master data ini?" › **Ya/Simpan**. Pastikan Status di list "Tidak Aktif".
9. **Master Kota** › Filter `QATEST Kota` › status `QATEST Kota A` dan `QATEST Kota B` harus tetap **Aktif** (tidak ikut berubah).
10. **Master Kota** › **+ Tambah Kota** › dropdown **Pilih Provinsi** › ketik `QATEST Prov`: `QATEST Prov Aktif` (sekarang Tidak Aktif)
    seharusnya **tidak muncul**. Klik **Batal**.
11. **Master Kota** › Edit `QATEST Kota A` › lihat kolom **Provinsi**: tetap terisi `QATEST Prov Aktif` (tidak kosong). Klik **Batal**.
12. Admin › Edit `QATEST Prov Aktif` › **Status \*** **Aktif** › **Simpan** (kembalikan). Ulangi langkah 10: provinsi muncul lagi.

**D. Bersihkan (admin)**
13. Hapus `QATEST Kota A` dan `QATEST Kota B` dulu, lalu `QATEST Prov Aktif` dan `QATEST Prov Nonaktif`
    (provinsi yang masih punya kota tidak bisa dihapus).

### Hasil yang diharapkan
- Form **Tambah Kota** › **Pilih Provinsi**: provinsi Tidak Aktif **tidak muncul**, baik provinsi tanpa kota maupun provinsi yang sudah punya kota.
- Kota-kota di bawah provinsi yang dinonaktifkan **tidak** ikut berubah status, dan data kota tetap menampilkan provinsinya.
- Setelah provinsi diaktifkan lagi, provinsi muncul lagi di pilihan.

### Hasil sebenarnya (uji 30 Nov – 1 Des 2026)
- Admin › Tambah Kota › Pilih Provinsi: provinsi Tidak Aktif **muncul dan bisa dipilih** ❌ (langkah 4–5).
- Langkah C belum diuji. Menonaktifkan provinsi yang punya kota sudah bisa sejak perbaikan 3 Des (`PATCH` 200), tetapi pop-up konfirmasi
  aturan QC-075 belum ada.

### Bukti
`crud-extra.json` (langkah "kota: dropdown provinsi cari Prov Nonaktif"); screenshot `crudx-15`,
`crud-15-kota-dropdown-provinsi-menampilkan-Prov-B2-Tidak-A.png`; `relation-QATEST202612031510K-recheck.json` (K1 status provinsi 200).

---

## QC-071 — Halaman Riwayat master bisa dibuka shipper lewat URL

> **Keputusan user 5 Des 2026: DITUNDA** — tunggu modul keseluruhan selesai.
> **Recheck 10 Des 2026: FIXED, CLOSED oleh user 10 Des 2026.**

| Kolom | Isi |
|---|---|
| ID | QC-071 |
| Akun | shipper_a, shipper_b (transporter sudah ditolak) |
| Klasifikasi | LIKELY_BUG (akses) |
| Tingkat | Rendah (usulan): isi kosong, tidak ada data bocor |

### Langkah
1. Buka `https://phbid-staging.prahu-hub.com/login`, login sebagai akun **shipper**. Buka DevTools › Network.
2. Pastikan di sidebar tidak ada menu Master Wilayah, Master Pelayaran, atau Master Kemasan (yang ada hanya Master Waktu Perjalanan, Master Barang,
   Master Consignee, Master Sopir).
3. Pembanding: ketik di address bar `https://phbid-staging.prahu-hub.com/master/provinsi` › Enter. Halaman dialihkan ke `/akun-saya` (benar).
4. Ketik di address bar `https://phbid-staging.prahu-hub.com/master/riwayat/provinsi` › Enter.
5. Perhatikan: judul tab "Riwayat Master Provinsi", halaman terbuka dengan tab **Riwayat Perubahan** / **Riwayat Penghapusan**, tabel kosong.
6. Di Network, lihat `GET /api/audit/master/provinsi/changes?page=1&pageSize=20`: status **200**, total 0.
7. Ulangi langkah 4–6 untuk `/master/riwayat/kota`, `/master/riwayat/kemasan`, `/master/riwayat/pelayaran`.
8. Pembanding: logout, login sebagai **transporter**, buka URL yang sama: dialihkan ke `/vendor-portal/order`, API audit → **403**.

### Hasil yang diharapkan
Shipper dialihkan (seperti `/master/provinsi` → `/akun-saya`) dan API audit menolak (403), karena master ini hanya untuk admin.

### Hasil sebenarnya
Untuk shipper, keempat halaman Riwayat terbuka (kosong) dan API audit menjawab 200. Transporter sudah benar: dialihkan, API → 403
"Audit trail tidak tersedia untuk akun vendor".

### Bukti
`crud-nonadmin.json`, screenshot `crudnonadmin-05`, `-08`, `-11`, `-14` (shipper_a), `-19`, `-22`, `-25`, `-28` (shipper_b), `-33`, `-36`, `-39`, `-42` (transporter).

### Recheck 10 Des 2026 (staging, read-only): **FIXED, CLOSED oleh user 10 Des**
| Akun | `/master/riwayat/{provinsi,kota,kemasan,pelayaran}` | API audit `changes` + `deletions` (8 endpoint) |
|---|---|---|
| shipper | dialihkan ke `/akun-saya` (sama seperti `/master/provinsi`) | **403** `INSUFFICIENT_PERMISSION` |
| transporter | dialihkan ke `/vendor-portal/order` | 403 "Audit trail tidak tersedia untuk akun vendor" |
| platform_admin (pembanding) | terbuka, tab Riwayat Perubahan / Penghapusan berisi data | 200 berisi data |

Bukti: `tests/discovery/riwayat-acl.discovery.spec.ts`; `data/extracts/qc071-recheck-20261210/` (JSON per role, screenshot per halaman).

---

## QC-072 — DIBATALKAN (bukan tiket)

Keputusan user 4 Des 2026: temuan "Provinsi "test" tidak ikut dimigrasi" **tidak dianggap tiket**. Nomor QC-072 tidak dipakai ulang.

---

## QC-073 — Kota yang sudah dipakai order/lelang bisa dihapus; setelah itu provinsinya juga bisa dihapus

| Kolom | Isi |
|---|---|
| ID | QC-073 |
| Akun | admin platform; shipper |
| Klasifikasi | LIKELY_BUG (integritas data) |
| Tingkat | Tinggi (usulan): order/lelang aktif menunjuk ke kota/provinsi yang sudah dihapus |

> **Uji ulang 3 Des 2026 setelah perbaikan developer: SUDAH DIPERBAIKI ✅** (`relation-QATEST202612031510K-recheck.json`)
> - Hapus kota yang dipakai order FTL (`QATEST202612021033S Kota Tujuan`) → `DELETE /api/city/…` **409** "Data sudah digunakan"; kota tetap ada.
> - Hapus kota yang dipakai lelang + order FCL (`QATEST202612021420F Kota Tujuan`) → **409** "Data sudah digunakan".
> - Hapus provinsi yang punya kota (`QATEST202612021033S Prov`) → **409** "Tidak bisa hapus, data sudah digunakan pada kota" (sama dengan legacy).
> - Kontrol: kota/provinsi uji yang tidak dipakai tetap bisa dihapus (204) (`relation-QATEST202612031500K-recheck.json`).
> - **Uji ulang 4 Des** (`relation-QATEST202612040752M-mst2.json`): 4 kota uji, masing-masing dipakai **satu** master saja →
>   semua hapus ditolak **409** "Data sudah digunakan": kota Consignee, kota asal & kota tujuan Waktu Perjalanan, kota Pelabuhan.
>   Provinsinya → 409 "Tidak bisa hapus, data sudah digunakan pada kota". Setelah consignee/waktu perjalanan/pelabuhan uji dihapus,
>   keempat kota dan provinsinya bisa dihapus (204) (`-mstclean.json`, `-mst2clean.json`).
> - Catatan kecil: pesan V2 umum ("Data sudah digunakan"), legacy menyebut tempat pemakaiannya ("…di Master Pelabuhan PHBid Laut").
>   Tidak menghalangi; bisa jadi usulan perbaikan pesan (Rendah).

### Langkah
**A. Siapkan master uji (admin platform)**
1. Login `https://phbid-staging.prahu-hub.com/login` sebagai admin platform.
2. Sidebar **Master Wilayah** › **Master Provinsi** › **+ Tambah Provinsi** › isi `QATEST Prov` › **Simpan**.
3. **Master Wilayah** › **Master Kota** › **+ Tambah Kota** › **Pilih Provinsi** = `QATEST Prov` › **Kota/Kab. \*** = `QATEST Kota Asal` ›
   **Tambah Baris Input** › provinsi sama › `QATEST Kota Tujuan` › **Simpan**.

**B. Pakai kota tersebut (cukup salah satu; semuanya sudah diuji QA)**
4. *Lelang Spot Rate* (shipper) › **Lelang Spot Rate** › **Daftar Lelang** › **Buat Lelang** › **FTL**:
   - Durasi Lelang, Buka Lelang, Rencana Awal/Akhir Kirim, Jenis Armada;
   - **Data Pengirim**: Provinsi Asal `QATEST Prov`, Kota/Kab. Asal `QATEST Kota Asal`, alamat/PIC/WA;
   - **Data Penerima**: Kota/Kab. Tujuan `QATEST Kota Tujuan`;
   - **Selanjutnya** › centang 1 vendor › **Simpan**.
5. *Lelang Kontrak* (shipper) › **Lelang Kontrak** › **Buat Lelang** › **Buat Periode Kontrak** › Tanggal Awal/Akhir Kontrak, Durasi, Buka Lelang,
   Volume Armada, Jenis Armada, Data Pengirim/Penerima dengan kota QATEST › **Selanjutnya** › pilih vendor › **Simpan**.
6. *Order* (shipper) › **Order** › **Buat Order** › FTL dengan kota asal/tujuan QATEST › Data Barang › Vendor dan Harga › **Simpan**
   (butuh jenis armada berdimensi, lihat QC-078).
7. *Master Consignee* (shipper) › **Master Operasional** › **Master Consignee** › **Tambah Consignee** › Nama, Provinsi `QATEST Prov`,
   Kota/Kab. `QATEST Kota Asal` › **Simpan**.
8. *Master Waktu Perjalanan* (shipper) › **Master Waktu Perjalanan** › **Tambah Waktu Perjalanan** › Kota Asal `QATEST Kota Asal`,
   Kota Tujuan `QATEST Kota Tujuan`, Waktu Perjalanan 7 › **Simpan**.
9. *Master Pelabuhan* (admin) › **Master Operasional** › **Master Pelabuhan** › **Tambah Pelabuhan** › UN Code, Nama Pelabuhan,
   Kota/Kab. `QATEST Kota Tujuan` › **Simpan**.

**C. Hapus kota dan provinsi (admin)**
10. Buka DevTools (F12) › **Network**.
11. **Master Kota** › **Filter** › ketik `QATEST Kota Asal` › **Terapkan** › ikon tempat sampah › pop-up "Hapus data?" › **Hapus**. Lihat `DELETE /api/city/<id>`.
12. Ulangi untuk `QATEST Kota Tujuan`.
13. **Master Provinsi** › cari `QATEST Prov` › ikon tempat sampah › **Hapus**. Lihat `DELETE /api/provinces/<id>`.
14. Buka detail data dari langkah 4–9 dan lihat respons API-nya:
    - lelang `GET /api/lelang/<id>`: `pengirim[].cityId`;
    - order `GET /api/order/<id>`: `kotaAsalId`;
    - consignee `GET /api/consignees`: `cityId`, `provinceId`;
    - waktu perjalanan `GET /api/waktu-perjalanan`: `kotaAsalId`;
    - pelabuhan: `cityId`.

**D. Pembanding legacy (demo Darat, jangan sampai menyimpan)**
15. Login `https://phbiddaratdemo.prahu-hub.com` sebagai admin › **MASTER** › **Kota** › **Filter** › `Kota Surabaya` › ikon tempat sampah.
16. **MASTER** › **Provinsi** › `Jawa Timur` › ikon tempat sampah. Klik **Cancel** pada pesan yang muncul.

### Hasil yang diharapkan
Kota/provinsi yang sudah dipakai lelang/order ditolak dihapus dengan pesan "Data tidak dapat dihapus karena sudah digunakan",
seperti Master Kemasan (409 `IN_USE`).

**Perilaku legacy (diuji 3 Des 2026, demo Darat, tanpa menyimpan):** sebelum hapus, legacy memanggil `POST /adminprahu/docheckkotadata`
(dan `docheckprovinsidata`).
- **Kota Surabaya** (dipakai) → "Data Digunakan di Master Pelabuhan PHBid Laut" (hapus **ditolak**).
- **Jawa Timur** (punya kota) → "Tidak bisa hapus, data sudah digunakan pada kota".
- Kota/provinsi yang tidak dipakai (`kota abv`, `test`) → konfirmasi "Hapus?" biasa.

### Hasil sebenarnya
- Langkah 11–12: `DELETE /api/city/<id>` → **204** "Data berhasil dihapus", walaupun kota dipakai lelang `FTL-NRM-01/021226` dan order `ORD6181990602`.
- Langkah 13: setelah kotanya habis, `DELETE /api/provinces/<id>` → **204**.
- Langkah 14: lelang dan order tetap menyimpan `kotaAsalId` `8ecaf429-8725-4a0c-bd4c-a9845ca64ce3`, yang menunjuk ke kota yang sudah dihapus. Nama tetap tampil
  karena disalin (`kotaAsalName`), tetapi rujukan ID-nya menggantung.

- **Diulang 3 Des** dengan kota yang dipakai **Master Consignee**, **Master Waktu Perjalanan**, dan **Master Pelabuhan** (data uji QATEST…M):
  ganti nama dan nonaktif **diizinkan**, `DELETE /api/city/<id>` → **204** untuk kedua kota. Setelah itu provinsinya juga terhapus (204), walaupun
  consignee masih menyimpan `provinceId`-nya. Daftar Waktu Perjalanan tetap menampilkan nama kota yang sudah dihapus.
- **Diulang 2 Des 15:5x** dengan kota yang dipakai sekaligus oleh **Lelang Kontrak** `FTL-NRM-04/021226`, **lelang FCL** `FCL-NRM-03/021226`
  (status TUTUP), dan **order FCL** `ORD6201583349`: `DELETE /api/city/81612c46-…` → **204**. Ketiganya tetap menyimpan
  `cityId`/`kotaAsalId` `81612c46-e76a-403a-b0ca-478dab6b4efa` yang sudah dihapus.

### Bukti
`relation-QATEST202612021019R-try.json` (langkah "R3 kota asal: hapus", "R3 provinsi: hapus"), `relpeek.json`,
`relation-QATEST202612021420F-kotadel.json` (kontrak + lelang FCL + order FCL); screenshot `relation-*-R3-*`, `relation-*-T3-*`.

---

## QC-074 — Pelayaran yang sudah dipakai penawaran FCL bisa dihapus

| Kolom | Isi |
|---|---|
| ID | QC-074 |
| Akun | admin platform; transporter |
| Klasifikasi | LIKELY_BUG (integritas data) |
| Tingkat | Tinggi (usulan): penawaran/order FCL menunjuk ke pelayaran yang sudah dihapus |

> **Uji ulang 3 Des 2026 setelah perbaikan developer: SUDAH DIPERBAIKI ✅** (`relation-QATEST202612031500K-recheck.json`)
> - Pelayaran uji `QATEST202612031500K Pelayaran` dipakai penawaran FCL `FCL-NRM-01/150626` → hapus → `DELETE /api/pelayarans/…` **409**
>   "Data Sudah digunakan pada master harga" (`IN_USE`, `usedIn: ["penawaran"]`), sama dengan teks legacy.
> - **Uji ulang 4 Des 2026: pelayaran yang dipakai order FCL juga ditolak ✅** (`relation-QATEST202612040758F-fclorder.json`, `…-fcltry.json`)
>   - Lelang FCL uji `FCL-NRM-01/041226` → penawaran + jadwal kapal dengan pelayaran `QATEST202612040758F Pelayaran` → shipper membuat order `ORD6350366557` (MENUNGGU_KONFIRMASI).
>   - Admin hapus pelayaran → `DELETE /api/pelayarans/…` **409** "Data Sudah digunakan pada master harga" (`IN_USE`, `usedIn: ["penawaran","order"]`). Pelayaran tetap ada.
>   - Kota asal order yang sama → hapus → `DELETE /api/city/…` **409** "Data sudah digunakan" (QC-073 tetap aman untuk relasi order).
>   - Catatan kecil: pesannya tetap "master harga" walau yang memakai juga order; boleh disesuaikan, tidak wajib.

### Langkah
**A. Siapkan pelayaran uji (admin platform)**
1. Login admin › **Master Operasional** › **Master Pelayaran** › **+ Tambah Pelayaran** › Nama `QATEST Pelayaran` › **Pilih File** logo .png › **Simpan**.

**B. Pakai pelayaran di penawaran FCL**
2. Pastikan ada jenis kontainer aktif (saat ini tidak ada, lihat QC-078; QA mengaktifkan sementara `20 DRY` di **Master Unit** › tab **Jenis Kontainer**).
3. Login shipper › **Lelang Spot Rate** › **Buat Lelang** › **FCL**:
   - Pelabuhan Asal `Tanjung Perak (SUB)`, Pelabuhan Tujuan `Makassar (MAK)`;
   - Durasi Lelang `1 Jam`, Buka Lelang beberapa menit lagi, Rencana Awal/Akhir Kirim, Jenis Kontainer `20 DRY`;
   - Data Pengirim/Penerima;
   - **Selanjutnya** › cari dan centang vendor `PT. Saksa Timur Mandiri Jaya Abadi (IK)` › **Simpan**.
4. Setelah lelang **Sedang Buka**: login transporter (PT. Saksa Timur) › **Lelang Spot Rate** › **Daftar Lelang** › buka lelang tersebut › **+ Tambah Harga**.
   - **Pelayaran \*** `QATEST Pelayaran`;
   - Harga 1.000.000, PPN 11, PPh 2, **Mulai Berlaku** hari ini;
   - **Simpan** › pop-up "Apakah Harga Telah Sesuai?" › **Ya**.

**C. (Lanjutan sampai order FCL)**
5. Transporter › buka `/vendor-portal/penawaran/<id penawaran>/jadwal` › **Tambah Jadwal**:
   - **Direct**, Pelayaran `QATEST Pelayaran`, Nama Kapal, Voyage;
   - Open Stack, Closing Time, ETD, ETA **di dalam rentang Rencana Kirim** lelang;
   - **Simpan**.
6. Setelah lelang **Tutup**: shipper › **Daftar Lelang** › ikon **⋮** pada lelang › **Lihat Penawaran** › baris jadwal › **Pesan**.
7. Isi Jumlah Kontainer, lalu **Tanggal Permintaan Muat** di dalam rentang Rencana Kirim › **Selanjutnya** › **Simpan**.
   Order terbentuk (`POST /api/order/auction` 201, berisi `pelayaranId`).

**D. Hapus pelayaran (admin)**
8. DevTools › **Network**. **Master Pelayaran** › **Filter** › `QATEST Pelayaran` › **Terapkan** › ikon tempat sampah › **Hapus**. Lihat `DELETE /api/pelayarans/<id>`.
9. Cek `GET /api/vendor/penawaran?tab=SEMUA_PENAWARAN` (transporter) dan `GET /api/order/<id>` (shipper): field `pelayaranId`, `pelayaranName`.

**E. Pembanding legacy (demo Laut, jangan sampai menyimpan)**
10. Login `https://phbidlautdemo.prahu-hub.com` sebagai admin › **MASTER** › **Pelayaran** › **Filter** › `MERATUS` › ikon tempat sampah.
    Klik **Cancel** pada pesan yang muncul.

### Hasil yang diharapkan
Pelayaran yang dipakai penawaran/order ditolak dihapus ("sudah digunakan"), seperti Kemasan.

**Perilaku legacy (diuji 3 Des 2026, demo Laut, tanpa menyimpan):** legacy memanggil `POST /adminprahu/cek_harga_pelayaran`.
Untuk **MERATUS** hasilnya `"ada"`:
- **Edit** → konfirmasi "Data sudah digunakan pada master harga, yakin untuk mengedit ?" (tetap boleh diedit);
- **Hapus** → "Data Sudah digunakan pada master harga" (hapus **ditolak**).

### Hasil sebenarnya
- `DELETE /api/pelayarans/<id>` → **204**.
- Penawaran tetap berisi `pelayaranId` `981ff7a7-4ad3-46a0-af49-34eb7159583a` (sudah dihapus); `pelayaranName` masih nama lama.
- Info: ubah nama dan nonaktif juga diizinkan. Setelah nonaktif, pelayaran hilang dari pilihan **Input Harga** (benar).

- **Diulang 2 Des 15:5x sampai ke order**:
  1. Transporter menambah harga dengan pelayaran QATEST di lelang FCL `FCL-NRM-03/021226`, lalu menambah jadwal kapal
     (Pelayaran QATEST, kapal `QATEST… KAPAL UJI`, voyage QA001).
  2. Setelah lelang tutup, shipper membuka **Lihat Penawaran** › **Pesan** dan membuat order **ORD6201583349**
     (`POST /api/order/auction` 201, `pelayaranId` QATEST).
  3. Admin menghapus pelayaran → `DELETE /api/pelayarans/f116c889-…` **204**. Order tetap menyimpan
     `pelayaranId` `f116c889-af90-49f5-881f-81db28db8c8e` (sudah dihapus).

### Bukti
`relation-QATEST202612021327P-pel.json`, `relation-QATEST202612021420F-fclbid.json`, `-fcljadwal.json`, `-fclorder.json`, `-fcltry.json`,
`-kotadel.json`; screenshot `relation-*-P2-*`, `relation-*-P3-*`, `relation-*-F6-*`.

---

## QC-075 — Edit master wilayah (Provinsi/Kota) yang sudah dipakai: ikuti aturan baru PO (semua kolom bisa diubah + konfirmasi saat Simpan)

> **Status tiket: sudah diajukan ke developer (5 Des 2026).**

| Kolom | Isi |
|---|---|
| ID | QC-075 |
| Akun | admin platform; shipper; transporter (cek tampilan data yang memakai) |
| Klasifikasi | CHANGE_REQUEST (keputusan PO + developer, 4 Des 2026) |
| Tingkat | Sedang (usulan): admin belum bisa mengganti nama provinsi yang punya kota; tidak ada konfirmasi untuk master yang dipakai |

> **Perubahan 4 Des 2026:** hasil diskusi PO dan developer **menggantikan** hasil yang diharapkan sebelumnya
> ("nama dikunci, status boleh diubah", seperti legacy). Perbaikan server 3 Des yang menolak ganti nama provinsi (409)
> **perlu dibalik**. Usulan tiket QC-088 (sisa tampilan) **dibatalkan**.

### Aturan baru (berlaku hanya untuk master wilayah: Provinsi dan Kota)
1. Provinsi yang sudah berelasi dengan kota **tetap bisa diedit**.
2. Klik **Edit** → langsung buka pop-up form Edit. **Semua kolom aktif** dan bisa diubah
   (Provinsi: Nama, Status; Kota: Nama, Provinsi, Status). Status **Tidak Aktif** juga diizinkan.
3. Klik **Simpan** → **jika master sudah dipakai**, muncul pop-up konfirmasi:
   > **Apakah Anda yakin ingin mengubah master data ini?**
   >
   > Master data ini sudah digunakan. Perubahan yang Anda lakukan akan diterapkan pada seluruh data yang menggunakan master data ini.

   Jika master belum dipakai, langsung tersimpan tanpa pop-up ini.
4. Aturan yang sama berlaku untuk **Kota** yang sudah dipakai di **lelang** maupun **order**.
5. Jika **nama** diubah, **seluruh data yang memakai** master itu ikut menampilkan nama baru, **termasuk transaksi lama**
   (order selesai, invoice, dokumen/PDF).
6. Tidak berubah: master yang dipakai **tetap tidak bisa dihapus** (QC-073). Kemasan dan Pelayaran **tidak** ikut aturan ini.

### Langkah
**A. Siapkan data uji (admin platform)**
1. **Master Provinsi** › **+ Tambah Provinsi** › `QATEST Prov` › **Simpan**.
2. **Master Kota** › **+ Tambah Kota** › provinsi `QATEST Prov` › `QATEST Kota Asal` › **Simpan**. Ulangi untuk `QATEST Kota Tujuan`.
3. **Master Provinsi** › **+ Tambah Provinsi** › `QATEST ProvKontrol` › **Simpan** (tanpa kota, untuk pembanding).
4. Shipper › buat lelang memakai `QATEST Kota Asal` → `QATEST Kota Tujuan`, lalu buat order dari lelang itu (seperti QC-073 langkah 1–4).

**B. Provinsi yang punya kota**
5. Admin › **Master Provinsi** › cari `QATEST Prov` › ikon pensil (**Edit Data**).
6. Periksa: pop-up Edit langsung terbuka, kolom **Nama** dan **Status** aktif.
7. Ubah nama menjadi `QATEST Prov Ubah` › **Simpan** → periksa pop-up konfirmasi (teks persis seperti aturan 3) › **Batal** → data tidak berubah.
8. Ulangi langkah 7, lalu pilih **Ya/Simpan** → tersimpan.
9. **Master Kota** › kota `QATEST Kota Asal` › kolom Provinsi tampil `QATEST Prov Ubah`.
10. Edit `QATEST Prov Ubah` › **Status** Tidak Aktif › **Simpan** › konfirmasi → tersimpan. Kembalikan ke Aktif.

**C. Kota yang dipakai lelang dan order**
11. **Master Kota** › Edit `QATEST Kota Asal` › periksa kolom **Nama**, **Provinsi**, **Status** aktif.
12. Ubah nama menjadi `QATEST Kota Asal Ubah` › **Simpan** → pop-up konfirmasi muncul › **Ya/Simpan** → tersimpan.
13. Shipper › buka detail lelang dan detail order dari langkah 4 → kota asal tampil **`QATEST Kota Asal Ubah`**.
    Cek juga daftar order, tracking, dan invoice/PDF bila ada.
14. Ubah **Provinsi** kota tersebut ke `QATEST ProvKontrol` › **Simpan** › konfirmasi → tersimpan; detail order mengikuti.

**D. Pembanding (master belum dipakai)**
15. Edit `QATEST ProvKontrol` (setelah langkah 14 kosongkan dulu, atau pakai provinsi uji lain tanpa kota) › ubah nama › **Simpan**
    → tersimpan **tanpa** pop-up konfirmasi.

### Hasil yang diharapkan
Sesuai aturan baru 1–6 di atas.

### Hasil sebenarnya (uji terakhir 3 Des 2026, sebelum aturan baru)
- Provinsi punya kota → ubah **nama** → `PATCH /api/provinces/…` **409** "Provinsi sudah digunakan pada Master Kota. Hanya status yang dapat diubah." ❌ (aturan 1–2)
- Provinsi punya kota → ubah **status** → **200** ✅, tetapi **tanpa** pop-up konfirmasi ❌ (aturan 3).
- Kota dipakai lelang/order → ubah nama → **200** tanpa pop-up konfirmasi ❌ (aturan 3–4).
- Setelah nama kota diubah, detail lelang/order **masih menampilkan nama lama** ❌ (aturan 5) — lihat QC-076 langkah 3 (uji 2 Des).
- Ubah **Provinsi** pada kota yang dipakai: belum diuji.

Catatan: aturan ini sengaja **berbeda dari legacy** (legacy mengunci Nama Provinsi dan Nama/Provinsi Kota yang dipakai;
`legacyedit.json`, `legacyedit-darat-Jawa_Timur.png`).

### Bukti
`relation-QATEST202612031510K-recheck.json` (K1: status 200, nama 409), `relation-QATEST202612021033S-try2.json`,
`qc075-ui.json` + `qc075-ui-1/2.png` (form Edit tanpa pemberitahuan), `legacyedit*.json`.

---

## QC-076 — Konfirmasi: ubah nama/nonaktif Pelayaran yang dipakai diizinkan; transaksi lama tetap memakai nama lama

> **Jawaban PO 5 Des 2026:** (1) YA, pelayaran yang dipakai boleh diganti nama/dinonaktifkan tanpa pop-up konfirmasi. (2) Jawaban "YA" — perlu dipastikan: nama lama atau nama baru.

| Kolom | Isi |
|---|---|
| ID | QC-076 |
| Akun | admin platform; shipper; transporter |
| Klasifikasi | BA_PO_CLARIFICATION |
| Tingkat | Konfirmasi |

> **Perubahan 4 Des 2026:** bagian **Kota** sudah dijawab PO dan dipindah ke **QC-075** (aturan master wilayah).
> Tiket ini sekarang hanya untuk **Pelayaran** (bukan master wilayah, jadi tidak ikut aturan QC-075).

### Langkah
1. Siapkan pelayaran uji yang dipakai penawaran/order FCL (QC-074 langkah 1–3).
2. Admin › **Master Pelayaran** › Edit pelayaran tersebut › ubah nama menjadi `… Ubah` › **Simpan** → 200, tanpa konfirmasi.
3. Transporter/shipper › buka penawaran/order FCL: periksa nama pelayaran yang tampil.
4. Admin › Edit pelayaran › **Status** Tidak Aktif › **Simpan** → 200. Pelayaran hilang dari pilihan form penawaran.

### Pertanyaan
- Apakah pelayaran yang sudah dipakai memang boleh diganti nama/dinonaktifkan tanpa konfirmasi?
- Apakah penawaran/order lama harus tetap menampilkan nama saat transaksi dibuat, atau mengikuti nama baru?

Pembanding:
- Legacy (MERATUS, 3 Des 2026, tanpa menyimpan): peringatan "Data sudah digunakan pada master harga, yakin untuk mengedit ?";
  **Nama, Logo, dan Status tetap bisa diubah**. Sama dengan V2, kecuali V2 tidak memberi peringatan.
- Master wilayah (QC-075, aturan baru): boleh diubah, ada konfirmasi saat Simpan, nama baru ikut tampil di semua data.
- Kemasan V2 mengunci nama bila dipakai (QC-077).

### Bukti
`relation-QATEST202612021327P-pel.json`, `legacyedit*.json`.

---

## QC-077 — Kemasan: kunci nama kemasan yang dipakai hanya di sisi layar; "dipakai" hanya menghitung Master Barang

> **Keputusan user 5 Des 2026:** kunci nama di layar dan hitungan "dipakai" dari Master Barang **tidak apa-apa**. Diganti cek: apakah edit kemasan memengaruhi data yang berelasi (barang/order).

> **Cek ulang 5 Des 2026 (edit kemasan vs data berelasi), staging, data QA `QATEST202612021033S`** (`relation-QATEST202612021033S-kemcheck.json`, `kemcheck-*.png`):
> - Struktur: Barang menyimpan `kemasanId` (ikut master), Order menyimpan `kemasanName` (salinan teks saat order dibuat).
> - Kemasan dipakai Barang → Edit: pop-up "Kemasan sudah digunakan… Hanya status yang dapat diubah"; ketik nama baru tetap terkirim hanya `{"status":"true"}` → nama tidak berubah ✅.
> - Status **Tidak Aktif** → Barang tetap menampilkan kemasannya, Order tetap menampilkan nama kemasan ✅; kemasan hilang dari pilihan **Tambah Barang** ✅. Dikembalikan Aktif.
> - Barang dipindah ke kemasan lain → kemasan jadi `inUse=false` → nama bisa diubah (`QATEST… Kemasan Ubah`, 200). Order ORD6182627104 **tetap menampilkan nama lama** (API & halaman detail) — data order tidak ikut berubah.
> - Kesimpulan: edit kemasan **tidak merusak/mengubah** data yang berelasi. Catatan: perilaku ini berbeda dari aturan master wilayah (nama baru ikut ke transaksi lama), tetapi aturan itu memang hanya untuk Provinsi/Kota. Semua data uji sudah dikembalikan seperti semula.

| Kolom | Isi |
|---|---|
| ID | QC-077 |
| Akun | admin platform; shipper |
| Klasifikasi | LIKELY_BUG (perlu konfirmasi developer) |
| Tingkat | Sedang (usulan) |

### Langkah
**A. Kemasan migrasi yang dipakai di legacy (tanpa menyimpan apa pun)**
1. Legacy Darat (login admin) › **MASTER** › **Kemasan** › Filter `KARDUS` › ikon edit. Lihat Network: `POST /adminprahu/kemasancek` →
   "Data sudah digunakan pada order pesanan"; kolom **Nama Kemasan** terkunci. Klik **Batal**.
2. V2 (login admin) › **Master Operasional** › **Master Kemasan** › Filter `KARDUS` › ikon pensil. Perhatikan: **tidak** muncul pop-up
   "Kemasan sudah digunakan", kolom **Nama** bisa diketik. Klik **Batal** (jangan Simpan).
3. Di DevTools Network, lihat `GET /api/kemasans/<id KARDUS>`: `inUse` dan `usedIn`.
4. Ulangi langkah 2–3 untuk `SAK`, `PALLET`, `BALL` (hasil sama), lalu untuk pembanding `KARTON` (dipakai Barang di V2): muncul pop-up
   "Kemasan sudah digunakan… Hanya status yang dapat diubah".

**B. Kemasan baru yang dipakai Barang**
1. Admin › **Master Kemasan** › **+ Tambah Kemasan** › `QATEST Kemasan` › **Simpan**.
2. Shipper › **Master Barang** › **Tambah Barang** › isi Kode SKU, Nama Barang, **Kemasan** `QATEST Kemasan`, Berat/Panjang/Lebar/Tinggi › **Simpan**.
3. Admin › Master Kemasan › Edit `QATEST Kemasan`. Muncul pop-up "Kemasan sudah digunakan… Hanya status yang dapat diubah" › **Lanjutkan** ›
   ubah status › **Simpan**. Lihat body `PATCH /api/kemasans/<id>`.
4. Lihat `GET /api/kemasans/<id>`: field `inUse`, `usedIn`.

### Hasil yang diharapkan
Seperti legacy:
- Kemasan dianggap **dipakai** bila sudah dipakai **order** (legacy: "Data sudah digunakan pada order pesanan"), bukan hanya Master Barang.
- Kemasan dipakai → **nama dikunci, status tetap bisa diubah**, dan hapus ditolak. Kunci nama juga berlaku di server, bukan hanya di layar.

### Hasil sebenarnya
- Kunci nama terjadi karena layar tidak mengirim field `name` (body hanya `{"status":"true"}`). Dari kode V2 (`getKemasan` → `inUse`), tidak terlihat
  penolakan di server untuk PATCH yang membawa `name`. **Belum diuji langsung ke API** (aturan QA: tulis hanya lewat layar).
- `usedIn` hanya berisi `["Barang"]` (25 kemasan dicek). Apakah order/lelang juga dihitung belum bisa dipastikan, karena order selalu memakai
  kemasan lewat barang; perlu konfirmasi developer.
- Hapus sudah benar: kemasan dipakai ditolak dengan 409 `IN_USE`.
- **Pembanding legacy (demo Darat & Laut, 3 Des 2026):** Edit **KARDUS** → `POST /adminprahu/kemasancek` = "Data sudah digunakan pada order
  pesanan". Form Edit terbuka dengan **kolom nama terkunci** (hanya status), sama dengan V2. Legacy menghitung pemakaian dari **order pesanan**,
  sedangkan V2 hanya dari Barang.

- **Cek ulang 3 Des 2026 (dampak nyata):** legacy Darat menandai **22 dari 23** kemasan sebagai dipakai (`detail = ada`). Di V2, **11** di antaranya
  justru `inUse=false` sehingga **nama bisa diubah** dan kemungkinan **bisa dihapus**:
  `SAK`, `LEMBAR`, `CBM`, `PALLET`, `KARDUS`, `BALL`, `JERIGEN`, `RAK`, `BOTOL`, `Yogs`, `pol`.
  Contoh: **KARDUS** di legacy → "Data sudah digunakan pada order pesanan"; di V2 `GET /api/kemasans/<id KARDUS>` → `inUse: false, usedIn: []`,
  dan klik Edit langsung membuka form **Edit Kemasan** dengan **Nama Kemasan bisa diketik**, tanpa pop-up (dicek di layar 3 Des, tidak disimpan;
  `kardusedit-KARDUS.png`, `kardusedit-SAK.png`; pembanding `kardusedit-KARTON.png` muncul pop-up).
  Hapus kemasan migrasi tidak dicoba (aturan QA: jangan ubah master asli). Bila developer memastikan hapus juga lolos, tingkat bisa naik ke **Tinggi**
  (sama seperti QC-073/QC-074).

### Bukti
`detail.json` (`inUse`/`usedIn` 25 kemasan), `relation-QATEST202612021019R-try.json` (langkah R3 kemasan), `legacyedit.json` (form Edit legacy),
`legacy.json`/`legacy-replay.json` (`detail` per kemasan legacy), `recheck-sedang-kemasan-20261203.json` (cek ulang V2), `kardusedit.json` + `kardusedit-*.png`.

---

## QC-078 — Tidak ada jenis armada aktif yang punya dimensi, sehingga order FTL tidak bisa dibuat

| Kolom | Isi |
|---|---|
| ID | QC-078 |
| Akun | shipper; admin platform |
| Klasifikasi | LIKELY_BUG / data master (terkait QC-038, QC-044) |
| Tingkat | Sedang (usulan): Buat Order FTL selalu gagal di staging |

### Langkah
1. Login shipper › **Order** › **Buat Order** › **FTL** › **Pilih Jenis Armada** `CDD Box` (atau armada lain) › isi semua data › **Selanjutnya**
   sampai langkah akhir › **Simpan**.
2. Lihat `GET /api/jenis-armada/grouped?status=true&limit=999`: field `dimensions` setiap armada.
3. Shipper › **Lelang Spot Rate** › **Buat Lelang** › **FCL** (atau **Order** › **Buat Order** › **FCL**) › klik **Pilih Jenis Kontainer**: daftar kosong.
   Lihat `GET /api/jenis-kontainers?status=true&limit=999`.
4. Admin › **Master Operasional** › **Master Unit**:
   - tab **Jenis Armada** (dimensi armada): hanya ada `QATEST CDD Box` (data uji QA, Tidak Aktif);
   - tab **Jenis Kontainer**: 14 kontainer, semuanya **Tidak Aktif**; buka Edit (lalu **Batal**) untuk melihat panjang/lebar/tinggi = 0, kecuali `20 DRY`.

### Hasil yang diharapkan
- Setiap jenis armada aktif punya minimal satu dimensi aktif, sehingga Buat Order/Lelang FTL bisa disimpan.
- Jenis kontainer hasil migrasi (20 DRY, 40 DRY, 40 HC, dst.) aktif dan punya dimensi, sehingga pilihan Jenis Kontainer di FCL tidak kosong.

### Hasil sebenarnya (dicek ulang 3 Des 2026, masih sama)
- `POST /api/order` → **400** "Jenis Armada Dimensi harus dipilih".
- 14/14 jenis armada aktif punya `dimensions: []`. Di **Master Unit › Jenis Armada** hanya ada 1 dimensi, yaitu data uji `QATEST CDD Box` (Tidak Aktif).
- 14/14 jenis kontainer **Tidak Aktif**; 13 di antaranya berdimensi 0 (panjang/lebar/tinggi/volume/kapasitas = 0). Hanya `20 DRY` yang punya dimensi.
- Order baru bisa dibuat setelah QA mengaktifkan sementara armada uji `QATEST CDD Box` yang punya dimensi (lalu dinonaktifkan lagi).
- Hal yang sama untuk **FCL**: `GET /api/jenis-kontainers?status=true` → **0 kontainer aktif**, sehingga pilihan **Jenis Kontainer** di Buat Lelang/Order
  FCL kosong. Untuk uji, QA mengaktifkan sementara `20 DRY` (satu-satunya yang punya dimensi), lalu menonaktifkannya lagi (2 Des).

### Bukti
`relpeek.json` (jenis-armada grouped), `relation-QATEST202612021019R.json` (langkah "R2 shipper: buat order"), cek ulang `recheck-sedang-20261203.json`.

---

## QC-079 — Logo pelayaran tepat 4 MB lolos di layar, tetapi ditolak server

> **Status tiket: sudah diajukan ke developer (5 Des 2026).**

| Kolom | Isi |
|---|---|
| ID | QC-079 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG |
| Tingkat | Rendah (usulan) |

### Langkah
1. Siapkan dua file PNG:
   - `logo-4mb-exact.png` berukuran **persis 4.194.304 byte** (4 × 1024 × 1024);
   - `logo-4mb-plus1.png` berukuran **4.194.305 byte** (4 MB + 1 byte).
   File uji QA ada di `data/qa-files/`. Cek ukuran di Properties file (lihat "byte", bukan "MB").
2. Login sebagai admin platform di V2 staging. Buka DevTools (F12) › tab **Network**.
3. Sidebar: **Master Operasional** › **Master Pelayaran** › klik **+ Tambah Pelayaran** (`/master/pelayaran/tambah`).
4. Kolom **Nama Pelayaran \***: ketik `QATEST Logo 4MB`.
5. Kolom **Logo Pelayaran \***: klik **Pilih File** (bukan tombol **Import Data**) › pilih `logo-4mb-exact.png`.
   Perhatikan: tidak ada pesan error di bawah kolom logo, nama file tampil.
6. Klik **Simpan**. Lihat pesan yang muncul di layar, lalu di Network klik `POST /api/pelayarans/bulk` › tab **Response**.
7. Pembanding: ulangi langkah 3–5 dengan nama `QATEST Logo 4MB+1` dan file `logo-4mb-plus1.png`. Perhatikan pesan di bawah kolom logo
   sebelum klik **Simpan**.
8. Bersihkan: jika ada pelayaran `QATEST Logo…` yang tersimpan, hapus lewat ikon tempat sampah › **Hapus**.

### Hasil yang diharapkan
Batas "Maksimal 4MB" sama di layar dan di server:
- file tepat 4 MB **diterima** dan tersimpan; **atau**
- file tepat 4 MB **ditolak di layar** dengan pesan yang sama seperti file 4 MB + 1 byte.

### Hasil sebenarnya
- Langkah 5–6 (tepat 4 MB): layar menerima file, tetapi `POST /api/pelayarans/bulk` → **400** "Ukuran file maksimum 4 MB". Data tidak tersimpan.
- Langkah 7 (4 MB + 1 byte): langsung ditolak di layar sebelum Simpan (benar).
- Artinya layar memakai batas "≤ 4 MB", server memakai "< 4 MB".

### Bukti
`full-pelayaran.json` (langkah "C logo logo-4mb-exact.png").

---

## QC-080 — DIBATALKAN (bukan tiket)

Keputusan user 4 Des 2026: temuan "Batas panjang nama Pelayaran maks 200 karakter, master lain 255" **tidak dianggap tiket**. Nomor QC-080 tidak dipakai ulang.

---

## QC-081 — Pop-up "Batalkan Lelang" memakai tombol "Batalkan Order"

| Kolom | Isi |
|---|---|
| ID | QC-081 |
| Akun | shipper |
| Klasifikasi | LIKELY_BUG (teks) |
| Tingkat | Rendah (usulan) |

### Langkah
1. Login shipper › **Lelang Spot Rate** › **Daftar Lelang**.
2. Pada kartu lelang berstatus **Belum Buka**, klik ikon **⋮** › **Batalkan**.

### Hasil yang diharapkan
Tombol konfirmasi bertuliskan "Batalkan Lelang".

### Hasil sebenarnya
Judul pop-up "Batalkan Lelang", tetapi tombolnya **"Batalkan Order"**. Setelah diklik, lelang dibatalkan (`PATCH /api/lelang/<id>/cancel` 200 "Lelang berhasil dibatalkan").

### Bukti
Screenshot `relation-01-C-batalkan-lelang-6b0d9d16-….png`.

---

## QC-082 — DIBATALKAN (bukan tiket)

Keputusan user 4 Des 2026: temuan "Filter status Master Kemasan tidak punya opsi "Semua Status"" **tidak dianggap tiket**. Nomor QC-082 tidak dipakai ulang.

---

## QC-083 — Urutan kolom Kota/Kab. membedakan huruf besar/kecil

> **Keputusan user 5 Des 2026: DIBATALKAN** (tidak perlu).

| Kolom | Isi |
|---|---|
| ID | QC-083 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG (UI) |
| Tingkat | Rendah (usulan) |

### Langkah
1. Login sebagai admin platform di V2 staging.
2. Sidebar: **Master Wilayah** › **Master Kota** (`/master/kota`). Pastikan tidak ada filter aktif (**Filter** › **Reset** bila perlu).
3. Klik judul kolom **Kota/Kab.** **satu kali** (urutan A→Z). Lihat 5 baris pertama dan pindah ke halaman terakhir, lihat 5 baris terakhir.
4. Klik judul kolom **Kota/Kab.** **sekali lagi** (urutan Z→A). Lihat 5 baris pertama.
5. Perhatikan posisi nama kota yang diawali **huruf kecil** (contoh data staging `kota abv`) dibanding nama yang diawali huruf besar
   (`Kota Yogyakarta`, `Kota Tual`, …).
6. Pembanding legacy (opsional): Legacy Darat › **MASTER** › **Kota**: lihat cara urutnya.

### Hasil yang diharapkan
Urutan alfabet **tanpa membedakan huruf besar/kecil**: `kota abv` berada di antara nama berawalan "Kota …" yang lain
(misalnya sebelum `Kota Ambon` pada A→Z), bukan dipisah di ujung list.

### Hasil sebenarnya
- Langkah 4 (Z→A): baris pertama `kota abv` (huruf kecil), baru kemudian `Kota Yogyakarta`, `Kota Tual`, …
- Urutan dibuat per kode huruf (huruf kecil dianggap "lebih besar" dari semua huruf besar), bukan alfabet biasa.

### Bukti
`full-riwayatprov-kota.json` (langkah "kota: A sort Kota/Kab.").

---

## QC-084 — Import Kemasan/Pelayaran: baris kosong dibuang diam-diam, file bukan .xlsx tanpa pesan, template Pelayaran tanpa kolom logo

> **Keputusan user 5 Des 2026: DIBATALKAN** — perilaku import memang seperti ini (by design).

| Kolom | Isi |
|---|---|
| ID | QC-084 |
| Akun | admin platform |
| Klasifikasi | LIKELY_BUG (UX) |
| Tingkat | Rendah (usulan) |

### Langkah
**A. Import Kemasan: baris kosong**
1. Login sebagai admin platform di V2 staging. Buka DevTools (F12) › tab **Network**.
2. Sidebar: **Master Operasional** › **Master Kemasan** › **+ Tambah Kemasan** › klik **Download Template**. File `.xlsx` terunduh.
3. Buka file di Excel/LibreOffice. Isi mulai baris 3:
   - baris 3: kolom nama **dikosongkan** (kolom No tetap diisi `1`);
   - baris 4: No `2`, nama `QATEST ImpY`.
   Simpan file (tetap format `.xlsx`).
4. Kembali ke form Tambah Kemasan › klik **Import Data** › pilih file tersebut.
5. Perhatikan pesan di layar dan jumlah baris yang masuk ke form. Klik **Batal** (atau **Simpan** lalu hapus `QATEST ImpY` di langkah 13).

**B. Import Kemasan: file bukan .xlsx**
6. Di form Tambah Kemasan › **Import Data** › pilih file gambar `.png` (file apa saja).
7. Perhatikan layar (apakah ada pesan), lalu di Network klik `POST /api/master-import/kemasan/parse` › tab **Response**.

**C. Template Pelayaran tanpa kolom logo**
8. Sidebar: **Master Operasional** › **Master Pelayaran** › **+ Tambah Pelayaran** › **Download Template**.
9. Buka file: lihat judul kolom yang tersedia.
10. Isi 2 baris: `QATEST ImpPel 1`, `QATEST ImpPel 2` › simpan file.
11. Kembali ke form › **Import Data** › pilih file › 2 baris masuk ke form › klik **Simpan**.
12. Perhatikan pesan di setiap baris.

**D. Bersihkan**
13. Hapus data `QATEST Imp…` yang sempat tersimpan (ikon tempat sampah › **Hapus**).

### Hasil yang diharapkan
- Langkah 5: baris yang namanya kosong **diberi tahu** (contoh "Baris 3: nama kosong, dilewati"), bukan dibuang tanpa pesan.
- Langkah 7: muncul pesan di layar "Hanya file .xlsx yang diperbolehkan".
- Langkah 9–12: ada cara mengisi logo untuk data import (kolom logo di template, atau pesan yang jelas bahwa logo harus diunggah per baris
  sebelum Simpan).

### Hasil sebenarnya
- Langkah 5: muncul "1 baris dimuat dari file". Baris nama kosong dibuang **tanpa pemberitahuan**.
- Langkah 7: `POST /api/master-import/kemasan/parse` → **400** "Hanya file .xlsx yang diperbolehkan", tetapi **tidak ada pesan** di layar.
- Langkah 9: template Pelayaran hanya berisi kolom **No** dan **Pelayaran**.
- Langkah 11–12: setiap baris ditolak "Logo harus diunggah", sehingga logo tetap harus diunggah satu per satu.
- Yang sudah benar: template terunduh; import file valid mengisi form dan tersimpan setelah **Simpan**; file tanpa data diberi pesan.

### Bukti
`full-importkemasan-importpelayaran.json`, `full-template-kemasan.xlsx`, `full-template-pelayaran.xlsx`.

---

## QC-085 — DIBATALKAN (bukan tiket)

Keputusan user 4 Des 2026: temuan "Sisa master Kecamatan/Kelurahan masih ada di kode hak akses V2" **tidak dianggap tiket**. Nomor QC-085 tidak dipakai ulang.

---

## QC-086 — Order dari lelang: label jadwal kapal tertukar ("Berangkat (ETA)" / "Tiba (ETD)")

| Kolom | Isi |
|---|---|
| ID | QC-086 |
| Akun | shipper |
| Klasifikasi | LIKELY_BUG (teks) |
| Tingkat | Rendah (usulan) |

### Langkah
1. Login shipper › **Lelang Spot Rate** › **Daftar Lelang** › kartu lelang FCL berstatus **Tutup** yang punya penawaran berjadwal › **⋮** › **Lihat Penawaran**.
2. Pada baris jadwal, klik **Pesan**. Halaman **Buat Order dari Lelang** terbuka.
3. Isi Jumlah Kontainer › **Selanjutnya** sampai langkah **Vendor dan Harga**. Lihat panel **Jadwal Kapal**.

### Hasil yang diharapkan
"Berangkat (ETD)" dan "Tiba (ETA)".

### Hasil sebenarnya
Tertulis **"Berangkat (ETA)"** dengan tanggal ETD, dan **"Tiba (ETD)"** dengan tanggal ETA. Tanggalnya benar, labelnya tertukar.

### Bukti
Screenshot `relation-01-F6-shipper-buat-order-FCL-dari-penawaran-pelayaran-QA-.png`.

---

## QC-087 — Pesan dari jadwal yang tidak valid: halaman hanya menampilkan "Penawaran tidak dapat dimuat."

| Kolom | Isi |
|---|---|
| ID | QC-087 |
| Akun | shipper; transporter |
| Klasifikasi | LIKELY_BUG (UX) |
| Tingkat | Rendah (usulan) |

### Langkah
1. Transporter menambah jadwal kapal yang ETD/ETA-nya **melewati Rencana Akhir Kirim** lelang. Diuji: lelang 3–4/12, jadwal ETD 4/12 dan ETA 6/12.
   Jadwal tersimpan tanpa peringatan.
2. Setelah lelang tutup: shipper › **Lihat Penawaran** › tombol **Pesan** pada jadwal tersebut (aktif).

### Hasil yang diharapkan
- Jadwal yang tidak sesuai rencana kirim ditolak saat disimpan, atau tombol Pesan nonaktif dengan alasan.
- Atau halaman order menampilkan alasan dari server.

### Hasil sebenarnya
- Halaman **Buat Order dari Lelang** hanya menampilkan "Penawaran tidak dapat dimuat."
- Di Network, `GET /api/order/auction-source/<penawaranId>?jadwalId=…` → **422** "Jadwal Kapal melewati Rencana Akhir Kirim" (alasan tidak ditampilkan).
- Sebagai pembanding, tanggal muat di luar rencana kirim diberi pesan yang jelas: "Tanggal permintaan muat harus berada dalam rentang rencana awal kirim
  hingga rencana akhir kirim".

### Bukti
`ordflow.json` (`net`), screenshot `ordflow-after-order-button.png`; `relation-QATEST202612021420F-fcljadwal.json`.

---

## Data uji yang tertinggal dari tiket QC-073 s/d QC-087
- Lelang `FTL-NRM-01/021226` dan `FTL-NRM-02/021226`: **dibatalkan** oleh QA.
- Order `ORD6181990602` dan `ORD6182627104`: vendor PT. Saksa Timur, status MENUNGGU_PENUGASAN.
- Barang `QATEST202612021019RSKU` dan `QATEST202612021033SSKU`.
- Kemasan `QATEST202612021019R Kemasan` dan `QATEST202612021033S Kemasan`.
- Provinsi `QATEST202612021033S Prov` dan kota `QATEST202612021033S Kota Asal Ubah` / `QATEST202612021033S Kota Tujuan`.
- Penawaran FCL (Rp1.090.000, pelayaran `QATEST202612021327P Pelayaran` yang sudah dihapus) di lelang uji `FCL-NRM-01/150626`
  milik shipper uji PT. Jaya Sakti Mandiri Abadi.
- Uji lanjutan 2 Des sore (tag `QATEST202612021420F`):
  - Lelang FCL `FCL-NRM-03/021226` (TUTUP), dengan penawaran dan 2 jadwal kapal dari PT. Saksa Timur.
  - Order FCL `ORD6201583349` (MENUNGGU_KONFIRMASI).
  - Lelang Kontrak `FTL-NRM-04/021226`: **dibatalkan**.
  - Provinsi `QATEST202612021420F Prov` dan kota `… Kota Tujuan` (kota asal dan pelayaran sudah terhapus pada uji QC-073/QC-074).
  - Kontainer `20 DRY` diaktifkan sementara, lalu **dikembalikan ke Tidak Aktif**.
- Uji ulang 3 Des (tag `QATEST202612031500K` / `…1510K`):
  - Pelayaran `QATEST202612031500K Pelayaran` + penawaran FCL Rp1.000.000 di lelang uji `FCL-NRM-01/150626` (PT. Saksa Timur).
    Pelayaran tidak bisa dihapus selama penawarannya ada (sesuai perbaikan QC-074); tombol hapus penawaran tidak ditemukan otomatis oleh QA.
  - Provinsi `QATEST202612021033S Prov` sempat dinonaktifkan lalu **dikembalikan ke Aktif**. Provinsi/kota kontrol `…1500K` sudah dihapus.
- Uji ulang 4 Des (tag `QATEST202612040752M`): provinsi, 4 kota, consignee, waktu perjalanan, dan pelabuhan uji **sudah dihapus semua**.
- Uji ulang 4 Des (tag `QATEST202612040758F`):
  - Lelang FCL `FCL-NRM-01/041226` (TUTUP) + penawaran dan jadwal kapal dari transporter uji.
  - Order FCL `ORD6350366557` (MENUNGGU_KONFIRMASI).
  - Provinsi `QATEST202612040758F Prov`, kota `… Kota Asal` dan `… Kota Tujuan`, pelayaran `… Pelayaran` (tidak bisa dihapus karena dipakai order).
  - Kontainer `20 DRY` diaktifkan sementara, lalu **dikembalikan ke Tidak Aktif** (PATCH 200, status false).
