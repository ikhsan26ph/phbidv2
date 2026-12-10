# Pertanyaan Konfirmasi — PHBID V2 QA (17 Nov 2026)

Cara menjawab: tulis nomor dan pilihan, mis. `1A, 2B, 3: pakai admin, 4: tidak ada, ...`.
Tanda ★ = paling menentukan; jawab ini dulu.

## Bagian 1 — Izin keamanan
**1 ★ Mode catat GET (sementara).** Saat ini browser boleh memuat 70 alamat API jenis "GET" (baca data) yang belum dipastikan developer tidak mengubah apa pun. Anda sempat bilang "coba saja, nanti konfirmasi aku".
 A. Ya, boleh dilanjutkan sementara sambil developer mengonfirmasi (saran saya)
 B. Tidak, hentikan dulu sampai developer mengonfirmasi
**2. Siapa developer yang bisa mengonfirmasi** bahwa 70 alamat tersebut hanya membaca data? (daftar: `docs/discovery-report.md` §7)
**3. Peta dan file unggahan.** Halaman tracking memuat gambar peta dan `/uploads/` dari domain di luar aplikasi. Boleh dimuat (hanya membaca)?
 A. Boleh  B. Tidak, biarkan diblokir (peta kosong di screenshot)

## Bagian 2 — Akun
**4 ★ Akun shipper.** Dokumen minta membandingkan "shipper A" dan "shipper B" (organisasi berbeda). Akun `akun shipper` hanya satu.
 A. Akun ini punya lebih dari satu organisasi (bisa ganti lewat pemilih di header)
 B. Hanya satu organisasi, tapi ada akun shipper lain (mohon isi di `.env` sebagai `PHBID_SHIPPER_B_*`)
 C. Tidak ada akun lain, RH-05 dan RH-25 ditunda
**5. Transporter.** Akun `akun transporter` dipakai untuk transporter Laut dan Darat. Benar satu akun yang sama?

## Bagian 3 — Arti kata di dokumen
**6. "Pengguna (/users)"** (skenario 23). Di menu tidak ada halaman itu; yang ada `/pengaturan-akun`. Apakah keduanya sama?
**7. Role yang tidak disebut.** 20 skenario tidak menyebut siapa yang login (mis. cek daftar order, lelang, tracking). Saya pakai **admin platform** sebagai akun uji. Setuju?
**8. "Masuk ke dashboard tanpa error"** (skenario 1). Dianggap lulus jika:
 A. halaman tampil tanpa pesan error di layar dan tidak ada permintaan API yang gagal (saran saya)
 B. cukup tampil tanpa pesan error di layar
**9. "Ditolak"** (skenario 23 dan 24). Dianggap lulus jika:
 A. data tidak tampil, halaman dialihkan atau menampilkan "tidak diizinkan", **dan** API mengembalikan 401/403 (saran saya)
 B. cukup yang terlihat di layar
**10. Invoice dengan PPh** (skenario 22). Jika total berbeda dari dokumen legacy, statusnya:
 A. Lulus, hanya dicatat sebagai catatan (sesuai kalimat "catat bila berbeda")
 B. Perlu klarifikasi BA/PO, tidak dianggap lulus atau gagal dulu (saran saya)
**11. "5.332 notifikasi aktif"** (skenario 27). Angka itu untuk:
 A. seluruh sistem  B. satu akun tertentu (mohon sebut akun/organisasinya)

## Bagian 4 — Data dan akses
**12 ★ Akun database baca-saja.** Bisakah tim teknis membuat akun PostgreSQL yang hanya boleh SELECT untuk `phbid_v2_rehearsal_dryrun`, beserta alamat host dan port yang benar? Tanpa ini, semua angka rekonsiliasi hanya angka dari dokumen.
**13 ★ Pembanding data legacy.** Untuk memeriksa data hasil migrasi saya perlu melihat data aslinya.
 A. Boleh pakai UI legacy Laut dan Darat dengan akun yang sama, hanya melihat (saran saya)
 B. Disediakan ekspor data atau akses DB legacy
 C. Belum ada, rekonsiliasi per record ditunda
**14. Data contoh.** Bisa disebutkan nomor order contoh: order lama, order multi-drop, order custom, order laut dengan kapal connecting, order berkode akses lama, dan daftar 78 invoice PPh? *(26 Nov: daftar 78 invoice dipindah ke tiket developer QC-053)*
 A. Saya kirim nomornya
 B. Saya cari kandidatnya sendiri lewat UI V2 (hanya membaca), lalu Anda konfirmasi
**15. Angka legacy di dokumen** (mis. Order `2.601 + 1.477 = 4.078`). Angka mana Darat dan mana Laut? Ini juga berlaku untuk Invoice, Biaya tambahan, Lelang, dan Penawaran.
**16. Selisih migrasi.** Siapa (BA/PO) yang berwenang menyetujui pengecualian: 1 Order tanpa organisasi shipper, 49 Lelang tidak dimigrasi, dan 565 Penawaran tidak dimigrasi? Selisih akan tetap berstatus "belum dijelaskan" sampai disetujui dan dirinci per baris.
**17. Langkah yang mungkin mengubah data.** Pindah organisasi (skenario 2), klik PDF invoice (16), buka notifikasi (27), pengingat invoice (28).
 A. Saya tanyakan ke developer dulu; sementara berstatus BLOCKED (saran saya)
 B. Lewati dulu di tahap ini
 C. Boleh dicoba, risiko ditanggung Anda (butuh persetujuan tertulis per skenario)


---
## Jawaban user (2026-11-17) dan tindak lanjut

| # | Jawaban | Tindak lanjut |
|---|---|---|
| 1 | A: GET log mode dilanjutkan sementara | Tetap menunggu konfirmasi developer atas 70 endpoint GET (§7 discovery-report) |
| 2 | Tidak paham | Dijelaskan ulang; lihat balasan |
| 3 | A: peta dan /uploads boleh dimuat (GET) | Domain asalnya belum teridentifikasi (tidak muncul di /tracking-location maupun /progres-pengiriman); akan dicatat di discovery berikutnya, baru diisi ke `GUARD_EXTRA_ALLOWED_ORIGINS` |
| 4 | Akun itu memang shipper Darat dan Laut. Tujuan: memastikan data Darat+Laut yang digabung tidak ada yang konflik/hilang, dibandingkan dengan sistem PHBID Darat dan Laut | Tujuan = validasi migrasi (lihat §4 hasil cek). RH-25 tetap butuh shipper organisasi lain |
| 5 | Ya, transporter Laut/Darat = satu akun | Dicatat |
| 6 | Bandingkan dulu | Dilakukan: `/users` = HTTP 404 untuk semua role; padanan = `/pengaturan-akun` |
| 7 | Ya | Role default untuk skenario tanpa role = admin platform |
| 8 | A | RH-01 lulus jika tidak ada pesan error di layar DAN tidak ada request API yang gagal |
| 9 | A | RH-23/24 lulus jika data tidak tampil + dialihkan/"tidak diizinkan" + API 401/403 |
| 10 | A | RH-22: selisih PPh dicatat sebagai catatan, status lulus |
| 11 | A (seluruh sistem), "kamu cek lagi, nanti konfirmasi ke aku" | Akan dicek lagi dan dikonfirmasi ke user sebelum dipakai sebagai assertion |
| 12 | Ya | Menunggu akun DB SELECT-only (host/user/password) diisi user di `.env` |
| 13 | Ya | Perlu login ke UI legacy Laut/Darat (POST login ke domain legacy); URL login legacy diamati dulu dengan data palsu, lalu satu login per akun |
| 14 | Ya (A/B tidak dipilih) | Diasumsikan: saya cari kandidat lewat UI V2 (read-only), user konfirmasi; user boleh mengirim nomor |
| 15 | "Coba kamu cek" | Dicek lewat jumlah data di UI legacy Laut dan Darat |
| 16 | Tidak paham | Dijelaskan ulang; lihat balasan |
| 17 | C | Opsi C mensyaratkan persetujuan tertulis per skenario: sebelum RH-02/16/27/28 dijalankan, user akan diminta konfirmasi per skenario |

## Hasil cek follow-up (2026-11-17, DISC-FU-*)
- `/users`: HTTP 404 "Oops! Halaman Tidak Tersedia" untuk admin, shipper, dan transporter. Halaman ini tidak ada di V2 yang berjalan. Padanan fungsi: `/pengaturan-akun` ("Nama Sub User, Email, Bagian Staff"). Admin dan shipper bisa membukanya; transporter dialihkan ke `/vendor-portal/order` (halaman transporter-nya `/vendor-portal/pengaturan-akun`).
- Organisasi per akun (GET /api/auth/organizations): masing-masing tepat 1. Admin: "Platform" (PLATFORM); shipper: "PT. Jaya Sakti Mandiri Abadi" (SHIPPER); transporter: "IK00101" (VENDOR). Jadi akun shipper Laut+Darat sudah menjadi satu organisasi di V2.
- Domain pihak ketiga: tidak ada yang tercatat pada run ini.


---
## Jawaban user (2026-11-17) — putaran 2
| # | Jawaban | Tindak lanjut |
|---|---|---|
| 16 | Selisih data cukup dicatat data mana yang selisih; user cek manual | Rekonsiliasi menghasilkan DAFTAR selisih per data (bukan keputusan lulus/gagal); status tetap "belum dijelaskan" sampai user memutuskan |
| 12 | User tidak bisa memberikan akses DB | Layer DB = BLOCKED permanen untuk saat ini. Validasi migrasi memakai UI legacy (Laut, Darat), UI V2, dan GET API V2 yang teramati |
| 13 | Akun admin/shipper/transporter valid di legacy Laut dan Darat | Dikonfirmasi: 6/6 login berhasil (lihat bagian di bawah) |

## Akses legacy (2026-11-17) — Runtime observation
- Login Laut: `POST /user/do_login/` (landing: admin `/lelang/listlelang`, shipper `/lelang/carirute`, transporter `/lelang/listlelang`).
- Login Darat: `POST /user/dologin/` (landing: admin `/adminprahu/daftarlelang`, shipper `/home/carirute`, transporter `/home/daftarlelang`).
- Diizinkan lewat `AUTH_POST_EXCEPTIONS` hanya kedua URL itu. Satu login per akun per sistem (6 percobaan, semua HTTP 200 dan lolos).
- Sesi: `.auth/legacy-<laut|darat>-<role>.json` (git-ignored, mode 600).
- Cloudflare menjalankan `POST /cdn-cgi/challenge-platform/...` otomatis; tetap diblokir guard dan tidak mengganggu login.
- CDN pihak ketiga: hanya library statis diizinkan GET (jquery, cdnjs, jsdelivr, bootstrapcdn, rawgit, Google Fonts). Tetap diblokir: Facebook SDK, Google Tag Manager, apis.google.com, Cloudflare Insights, amazonaws.
- Menu legacy (ringkas): admin Laut 61 tautan, admin Darat 62; shipper 26-29; transporter 18-22. Halaman data yang relevan: `DAFTAR ORDER` (`/order/orderlist` Laut, `/orderlist` Darat), `PENGAJUAN LELANG`, `PENGAJUAN NEGO`, `PENUGASAN TRACKING` (`/home/penugasantracking`), `Daftar History Lelang`.
- Tautan berbahaya yang TIDAK boleh dibuka: `KELUAR` (`/user/do_logout`, `/user/dologout`), `Buat Lelang Baru`, `Hubungi Customer Service`. `/home/notification` belum diketahui efek sampingnya (tidak dibuka).
- Guard: kata berisiko berbahasa Indonesia ditambahkan (hapus, batal, setuju, setujui, tolak, kirim, aktifkan, nonaktifkan, simpan, keluar); aset statis dikecualikan dari aturan itu.

---
## Pertanyaan BA/PO — status order lama (2026-11-25)

Dasar: seluruh order lama dicocokkan per ID legacy (Laut 1.477, Darat 2.605) antara ekstrak daftar order legacy (25 Nov) dan V2 staging (25 Nov).
Setiap status legacy jatuh ke satu status V2; pengecualian dan perbedaan aturan di bawah ini perlu keputusan BA/PO.

**18. Status "Proses Penugasan" dipetakan beda antara Laut dan Darat.**
| | Laut (112 order) | Darat (133 order) |
|---|---|---|
| Status V2 | Proses Pengiriman | Ditugaskan |
| Sudah ada penugasan/tracking di V2 | Ya, 112/112 (semua unit "Belum Berangkat") | Tidak, 131/133 |

Pola ini mengikuti data: order Laut pada tahap ini sudah punya kontainer yang ditugaskan, order Darat belum. Pertanyaannya:
 A. Sudah benar. Order yang sudah punya penugasan dianggap "Proses Pengiriman" walaupun semua unit masih "Belum Berangkat"
 B. Seharusnya "Ditugaskan" selama belum ada unit yang berangkat (perlu perbaikan migrasi untuk 112 order Laut)

Catatan terkait: 14 order Darat yang statusnya **Konfirmasi Armada** (V2 Menunggu Penugasan) sudah punya tracking **Selesai**. Apakah wajar?

**19. Tahap pengiriman Laut di legacy tidak punya status sendiri di V2.**
Status order Laut legacy dari Stuffing sampai SJ Diterima Agen (320 order) semuanya menjadi status order **Proses Pengiriman**.
Tahapnya tetap terlihat di status tracking per kontainer (Penugasan Tracking), kecuali dua tahap ini:
| Status legacy | Jumlah | Tracking V2 |
|---|---|---|
| Dokumen Dikirim | 77 | Dooring (75), Menuju Tujuan (1), Kapal Sandar (1) |
| SJ Diterima Agen | 24 | Dooring (16), Kapal Sandar (7), Menuju Tujuan (1) |

 A. Tidak masalah, cukup dicatat
 B. Perlu ditampilkan (status atau catatan tambahan di V2)

**20. ORDL00001172 (QC-049): status mana yang benar?** Daftar order legacy: **Order Selesai**; halaman detail legacy: **Dooring : Pengiriman sedang diproses.**
V2 mengikuti halaman detail (Proses Pengiriman).
 A. Order Selesai (V2 perlu diperbaiki)
 B. Dooring / masih dalam pengiriman (V2 sudah benar; daftar order legacy yang salah)

**21. Persetujuan QC-005.** 1 order Darat tidak dimigrasi: ID 987, nomor 20230626-00206, status Proses Order (26/06/2023), lelang SNO/2023/1,
transporter PT Pras Jaya Logistik. Di legacy order ini **tidak punya pemilik/shipper** (bidowner, nama, email kosong), sesuai alasan di panduan
("1 order dilewati: tidak punya organisasi shipper"). Disetujui sebagai pengecualian migrasi?
 A. Ya  B. Tidak, order ini harus dimigrasi

## Pertanyaan developer — penugasan order baru (2026-11-26)

**22. Penugasan order baru (QC-052).** Untuk order baru yang sudah punya vendor (status **Menunggu Penugasan**), penugasan sopir/armada dilakukan oleh siapa dan dari halaman mana?
Saat ini order tersebut tidak muncul di **Tambah Penugasan**, sehingga order baru tidak bisa ditugaskan.
