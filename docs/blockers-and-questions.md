# Blockers, Open Questions and Next Steps — PHBID V2

Date: 2026-11-16. Status per scenario: `reports/phbid/latest/` and `docs/rehearsal-scenarios.md`.

## 0. User clarification log

| Date | Clarification | Conflict / status |
|---|---|---|
| 2026-11-16 | User: "akun phbid v2 sama seperti phbid laut dan phbid darat" | **Conflicts with guide §1**: "Akun yang dimigrasi adalah akun lama. Kata sandi lama tidak dipakai di sistem baru, jadi login memakai akun yang disiapkan tim teknis." Unresolved: same username only, or same password too? Not yet used for any login attempt. |
| 2026-11-17 | User: Laut/Darat accounts (username AND password) can log in to V2; roles are the same. User approved login requests ("lanjutkan"). | **Supersedes guide §1** on passwords. Approval covers login + refresh POST, one attempt per role, no retries. Credentials not yet provided in `.env` (file does not exist). |
| 2026-11-17 | Runtime: host 192.168.0.233 answers ping, but TCP 3000/3001 fail ("No route to host"; curl exit 7; Playwright ERR_ADDRESS_UNREACHABLE). 5432 appeared open in one probe. | **ENVIRONMENT blocker.** DISC-02 (login URL observation) not completed; no login request was sent, no credential reached the server. Credentials stored in git-ignored `.env` (mapping: shipper_a=Laut shipper, shipper_b=Darat shipper, transporter=Laut account; Darat transporter stored as PHBID_TRANSPORTER_DARAT_*, unused). |

## A. Blockers (environment / access / approval)

| # | Blocker | Affects | Owner (proposed) |
|---|---|---|---|
| B1 | (PARTLY RESOLVED 2026-11-17: admin, shipper Laut, transporter log in OK; shipper B/Darat username unconfirmed) V2 test accounts not provided ("akun yang disiapkan tim teknis"; the guide's "catatan login" is not in the PDF). Needed: admin platform, shipper A, shipper B, transporter | RH-01,02,05–09,11–16,21–25,27,28 | Tech team |
| B2 | (APPROVED by user 2026-11-17 for auth/login + auth/refresh; backend side effects still undocumented) Approval of auth side effects. Login submit URL unknown; `POST /api/auth/refresh` observed on page load. Need: what they write (sessions, refresh tokens, last_login, audit) and explicit approval to allow them | all UI scenarios | Tech lead / PO |
| B3 | SELECT-only PostgreSQL account for `phbid_v2_rehearsal_dryrun` (host/port to confirm; 5432 on 192.168.0.233 is open) | MIG-AGG-*, DB layer of RH-* | DBA / tech team |
| B4 | V2 schema not inspected → no verified count queries | MIG-AGG-* | QA after B3 |
| B5 | Legacy data access (Laut/Darat): no authorised read access to legacy DB/exports; record-level reconciliation impossible | MIG-REC-*, RH-07/08/09/11/14/22 oracles | Tech team |
| B6 | Side effects of conditional steps unknown: org switch (RH-02), invoice PDF (RH-16), opening notifications (RH-27), invoice reminder (RH-28) | RH-02,16,27,28 | Developers |
| B7 | Verified API endpoint allowlist is empty | API layer | Developers + QA |
| B8 | Test data identities: legacy order sample, multi-drop order, custom order, sea order with connecting vessel, order with old access code, the 78 PPh invoices, shipper B identifiable data | RH-07,08,11,13,14,22,25 | Tech team / BA |

## B. Open questions (BA/PO and tech)

1. Which legacy breakdown figure is Darat vs Laut (e.g. Order 2.601 + 1.477)? The guide does not label them.
2. Are the documented exclusions approved? Order: 1 (no shipper org); Lelang: 49 (reason not itemised); Penawaran: 565 (custom order & non-transporter; not itemised). Until approved and itemised they stay `UNEXPLAINED_DIFFERENCE`.
3. Previous dry-run figures for Penugasan / Tracking stop ("sama dengan dry run sebelumnya") — not in the guide.
4. RH-03: is "admin list not filtered while acting-as" the intended behaviour?
5. RH-22: pass/fail criterion when PPh totals differ from legacy documents; where are the legacy documents?
6. RH-27: scope of "5.332 notifikasi aktif" (system total or per user?) and reference date for "> 3 bulan".
7. RH-29: the guide states saving an empty WhatsApp CS "can fail when null" — is a ticket already open?
8. Roles for scenarios where the guide does not name one (RH-02,04,07–14,16–20,22,26,27,29 — currently inferred, marked in the catalog).
9. Sub-checks that might be read-only (e.g. RH-10 "no LTL/LCL/udara option" by opening the order form without submitting; RH-26 if an org with auction disabled already exists): approve as separate scenarios?
10. Is a production-like (non-dev) build planned for the rehearsal? The target runs the Next.js dev server (affects performance/timing and shows dev overlays).
11. May `data-testid` attributes be added to the frontend?

## C. Not testable yet

- (Updated 2026-11-18, latest run) Rehearsal: 11 PASSED, 1 FAILED (RH-16), 3 BLOCKED (RH-23,27,28), 5 NOT_EXECUTED (RH-05,14,21,22,25), 9 NOT_EXECUTED_READ_ONLY (RH-03,04,10,17,18,19,20,26,29).
- Migration: 4 PASSED; Invoice/Biaya tambahan/Penawaran/Penugasan/Tracking stop aggregate and record-level checks BLOCKED (no DB account); Order and Lelang compared via UI/GET extracts (QC-004…QC-010).
- API-layer role/permission checks (RH-23/24 at API level).
- Legacy-side comparisons.

## D. Recommended next steps

1. Obtain B1 (accounts) and B2 (auth side-effect approval); then set `AUTH_POST_APPROVED=true` and the exact `AUTH_POST_EXCEPTIONS` (login + refresh URLs once observed).
2. Implement a role login fixture storing `storageState` in `.auth/<role>.json` (git-ignored), with evidence.
3. Post-login discovery per role (navigation, module names, URLs, API calls) in block mode; record in `discovery-report.md`.
4. Get developer confirmation of side effects for observed GETs; populate `endpoint-allowlist.ts` with evidence.
5. Obtain B3; run `ReadOnlyDb.verifyPrivileges()`; inspect `information_schema`; write verified count queries; run `npm run test:migration`.
6. Implement read-only scenarios first, by value: RH-05/06/21/23/24/25 (data isolation & access control), then RH-07/08/09/11/12/13/15, then RH-14/22.
7. With B5 and verified key mapping, add entity `KeyMapping`s for record-level reconciliation (start with Invoice: 326 = 326, all unpaid).
8. Only after isolation is verified: consider multiple workers; keep trace off unless redaction of traces is solved.

## E. Update 2026-11-17
- Done: login URL discovered, single login per role OK (admin, shipper Laut, transporter), sessions saved.
- Pending user confirmation: Darat shipper username (`<akun shipper (terpotong)>` looks truncated); whether the admin password's trailing period is part of it (worked as written); whether Laut/Darat transporter accounts are separate from the shipper accounts (transporter uses `partner…`, used for both Laut and Darat).
- Next blocker: app-critical GETs (`auth/me`, `me/organization`, `auth/organizations`, notifications unread-count, `system/status`, `setting/site`) are blocked as unverified, so post-login pages render partially. Needs developer confirmation that these GETs are side-effect free so they can be added to `endpoint-allowlist.ts` (or explicit approval of `GUARD_UNVERIFIED_GET=log`).
- `POST /api/system/client-error` fires on client errors; it is a server write and stays blocked.

## F. Update 2026-11-17 (2)
- User clarification: Darat shipper username = `<akun shipper>` (the earlier `<akun shipper (terpotong)>` was a truncation). Interpreted as the SAME account as the Laut shipper (SHIPPER_A); password already verified by AUTH-LOGIN-shipper_a, so no extra login was performed.
- Consequence (Open Question): shipper A and B are one account, so RH-25 ("shipper A must not see shipper B data") has no second shipper identity yet. The app calls `/api/auth/organizations` and has an org selector (RH-02), so this account may belong to several organizations, which is not verified. A separate shipper account from a different organization is needed for RH-05/RH-25 unless that is confirmed.
- Transporter Laut and Darat are also the same account (`<akun transporter>`).

## G. Update 2026-11-17 (3)
- User said "coba saja, nanti konfirmasi aku" → GET log mode used provisionally. **Pending user confirmation** that this is approved (and ideally developer confirmation of the 70 GET endpoints in docs/discovery-report.md §7).
- Refresh token appears single-use: sessions must be persisted after each use or re-created by login (each login = extra session row on the server; approved scope: login+refresh only).
- Open: guide §3.5 mentions `/users`; menus show `/pengaturan-akun` instead. Which URL is "Pengguna"?
- Open: shipper and transporter are single accounts; no second shipper organization for RH-25 yet (see section F).
- Third-party origins used by pages (map tiles, `/uploads/`): decide whether to allow for GET.

## H. Update 2026-11-17 (4)
- B3/B4 (akun DB): user tidak dapat menyediakan. Layer DB tidak tersedia; tidak ada query count terverifikasi. Pengganti: UI legacy + UI V2 + GET API V2.
- B5 (data legacy): TERATASI sebagian: UI legacy Laut dan Darat dapat diakses read-only dengan 3 akun (6 login berhasil).
- Selisih migrasi: dicatat per data untuk dicek manual oleh user (tidak diklasifikasi bug).
- Catatan metode: angka legacy di UI mungkin per-akun/per-organisasi, bukan sistem-wide; gunakan akun admin untuk perbandingan sistem-wide (Order 4.078 vs 4.077, dst.) dan verifikasi bahwa tampilan admin memang mencakup semua data.

## I. Update 2026-11-17 (5)
- Klarifikasi user: export legacy untuk V2 diambil 2 Nov 2026; perbedaan jumlah data setelahnya diharapkan.
- Penawaran/Invoice/Biaya tambahan: user menyetujui "coba dulu". Hasil: penawaran dibandingkan per lelang (vendor ikut); invoice hanya terukur untuk satu akun transporter (95, semua BELUM_LUNAS); biaya tambahan belum ada sumber.
- Terbuka (BA/PO): makna `jumlah_transit` legacy vs jumlah kapal di Jadwal Kapal V2 (RH-13); apakah nama pengirim order Darat lama memang kosong (RH-07); alamat halaman "Pengguna" (RH-23); definisi "tidak melihat data shipper lain" (RH-06).
- Perubahan alat: kata `Detail` pada menu Aksi dipakai untuk membuka detail (tidak ada aksi lain yang diklik); tombol Buat/Edit/Batalkan/Konfirmasi/Proses Invoice/Bagikan Tracking tidak pernah diklik.

## J. Update 2026-11-18
- Format temuan disesuaikan dengan panduan §5 (ID tetap lewat `docs/findings-registry.json`, nomor uji, akun dan organisasi, langkah, tingkat usulan, bukti).
- Tiket developer QC-001 (tautan notifikasi legacy) dan QC-002 (pesan PDF invoice migrasi) ditulis di `docs/tiket-developer.md` dan **sudah disampaikan ke tim developer** oleh user. Menunggu konfirmasi dan nomor tiket.
- Pembagian temuan disarankan: tiket developer QC-001, QC-002 (+ QC-003 bila belum ada tiket); cek data migrasi QC-004..011; klarifikasi BA/PO QC-012..018 (QC-015, QC-017 bisa menjadi tiket tergantung jawaban).
- Tingkat semua temuan masih `USULAN`, belum disetujui user.
- Lingkungan: browser Playwright tidak terpasang di mesin ini (`~/.cache/ms-playwright` tidak ada); rehearsal tidak bisa dijalankan sampai `npx playwright install chromium`.

## K. Update 2026-11-19
- Keputusan user: RH-02 "dapat berpindah" boleh diuji, termasuk bila butuh request tulis (izin terbatas pada langkah ini; skenario mutasi lain tetap NOT_EXECUTED_READ_ONLY sampai dikonfirmasi terpisah). Status baru `PARTIAL` disetujui. Penanda order custom SNO/SMD/SMP disetujui sementara (konfirmasi BA).
- Diimplementasikan (belum dijalankan ke server): RH-02 perpindahan, RH-07 (10 sampel + banding legacy), RH-11 (penanda SNO/SMD/SMP, cek daftar + detail, kontrol), RH-12 (titik via tampilan "Per Lokasi"), RH-13 (kapal kurang → PARTIAL), RH-15 (95 dari 326 → PARTIAL), RH-24 (target dari menu admin; 3 halaman Pengaturan; pasangan API diperbaiki).
- **ENVIRONMENT blocker (2026-11-19):** 192.168.0.233 membalas ping, tetapi port 3000/3001 "No route to host" (sama seperti 2026-11-17). Rehearsal tidak bisa dijalankan.
- Server hidup lagi 2026-11-19 10:54 WIB. Run lengkap rehearsal + migration 11:27 WIB: rehearsal 8 PASSED, 3 PARTIAL, 1 FAILED (RH-07), 3 BLOCKED, 5 NOT_EXECUTED, 9 NOT_EXECUTED_READ_ONLY.
- Aplikasi berubah sejak 2026-11-18 (kemungkinan deploy ulang): QC-001 dan QC-002 tidak terulang; notifikasi admin 0 → 473; PDF invoice migrasi kini terbuat (QC-021).
- Temuan baru: QC-020 (penanda order custom), QC-021 (PDF kini terbuat, beda dari panduan), QC-022 (Data Barang kosong pada ORDL00001119, ORDL00001489). QC-019 terdaftar tetapi tidak muncul (tidak ada beda penerima/armada).

### 2026-11-19 13:57 WIB — verifikasi ulang QC-001/QC-002

Developer menyatakan sudah diperbaiki. Run ulang RH-16/27/28 (`reports/phbid/run-2026-11-19T06-57-41-688Z/`):
QC-001 terverifikasi diperbaiki (semua tautan notifikasi transporter ke `/vendor-portal/...`, 0 tidak tersedia);
QC-002 terverifikasi diperbaiki (PDF terbuka dan terunduh tanpa error). Tiket dapat ditutup. RH-16 tetap
PARTIAL karena QC-021 (panduan mengharapkan pesan "File PDF belum tersedia"); RH-27/28 tetap BLOCKED
(QC-017; tidak ada notifikasi pengingat invoice di akun uji).

## L. 2026-11-19 sore — QC-022 dipertajam, poin 3 (RH-05/14/21 + hitungan lewat GET)

Run lengkap: `reports/phbid/run-2026-11-19T08-02-42-998Z/` (= `latest`).

- **QC-022** dipertajam (discovery `data/extracts/discovery-qc022*.json`): barang kosong pada SEMUA order Laut yang di legacy
  berstatus PACKING_LIST (V2 Isi Data Muatan; 20/20 sampel, 145 order), bukan "multi-kontainer". ORDL00001489 ternyata
  kesalahan tes (tabel barang dengan kolom "Kode SKU / Nama Barang" tidak terbaca) — pembaca RH-07 diperbaiki. Tiket ditulis
  di `docs/tiket-developer.md`.
- **Ditemukan** halaman `/monitoring-invoice` untuk admin dan shipper (tidak ada di menu) → QC-023. API admin: 326 invoice,
  semua BELUM_LUNAS, FTL 150 / FCL 176 = dokumen §2. RH-15 kini PASSED; MIG-AGG-INVOICE terukur (PASSED).
- **RH-05** PARTIAL: shipper "PT. Jaya Sakti Mandiri Abadi" melihat 877 order dari 2 pemilik legacy (PT. Cipta Karya Abadi
  Sejahtera Sentora Mujur Selalu 619 = shipper Laut; PT. Jaya Sakti Mandiri Abadi 258 = shipper Darat). Tiap pemilik terlihat
  lengkap; penugasan (853) dan invoice (83) hanya merujuk order sendiri. Perlu konfirmasi BA bahwa kedua pemilik = satu organisasi (QC-024).
  - **Terjawab 2026-11-25 (user):** akun Laut dan Darat dengan **email yang sama** digabung menjadi satu akun/organisasi di V2.
    Dicek di ekstrak legacy: Darat `bidowner_email` = pengirim.ph2021@gmail.com (260 order); Laut BidOwnerID 65 → 609 order
    `Order_By_Email` = pengirim.ph2021@gmail.com + 10 order dibuat user lain di perusahaan yang sama (Jumadi, ikbidowner@yopmail.com).
    Email login shipper V2 = pengirim.ph2021@gmail.com → penggabungan benar, RH-05 → PASSED, QC-024 ditutup.
- **RH-14** PARTIAL: tidak ada kode akses di detail order (UI+API) maupun detail penugasan pada 3 order kandidat. Kandidat diambil
  dari `modalshare_id` legacy Darat (1.044 order, sedangkan dokumen §4 menyebut 265) → definisi hampir pasti perlu dikoreksi BA (QC-025).
  - **Terjawab 2026-11-26 (dicek):** kolom "Kode Akses" hanya ada di Master Sopir legacy Darat → kode akses lama = kode per sopir.
    V2: Master Sopir transporter, 60/60 sopir migrasi kosong (sesuai §4). RH-14 → PASSED, QC-025 ditutup.
    Sisa ke Dev (go-live, QC-051): kapan kode akses sopir dibuat, dan apakah sopir migrasi dibuatkan otomatis.
- **RH-21** PASSED: shipper melihat 83 invoice; dari 326 invoice (admin) tepat 83 milik order shipper dan semuanya tampil.
  Nama customer pada invoice bervariasi (termasuk data uji "asdad", "assf").
- **Penugasan** terukur lewat GET: 1.774 penugasan unik (Darat 1.040 / Laut 734) vs dokumen 1.776 (1.042 / 734) → QC-026.
- Masih BLOCKED (tidak ada sumber GET): hitungan Biaya tambahan, Penawaran (admin), Tracking stop; perbandingan per record Invoice/Biaya/Penawaran.
- `npm run extract:v2` kini login baru (sesi tersimpan kedaluwarsa) dan juga mengekstrak invoice + penugasan.

## M. 2026-11-23 — pindah ke staging + dua pembanding (panduan dan versi data)

- Target V2: `https://phbid-staging.prahu-hub.com`, API `https://apiphbid-staging.prahu-hub.com/api` (dari bundle JS frontend).
  `.env` lama: `.env.backup-lan-2026-11-23`; ekstrak server lokal: `data/extracts/lan-2026-11-19/`. Login 3 akun berhasil.
- Staging = migrasi dari snapshot legacy lebih baru: Order 4.081 (dok 4.077), Lelang 2.914 (2.909), Invoice 327 (326), Penugasan 1.775 (1.776).
- Keputusan user: pakai DUA pembanding — angka panduan §2 dan perbandingan per data "versi panduan" (ekstrak lokal 19 Nov, jumlahnya = dokumen)
  vs staging, dengan daftar ID yang beda/ada/tidak ada dan kolom yang berubah/kosong. Skrip `npm run compare:snapshots` →
  `data/extracts/perbedaan-versi-data.xlsx` + `snapshot-diff.json`; tes MIG-VER-*; MIG-AGG-* dan RH-15 menampilkan penjelasan selisih.
  Order: selisih +4 seluruhnya order baru 3–6 Nov → PARTIAL (beda versi). Lelang, Invoice, Penugasan: tidak seluruhnya terjelaskan → temuan QC-028..032.
- Run `reports/phbid/run-2026-11-23T01-37-56-691Z/` (= latest): rehearsal 9 PASSED, 4 PARTIAL (05, 13, 14, 15), 2 FAILED (07, 16);
  migration: MIG-VER-* 4 PASSED, MIG-AGG-ORDER PARTIAL, MIG-AGG-INVOICE/LELANG/PENUGASAN FAILED.
- **QC-002 terulang di staging** (PDF invoice 404). QC-022 juga pada order Darat ORDD00000652.
- RH-13 di staging butuh retry menu Aksi > Detail lebih panjang (diperbaiki: 4 percobaan).
- Terbuka: RH-21 di staging — shipper melihat 83 invoice, tetapi dari daftar admin (327) hanya 82 yang milik order shipper (1 invoice
  terlihat shipper tetapi tidak cocok dengan daftar admin); belum diselidiki.
- 2026-11-23 (user): **data staging = snapshot legacy Laut dan Darat tanggal 20/11/2026**. Jadi selisih staging vs panduan (export 2 Nov)
  adalah beda versi data; ekstrak legacy kita (17 Nov) lebih lama dari snapshot staging → perlu ekstrak ulang legacy untuk perbandingan per data.
- 2026-11-23 (user): QC-002 di staging sudah disampaikan ke developer. ORDL00001119 = legacy Laut 20250912-06513, status legacy "Order Baru".

## N. 2026-11-23 — perbandingan detail order legacy vs V2 (5 per status, 125 order)

Spec `tests/migration/detail-compare.spec.ts` (DETAIL_COMPARE=1, DETAIL_SAMPLE=5), modul `src/reconciliation/detail-compare.ts`
(+ unit test). Hasil: `data/extracts/perbandingan-detail-order.xlsx`, run `reports/phbid/run-2026-11-23T03-36-06-861Z/`. Legacy dibaca langsung.

| Kolom | Laut (80) | Darat (45) | Catatan |
|---|---|---|---|
| Nomor/tanggal order, permintaan muat, penerima, PIC penerima, alamat, titik muat/bongkar, jumlah unit, jenis kontainer/armada, kapal, voyage, closing, pelabuhan, jenis jadwal | sama | sama | – |
| Deskripsi Umum Barang tidak tampil di V2 | 64 | 41 | semua status → QC-022 |
| Barang kosong total di V2 | 5 (Order Baru) | 5 (Proses Order) | legacy juga belum punya rincian muatan |
| Kemasan muatan tidak tampil di V2 | 66 | 35 | |
| PIC Pengirim kosong di V2 (nama PIC legacy ada di kolom "Pengirim") | 80 | – | Laut |
| Nama Pengirim kosong di V2 | – | 45 | Darat (QC-015) |
| "Harga" V2 = harga satuan × jumlah (bukan harga satuan) | 39 | 23 | label/arti kolom |
| Total harga beda | 4 (mis. ORDL00001048 legacy 30 jt vs V2 20 jt) | 0 | perlu dicek |
| No. lelang lama kosong di V2 | 0 | 8 (semua SNO/SMD/SMP) | order custom, sesuai QC-020 |
| Vendor beda nama | 47 → **0 BEDA** setelah pemetaan (47 SAMA_PEMETAAN) | 0 | lihat "Pemetaan vendor" di bawah |

**Keputusan user 2026-11-23:**
- Deskripsi Umum Barang **dianggap ikut dimigrasi semua**. QC-022 dinilai sebagai masalah **tampilan** (data ada, tidak ditampilkan di detail order V2), bukan data hilang.
- Vendor yang berganti nama: ditangani dengan **tabel pemetaan** `data/extracts/pemetaan-vendor.xlsx` (+ `vendor-mapping.json`, `npm run vendor:mapping`).
  Perbandingan detail memakai tabel ini. Vendor yang sesuai tabel = `SAMA_PEMETAAN`; yang tidak sesuai tetap `BEDA`.
  Tabel ini **hasil pengamatan, belum aturan resmi**. BA perlu mengisi kolom "Konfirmasi BA" per baris.

**Pemetaan vendor (seluruh order, ekstrak legacy vs staging):**
- Laut: 15 dari 50 nama legacy tampil dengan nama lain di V2, total 996 order. 1 di antaranya hanya beda huruf besar/kecil (PT. QC Bidder → PT. QC BIDDER, 57 order).
- Darat: 1 hanya beda huruf (REGIS BIDDER → regis bidder, 13 order).
- Semua **konsisten**: setiap nama lama selalu jadi satu nama V2 yang sama. Tidak ada order yang menyimpang.
- 14 dari 15 nama V2 adalah **nama vendor yang sudah ada di legacy Darat**. Artinya organisasi Laut digabung ke organisasi Darat, dan nama yang dipakai nama Darat.
- Perlu perhatian BA:
  - `PT. Sentosa Jaya → PT. Sentosa Abadi` (2 order). Nama V2 ini tidak ada di legacy Darat, jadi asal penggabungannya tidak jelas.
  - Pasangan yang namanya sangat berbeda, misalnya `PT. Samudera Indonesia Permata → PT. Vasa Indo Logistic` dan `PT. Lion Running → PT Pras Jaya Logistik`.
  - Pasangan data uji, misalnya `CBA → DD` dan `PT APA YA → PT JANGAN YA DEK YA`.
- Dampak bila memang disengaja: dokumen lama (invoice, PDF, riwayat order) akan tampil dengan nama organisasi baru. BA perlu menyatakan ini boleh.


## O. 2026-11-25 — perbandingan status order legacy vs V2 (seluruh order)

Ekstrak daftar order legacy (25 Nov) vs V2 staging (25 Nov), dicocokkan per ID legacy. Laut 1.477/1.477 ada di V2; Darat 2.604/2.605.

| Legacy Laut (kode) | V2 | Jumlah |
|---|---|---|
| Proses Validasi (PENDING) | Menunggu Konfirmasi | 209 |
| Proses Perjanjian (SHIPPER_VALIDATED) | Review Order | 24 |
| Order Baru (PACKING_LIST) | Isi Data Muatan | 145 |
| Konfirmasi Unit (KONFIRMASI_UNIT) | Menunggu Penugasan | 121 |
| Proses Penugasan (DONE) | Proses Pengiriman | 112 |
| Dokumen Dikirim, Kapal Sandar, Ambil Kontainer, Dooring, Rencana Dooring, Stuffing, SJ Diterima Agen, Kapal Berlayar (DONE) | Proses Pengiriman | 320 |
| Order Selesai (DONE) | Selesai (badge "Terkirim") | 227 |
| Order Selesai (DONE) | **Proses Pengiriman** — ORDL00001172 → QC-049 | 1 |
| Dibatalkan (CANCEL / CANCEL_SHIPPED) | Dibatalkan | 255 |
| Order Ditolak (REJECTED) | Ditolak | 63 |

| Legacy Darat | V2 | Jumlah |
|---|---|---|
| Proses Validasi | Menunggu Konfirmasi | 478 |
| Proses Perjanjian | Review Order | 73 |
| Proses Order | Isi Data Muatan | 241 (+1 tidak dimigrasi: ID 987 → QC-005) |
| Konfirmasi Armada | Menunggu Penugasan | 314 |
| Proses Penugasan | Ditugaskan | 133 |
| Proses Pengiriman | Proses Pengiriman | 432 |
| Order Selesai | Selesai | 554 |
| Dibatalkan | Dibatalkan | 253 |
| Order Ditolak | Ditolak | 126 |

Hasil cek lanjutan:
- **QC-049 (ORDL00001172):** legacy tidak konsisten — daftar order "Order Selesai", halaman detail "Dooring : Pengiriman sedang diproses."
  (entri tracking terakhir yang diinput "Dooring 1", tidak berurutan). V2 mengikuti halaman detail. Tiket: `docs/tiket-developer.md`.
- **QC-005 (Darat ID 987):** terbukti tidak punya pemilik/shipper di legacy; tidak ada di V2. Menunggu persetujuan (pertanyaan 21).
- **Proses Penugasan Laut vs Darat:** beda mengikuti ada/tidaknya penugasan di V2 (Laut 112/112 ada, Darat 131/133 belum). Pertanyaan 18.
- **Tahap pengiriman Laut:** tidak hilang, ada di status tracking per kontainer; Dokumen Dikirim dan SJ Diterima Agen tanpa padanan. Pertanyaan 19.
- Status **Isi Data Muatan** = 386 order (145 Laut + 241 Darat) — kelompok yang Data Barang-nya kosong (QC-022).

## Update 2026-11-25 — arti `jumlah_transit` (RH-13 / QC-011)
- **Terjawab (user):** "Kapal Connecting 1x" di legacy Laut = **satu kali transit**. Jumlah kapal **tidak** bisa diturunkan dari `jumlah_transit`: jumlah kapal mengikuti inputan di jadwal (ada connecting yang tetap 1 kapal, ada yang pindah kapal).
- Akibatnya aturan alat uji "kapal = `jumlah_transit` + 1" **salah**; QC-011 belum terbukti. 3 order yang ditandai (ORDL00001489 1 kapal/1 transit, ORDL00001412 2/2, ORDL00001392 2/3) bisa saja sudah sesuai.
- Sisa: bandingkan Jadwal Kapal V2 dengan kapal per leg di **jadwal legacy** (`JadwalID`, mis. 1489 → 1717). Data jadwal legacy per leg belum pernah diambil.
- **Selesai (25 Nov 07:46):** detail order legacy untuk 1489/1412/1392 dibaca (`data/extracts/discovery-rh13-jadwal.json`): legacy menampilkan 1 kapal per order (KM NUSA INDAH NI 298392; KM Kartika Dharma 11/11/11; KM DAHLIA DH2183), dan V2 menampilkan kapal, voyage, ETD, ETA yang sama. Angka "2 kapal" = salah hitung alat uji (label "Nama Kapal" di timeline). RH-13 diubah membandingkan isi kartu Jadwal Kapal dengan legacy → **PASSED** 8/8. QC-011 dibatalkan.
- 2026-11-25 (user): disetujui dua POST baca daftar invoice per order legacy — `POST phbidlautdemo/order/tampilkaninvoice`,
  `POST phbiddaratdemo/home/tampilkanInvoiceDetail` (ditambahkan ke READ_POST_EXCEPTIONS), untuk tindak lanjut QC-032
  (Laut 604, 608; Darat 2657). Tes `DISC-INVOICE-LEGACY` → `data/extracts/discovery-invoice-legacy.json`. Hasil legacy hari ini:
  Laut 604 hanya "IK INVOICE 03" (25/04/2024); Laut 608 hanya "001/V/24" (07/05/2024); Darat 2657 hanya "M2321" (03/11/2026).
  "234" sudah tidak ada di legacy (diganti M2321 setelah export 2 Nov). "PUAN JUMAWAH (EDIT1)" tidak ada di 604 maupun 608 di legacy.
  Keputusan user 2026-11-25: "PUAN JUMAWAH (EDIT1)" dianggap dihapus di legacy setelah snapshot 20/11 → QC-032 terjawab (beda versi data), uji 15 / RH-15 → PASSED.
