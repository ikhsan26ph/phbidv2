# Discovery Report — PHBID V2

Date: 2026-11-16 · Mode: non-mutating. No credentials were entered or submitted. Guard in `block` mode.

## 1. Login page (DISC-01) — Runtime observation

Source: `tests/discovery/login-page.discovery.spec.ts`, evidence `reports/phbid/latest/evidence/DISC-01-*.png`.

| Element | Observed | Locator used in `src/pages/LoginPage.ts` |
|---|---|---|
| Heading | "Selamat Datang" (sub: "Silakan masukkan informasi akun anda") | `getByRole('heading', { name: 'Selamat Datang' })` |
| Email | `<input type="text">`, placeholder "Masukkan Email", visual label "Email *", no name/id/data-testid | `getByPlaceholder('Masukkan Email')` |
| Password | `<input type="password">`, placeholder "Masukkan Password", no name/id/data-testid | `getByPlaceholder('Masukkan Password')` |
| Show-password toggle | button with no text/aria-label (eye icon) | not used |
| Submit | button "Login" (no `type` attribute) inside a `<form>` with no action/method | `getByRole('button', { name: 'Login', exact: true })` |
| Forgot password | link "Lupa Password?" → `/lupa-password` | not navigated |
| `<html lang>` | `en` | |

No `data-testid` attributes exist → locators depend on visible copy (fragile). Recommendation: request `data-testid`.

## 2. Requests the login page attempted (guard log)

| Method | URL | Guard decision | Meaning |
|---|---|---|---|
| GET | `http://192.168.0.233:3001/api/system/status` | blocked (`unverified-api-get`) | Pre-auth status call. Side effects unknown → not allowlisted |
| GET | `http://192.168.0.233:3001/api/setting/site` | blocked (`unverified-api-get`) | Pre-auth site settings. Side effects unknown → not allowlisted |
| POST | `http://192.168.0.233:3001/api/auth/refresh` | blocked (`non-read-only-method`) | Fired on page load → the session model likely relies on a refresh call; logged-in pages will need this approved too |
| POST | `http://192.168.0.233:3000/__nextjs_original-stack-frames` | blocked | Next.js dev overlay resolving a client-side error stack. Likely triggered by the blocked calls above; **inconclusive**, not an application defect |
| WS | `ws://192.168.0.233:3000/_next/webpack-hmr` | allowed | Next.js dev HMR |

The login submit request was **not observed** (nothing submitted). Its URL is unknown; do not guess it.

## 3. Evidence tooling observation

Playwright coordinate masks were drawn offset by ≈0.9× on this page (x 812→730, y 433→390, width 403→362),
in both full-page and viewport screenshots. No `zoom`/`scale` found in the static HTML/CSS; root cause not verified
(suspected runtime zoom/transform). Mitigation: password values are hidden via CSS on the element
(`src/evidence/evidence.ts`), proven by `tests/unit/evidence-redaction.spec.ts`.

## 4. Not discovered (requires access)

| Area | Status | Reason |
|---|---|---|
| Navigation structure / module names | BLOCKED | needs login |
| Roles available in V2 | BLOCKED | needs login / BA info. Guide mentions: admin platform, shipper, transporter |
| Business API endpoints | BLOCKED | needs authenticated session; allowlist empty |
| Database schema | BLOCKED | no SELECT-only account; port 5432 open only |
| Legacy data structure (Laut/Darat) | BLOCKED | both redirect to `/user` login; no legacy credentials authorised for use; no legacy DB access |

## 5. Candidate allowlist entries (NOT verified — do not enable without review)

| Endpoint | Why candidate | Needed before enabling |
|---|---|---|
| `GET /system/status` | called pre-auth by login page | developer confirmation of no side effects |
| `GET /setting/site` | called pre-auth by login page | developer confirmation of no side effects |

## 6. Authentication & post-login discovery (2026-11-17) — Runtime observation

User clarification (2026-11-17): Laut/Darat accounts (username and password) work in V2; roles are the same. User approved login requests.
Guard: only `POST /api/auth/refresh` and `POST /api/auth/login` allowed (`AUTH_POST_EXCEPTIONS`); everything else as before.

| Item | Observation |
|---|---|
| Login request | `POST http://192.168.0.233:3001/api/auth/login` (found with SYNTHETIC credentials while the POST was blocked) |
| Form behaviour | React-handled; no native navigation, nothing in URL |
| Form timing | `networkidle` fires before React hydration; hydration + API calls (~4 s) reset the form. `LoginPage.goto()` now waits for hydration |
| After a failed/blocked login | App sends `POST /api/system/client-error` (client error logging, a server write) → stays blocked, not approved |
| Single login per role (AUTH-LOGIN-*) | platform_admin: HTTP 200, lands `/`; shipper_a (Laut shipper account): HTTP 200, lands `/`; transporter (`partner…` account): HTTP 200, lands `/vendor-portal/order`. shipper_b (Darat shipper): NOT attempted (username looks truncated, awaiting confirmation) |
| Sessions | saved to `.auth/<role>.json` (git-ignored, mode 600) |

Navigation links visible after login (read only; GETs of the app were blocked, so menus may be incomplete):
- platform_admin and shipper_a showed the SAME menu: Monitoring `/monitoring`, Distribusi & Muatan `/dashboard-distribusi`, Order `/order`, Penugasan Tracking `/penugasan-tracking`, Master Waktu Perjalanan `/master/waktu-perjalanan`, Master Barang `/master/barang`, Master Consignee `/master/consignee`, Master Sopir `/master/sopir`, Pengaturan Akun `/pengaturan-akun`, Akun Saya `/akun-saya`, Preferensi Notifikasi `/setting/preferensi-notifikasi`.
- transporter: Akun Saya `/vendor-portal/akun-saya`, Pusat Notifikasi `/vendor-portal/setting/preferensi-notifikasi`; landing `/vendor-portal/order`.
- **SUPERSEDED (see §7):** the app's own `GET /api/auth/me`, `/api/me/organization`, `/api/auth/organizations` were blocked by the guard, so role-based menu filtering may not have been applied. The identical admin/shipper menu is NOT evidence of an access-control defect (inconclusive). RH-23/24 need those GETs verified first.

Additional GET endpoints observed (all blocked, unverified): `/api/auth/me`, `/api/me/organization`, `/api/auth/organizations`, `/api/notifications/unread-count`, `/api/vendor/notifications/unread-count`. Names suggest read-only, but side effects not confirmed.

## 7. Post-login discovery with GET log mode (2026-11-17) — Runtime observation

Basis: user said "coba saja, nanti konfirmasi aku" → treated as PROVISIONAL approval of `GUARD_UNVERIFIED_GET=log` (user to confirm later). Only GETs passed; non-GET (except auth/login, auth/refresh) and risky-named GETs stayed blocked. Test: `DISC-NAV-<role>`, navigation only, no button clicks.

**Session behaviour:** a saved session worked once; the next run got `POST /auth/refresh` = 401 and every role was sent to `/login`. Suspected refresh-token rotation (not verified). Sessions are now written back after each use (`.auth/<role>.json`).

**Slow dev server:** first visit of a page shows a spinner for several seconds; discovery of ~70 pages took 12.7 min.

**Role menus differ (this corrects the earlier "same menu" note, which was caused by blocked `auth/me`):**
- platform_admin: 34 pages. Includes Cari Penawaran, Monitoring, Tracking & Location, Progres Pengiriman, Dashboard Operasional/Distribusi/Lelang, Lelang Spot Rate (+Live Bidding), Lelang Kontrak (+Live Bidding), Negosiasi, Order, Penugasan Tracking, Master (provinsi, kota, kecamatan, kelurahan, waktu-perjalanan, pelabuhan, pelayaran, barang, consignee, kemasan, unit, sopir), Manajemen Vendor (`/manajemen-vendor`, "Manajemen Transporter"), Pengaturan Akun, Akun Saya, Pengaturan Sistem (`/setting/sistem`), Pengaturan Notifikasi (`/setting/general`), Preferensi Notifikasi.
- shipper_a (Laut/Darat shipper account): 21 pages. Same dashboards, lelang, negosiasi, order, penugasan, but only Master waktu-perjalanan/barang/consignee/sopir, Pengaturan Akun, Akun Saya, Preferensi Notifikasi. NOT shown: other masters, Manajemen Vendor, Pengaturan Sistem/Notifikasi, Tracking & Location, Progres Pengiriman.
- transporter: 15 pages under `/vendor-portal/*`: order, lelang, live-bidding, lelang-kontrak (+live bidding), penawaran, negosiasi, monitoring-invoice ("Manajemen Invoice"), master/armada, master/sopir (table has a "Kode Akses" column), akun-saya, pengaturan-akun, preferensi-notifikasi; plus `/penugasan-tracking`.
- Menu visibility is NOT access control. RH-23/24 still need direct URL checks (e.g. shipper → `/users`, transporter → consignee/pengaturan/vendors) with UI and API assertions. Note: the guide's `/users` path was not seen in any menu; user management appears as `/pengaturan-akun`. Open question.

**Other observations**
- Only ONE non-GET request was made by the pages in any role: `POST /api/auth/refresh` (allowed). No `client-error` POST this time.
- Map tiles (`/<z>/<x>/<y>.png`) and `/uploads/` are requested from a third-party origin and were blocked by the guard (cosmetic for discovery; origin not recorded in this report). `GUARD_EXTRA_ALLOWED_ORIGINS` not set.
- All observed GETs returned 200 for the roles that called them.

### Observed API GETs (all UNVERIFIED for side effects; candidates for the allowlist)

| Call | Roles | Statuses |
|---|---|---|
|`GET /api/account/me`|admin,shipper|200|
|`GET /api/armadas/vendors`|admin|200|
|`GET /api/auth/me`|admin,shipper,transp|200|
|`GET /api/auth/organizations`|admin,shipper,transp|200|
|`GET /api/barangs`|admin,shipper|200|
|`GET /api/city`|admin,shipper,transp|200|
|`GET /api/consignees`|admin,shipper|200|
|`GET /api/dashboard-distribusi`|admin,shipper|200|
|`GET /api/dashboard-lelang`|admin,shipper|200|
|`GET /api/dashboard-operasional`|admin,shipper|200|
|`GET /api/dashboard-operasional/keterlambatan`|admin,shipper|200|
|`GET /api/districts`|admin|200|
|`GET /api/kelurahans`|admin|200|
|`GET /api/kemasans`|admin,shipper|200|
|`GET /api/lelang`|admin,shipper|200|
|`GET /api/lelang-kontrak`|admin,shipper|200|
|`GET /api/lelang-kontrak/live`|admin,shipper|200|
|`GET /api/lelang-kontrak/vendor-options`|admin,shipper|200|
|`GET /api/lelang/live`|admin,shipper|200|
|`GET /api/lelang/negosiasi`|admin,shipper|200|
|`GET /api/lelang/penawaran-options`|admin,shipper|200|
|`GET /api/lelang/vendor-options`|admin,shipper|200|
|`GET /api/me/organization`|admin,shipper,transp|200|
|`GET /api/monitoring-tracking/cases`|admin,shipper|200|
|`GET /api/monitoring-tracking/fleet`|admin,shipper|200|
|`GET /api/monitoring-tracking/nearby-muat`|admin,shipper|200|
|`GET /api/monitoring-tracking/summary`|admin,shipper|200|
|`GET /api/monitoring-tracking/track/orders`|admin|200|
|`GET /api/notifications/unread-count`|admin,shipper|200|
|`GET /api/order`|admin,shipper|200|
|`GET /api/orders`|admin,shipper,transp|200|
|`GET /api/pelabuhans`|admin,shipper|200|
|`GET /api/pelayarans`|admin|200|
|`GET /api/penugasan-tracking`|admin,shipper,transp|200|
|`GET /api/provinces`|admin|200|
|`GET /api/setting/general`|admin|200|
|`GET /api/setting/notification-preference`|admin,shipper|200|
|`GET /api/setting/site`|admin,shipper,transp|200|
|`GET /api/setting/system`|admin,shipper|200|
|`GET /api/sopirs/vendors`|admin,shipper|200|
|`GET /api/sub-users`|admin,shipper|200|
|`GET /api/system/status`|admin,shipper,transp|200|
|`GET /api/transporter/team/feature-tree`|transp|200|
|`GET /api/transporter/team/staff`|transp|200|
|`GET /api/vendor/armadas`|transp|200|
|`GET /api/vendor/armadas/usage`|transp|200|
|`GET /api/vendor/finance/monitoring-invoice`|transp|200|
|`GET /api/vendor/finance/monitoring-invoice/metrics`|transp|200|
|`GET /api/vendor/finance/shipper-options`|transp|200|
|`GET /api/vendor/lelang`|transp|200|
|`GET /api/vendor/lelang/city-options`|transp|200|
|`GET /api/vendor/live-bidding`|transp|200|
|`GET /api/vendor/live-bidding/live`|transp|200|
|`GET /api/vendor/lookup/jenis-armada`|transp|200|
|`GET /api/vendor/lookup/jenis-kontainer`|transp|200|
|`GET /api/vendor/lookup/wilayah/cities`|transp|200|
|`GET /api/vendor/lookup/wilayah/provinces`|transp|200|
|`GET /api/vendor/negosiasi`|transp|200|
|`GET /api/vendor/notifications/unread-count`|transp|200|
|`GET /api/vendor/order`|transp|200|
|`GET /api/vendor/penawaran`|transp|200|
|`GET /api/vendor/penawaran/pelabuhan-options`|transp|200|
|`GET /api/vendor/penawaran/pelayaran-options`|transp|200|
|`GET /api/vendor/profile`|transp|200|
|`GET /api/vendor/setting/notification-preference`|transp|200|
|`GET /api/vendor/sopirs`|transp|200|
|`GET /api/vendors`|admin|200|
|`GET /api/vendors/options`|admin,shipper,transp|200/403|
|`GET /api/vendors/shipper-options`|admin|200|
|`GET /api/waktu-perjalanan`|admin,shipper|200|
|`POST /api/auth/refresh`|admin,shipper,transp|200|

Names suggest read-only reads, but none has been confirmed by a developer. Pay attention to: `notifications/unread-count`, `dashboard-*`, `*/live*` (live bidding), `*/feature-tree`.

## 8. V2 list endpoints and measured counts (2026-11-17) — Runtime observation

Auth for V2 API calls: request headers `authorization` + `cookie` (token held in the page; captured in memory only, never stored).

| Endpoint | Paging | Notes |
|---|---|---|
| `GET /api/order` | `page`, `limit` (limit 100 accepted); `meta.totalData` | Rows carry `legacySource` (LAUT/DARAT), `legacyId`, `legacyNo`, `legacyNoLelang`, `noLelang`, `status`, `totalHarga` … |
| `GET /api/lelang` | `tab` (default `SEMUA`), `page`, `limit` | Rows carry `legacySource`, `legacyId`, `legacyNo`, `noLelang`, `status` |
| `GET /api/lelang/negosiasi` | none (421 rows returned at once) | |
| `GET /api/penugasan-tracking` | `page`, `limit`; `meta.totalData` | Admin total = 3293 (see open question) |
| `GET /api/lelang-kontrak` | `tab`, `page`, `limit` | 0 rows for admin at the time |

Measured V2 (`tests/migration/v2-extract.spec.ts`, EXTRACT_V2=1, data in git-ignored `data/extracts/`):
- Order: 4077 (= document V2 figure). By legacySource: LAUT 1477, DARAT 2600. No row without legacy key, no duplicate legacy key.
- Lelang (tab SEMUA): 2909 (= document V2 figure). By legacySource: LAUT 1389, DARAT 1520. No missing/duplicate legacy keys.
- Inference (NOT yet proven): document legacy Order "2.601 + 1.477" → 2.601 = Darat, 1.477 = Laut (V2 has DARAT 2600, LAUT 1477 → Darat 1 short). Lelang: document legacy "1.843 + 1.115 = 2.958" does not line up with V2 split LAUT 1389 / DARAT 1520 → needs the real legacy counts.
- Open question: admin `penugasan-tracking` total 3293 vs document Penugasan V2 = 1.042 darat + 734 laut = 1.776. Different definitions possible (an order list vs assignments); must be clarified, not treated as a defect.

## 9. Legacy list loading (2026-11-17) — Runtime observation
All legacy admin lists render an empty table and fill it with a POST ajax "search" call (blocked by the guard, so legacy lists cannot be read yet):
- Laut: `POST /order/search_order_list`, `/lelang/search_list_lelang?tab`, `/lelang/search_pengajuan_nego`, `/order/searchpenugasantracking`
- Darat: `POST /orderlist/search_order_list`, `/home/searchdaftarlelang?tab`, `/home/nego_search`, `/home/searchpenugasantracking`
Page-size control: select `valuelimit`; legacy pages also have filter inputs (status, tanggal, shipper, transporter).
Decision needed from user: allow these 8 POSTs (they appear to be list queries; side effects unverified).

## 10. Perbandingan per record Legacy vs V2 (2026-11-17) — Runtime observation

Sumber: UI legacy Laut/Darat (akun admin, daftar Order dan Lelang, ukuran halaman 100, hanya 8 POST pencarian yang disetujui user opsi A) dan GET API V2 (`/api/order`, `/api/lelang`). Pemetaan kunci terbukti dari data (`src/reconciliation/legacy-v2-mappings.ts`). Hasil lengkap per data: `data/extracts/perbedaan-migrasi.xlsx` (git-ignored). **Tidak ada selisih yang diklasifikasi sebagai bug; semua untuk dicek manual oleh user.**

Angka legacy di UI saat ini: Order Laut 1.477, Order Darat 2.605, Lelang Laut 1.117, Lelang Darat 1.841 (ekstrak lengkap, tanpa duplikat).

| Data | Legacy | V2 | Cocok (kunci+isi) | Kunci sama, isi beda | Hanya di legacy | Hanya di V2 |
|---|---|---|---|---|---|---|
| Order LAUT | 1.477 | 1.477 | 611 | 866 (semua kolom harga) | 0 | 0 |
| Order DARAT | 2.605 | 2.600 | 1.555 | 1.045 (555 nomor lelang, 494 harga) | 5 | 0 |
| Lelang LAUT | 1.117 | 1.389 | 1.115 | 0 | 2 | 274 |
| Lelang DARAT | 1.841 | 1.520 | 1.274 | 1 | 566 | 245 |

Pengamatan (data); dugaan diberi label **[dugaan]** dan belum terbukti:
- **Order DARAT hanya di legacy (5):** ID 2673-2676 (nomor 20261103-46401, 20261103-46402, 20261106-27701, 20261106-00602; dibuat 3-6 Nov 2026, setelah order V2 terbaru 27 Okt) dan ID 987 (nomor 20230626-00206, status "PROSES ORDER", 2023). Tanpa 4 yang terbaru, legacy = 2.601 (= angka dokumen). **[dugaan]** ID 987 adalah "1 order dilewati: tidak punya organisasi shipper" di dokumen; belum diverifikasi.
- **Lelang LAUT hanya di legacy (2):** ID 1116, 1117 (dibuat 3-4 Nov 2026). Tanpa keduanya legacy = 1.115 (= angka dokumen).
- **Lelang V2 yang tidak ada ID legacy-nya (274 LAUT berawalan `td:`, 245 DARAT berawalan `tmp:`):** semuanya berstatus DRAF; 274 `td:` tanpa nomor lelang V2. 238 dari 274 `td:` memakai nomor lelang yang sama dengan lelang legacy yang sudah cocok. Asal baris ini belum diketahui.
- **Lelang DARAT hanya di legacy (566):** ID 623-1844, tidak ditemukan di V2 lewat ID. Nomor lelang mereka tidak cocok dengan nomor pada 245 baris `tmp:` (0 yang cocok). Penyebab belum diketahui.
- **Selisih bersih sama dengan dokumen, tetapi menutupi selisih besar:** lelang V2 2.909 vs legacy 2.958 (-49) = Laut +272 dan Darat -321; secara per record ada 568 lelang legacy tanpa pasangan di V2 dan 519 baris V2 tanpa pasangan di legacy.
- **Order DARAT nomor lelang beda (555):** di V2 `legacyNoLelang` kosong sedangkan legacy punya nomor lelang. **[dugaan]** terkait order custom (tanpa lelang; dokumen skenario 11), jumlahnya mendekati 565 penawaran custom yang disebut dokumen. Belum diverifikasi.
- **Harga (866 Laut, 494 Darat):** perbedaan sistematis, bukan acak. Rasio V2/legacy paling sering: Laut 0,991 (581 order), 1,09 (100), 1,98 (69), 1,10 (56); Darat 1,09 (435). **[dugaan]** V2 menyimpan total termasuk pajak (1,09 = 1 + PPN 11% - PPh 2%; 0,991 = 1 + PPN 1,1% - PPh 2%, selaras dengan `ppnPersen` 1,1 dan `pphPersen` 2 yang terlihat di API negosiasi), dan 1,98 = dua unit. Perlu klarifikasi BA/PO apakah "harga" di V2 memang harus berbeda dari yang tampil di legacy.
- **Status:** istilah legacy dan V2 berbeda (mis. legacy `DONE`/`ORDER SELESAI` vs V2 `SELESAI`); tabel silang per sistem ada di sheet "status silang" untuk dinilai manual.

Tidak tercakup: Penawaran (3.901 vs 3.336), Invoice (326), Biaya tambahan (284), Penugasan, Tracking stop. Tidak ada daftar tunggal di admin V2/legacy yang dibaca; butuh keputusan user.

## 11. Klarifikasi user 2026-11-17 dan analisis lanjutan

**Klarifikasi user:** export data legacy yang dimigrasi ke V2 diambil **2 November 2026**, sehingga perbedaan jumlah data memang diharapkan. Diterapkan di `scripts/compare-extracts.ts`: record legacy yang dibuat setelah 2 Nov dan tidak ada di V2 dicatat sebagai `APPROVED_EXCLUSION` (Order Darat 4, Lelang Laut 2, Lelang Darat 1; Lelang Darat memakai tanggal buka sebagai proksi karena daftar tidak memuat tanggal buat).

**Hasil setelah klarifikasi (per record):**

| Data | Hanya di legacy (belum dijelaskan) | Dibuat setelah 2 Nov (disetujui) | Hanya di V2 |
|---|---|---|---|
| Order Laut | 0 | 0 | 0 |
| Order Darat | 1 (ID 987, nomor 20230626-00206, 2023) | 4 | 0 |
| Lelang Laut | 0 | 2 | 274 (draf, ID `td:`) |
| Lelang Darat | 565 | 1 | 245 (draf, ID `tmp:`) |

**Pengamatan berbasis data** (dugaan diberi label **[dugaan]**):
- Draf V2 = 519 = 274 `td:` + 245 `tmp:` = tab "Draf 519" di V2; tanggal buat tersebar 2022-2026. **[dugaan]** draf lelang dari tabel draf legacy yang tidak tampil di daftar lelang legacy.
- Lelang non-draf V2 = 2.909 - 519 = 2.390; legacy 2.958 - 2.390 = 568 = 3 (setelah 2 Nov) + 565 (Darat). Selisih "-49" di dokumen adalah gabungan -568 dan +519.
- **565 lelang Darat tidak dimigrasi:** 555 dari 555 order Darat yang nomor lelangnya kosong di V2 merujuk ke lelang yang ada di himpunan 565 ini (dari data). **[dugaan]** ini lelang custom order (dokumen skenario 11, dan angka "565 penawaran" di dokumen); tipe lelangnya belum dikonfirmasi dari legacy.
- **Penawaran (vendor yang ikut per lelang)**, dibandingkan pada lelang yang ada di kedua sisi:
  - Darat: 1.275 lelang, vendor ikut legacy 997 = V2 997 (sama). Peserta diundang 6.520 vs 6.508 (12 lelang berbeda).
  - Laut: 1.115 lelang, vendor ikut legacy 787 vs V2 618; **121 lelang berbeda, semuanya legacy lebih besar (selisih 1-5)**; peserta 6.223 vs 6.133 (90 lelang). **[dugaan]** satu vendor non-transporter tidak dimigrasi (dokumen: "penawaran non-transporter tidak dimigrasi"); belum diverifikasi.
  - Catatan: ini jumlah vendor yang ikut, bukan jumlah baris penawaran; angka dokumen 3.901/3.336 tidak dapat direproduksi dari daftar.
- **Invoice (transporter akun uji):** 95 invoice di V2, semua status `BELUM_LUNAS` (sesuai dokumen: semua belum dibayar). Total sistem (326) tidak dapat diukur: tidak ada daftar invoice di admin V2 maupun legacy yang dibaca.
- **Biaya tambahan:** belum ada sumber daftar yang ditemukan.

## 12. Skenario rehearsal yang dijalankan (read-only)
Lihat laporan `reports/phbid/latest/` dan tabel di README/ringkasan. Kriteria sesuai jawaban user (RH-01: tidak ada error di layar dan tidak ada request API gagal; RH-23/24: data tidak tampil + dialihkan/tidak diizinkan + API 401/403; RH-22: selisih PPh = lulus dengan catatan).

## 9. DISC-RH-PLAN (2026-11-18) — persiapan pengetatan RH-07/11/12/15/24
Spec: `tests/discovery/rh-plan.discovery.spec.ts` (GET + baca saja; hasil lengkap di `data/extracts/discovery-rh-plan.json`, git-ignored).

- **Organisasi per akun** (dari `GET /api/me/organization`, untuk kolom §5): admin = "Platform"; shipper = PT. Jaya Sakti Mandiri Abadi; transporter = PT. Saksa Timur Mandiri Jaya Abadi (IK).
- **Order custom (RH-11)**: 555 order Darat di V2 tanpa No. Lelang; di legacy Darat nomor lelang order itu berpola `SNO/…`, `SMD/…`, `SMP/…` (order lain: nama lelang biasa). Dipakai sebagai penanda order custom — **asumsi, perlu konfirmasi**. Order Laut semuanya punya lelang. Detail order custom di V2: tidak ada baris "No. Lelang"/"No. Lelang Lama"; tidak ada label "order langsung" di UI.
- **Label detail order (RH-07)**: Darat — Jenis Armada, Jumlah Armada, Pengirim, PIC Pengirim, Penerima/PIC Penerima per titik bongkar, Nama Barang, "Armada n – nopol". Laut — Jenis Kontainer, Jumlah Kontainer, "Kontainer n – nomor", Deskripsi Barang, Jenis Jadwal Kapal, Nama Kapal.
- **Target RH-24 (dari menu admin, halaman + API yang dipanggil)**: Consignee `/master/consignee` → `GET /api/consignees`; Vendors = "Manajemen Transporter" `/manajemen-vendor` → `GET /api/vendors`; Pengaturan = tiga halaman: Pengaturan Akun `/pengaturan-akun` → `GET /api/sub-users`, Pengaturan Sistem `/setting/sistem` → `GET /api/setting/system`, Pengaturan Notifikasi `/setting/general` → `GET /api/setting/general`. Catatan: RH-24 saat ini memasangkan `/pengaturan-akun` dengan `/api/setting/system` (salah pasangan). Transporter punya halaman sendiri `/vendor-portal/pengaturan-akun`.
- **Invoice (RH-15/RH-21)**: menu admin dan menu shipper **tidak punya** menu Invoice/Keuangan; hanya transporter (`/vendor-portal/monitoring-invoice`). Total 326 tidak bisa dicek lewat UI admin. Di mana shipper melihat invoice (RH-21) belum ditemukan.
