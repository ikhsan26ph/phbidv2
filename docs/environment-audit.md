# Environment Audit — PHBID V2 QA

Date: 2026-11-16 · Performed before any file was created in this directory.

## Verified facts (command output)

| Item | Result | Source |
|---|---|---|
| Working directory | `/home/icun/Project/phbidv2` existed and was **empty** | `pwd`, `ls -la` |
| Git | Not a Git repository (no parent repo either) | `git rev-parse` → fatal |
| Node.js | v26.8.1 | `node -v` |
| npm | 11.19.0 | `npm -v` |
| Playwright (global/npx) | Not installed globally | `npx --no-install playwright` → missing |
| Chromium cache | `~/.cache/ms-playwright`: chromium-1208, 1228, **1234**, headless_shell 1228/1234, ffmpeg-1011 | `ls` |
| Version match | `@playwright/test 1.62.1` uses Chromium rev 1234 (same version already used by other local projects) → no browser download needed | `playwright-core/browsers.json` of local installs |
| psql / pg_dump | Not installed | `which` |
| Guide PDF | **Not in workspace.** Found at `/home/icun/Produk/PHBIDV2/PHBIDV2_Panduan_Uji_Rehearsal.pdf` (3 pages, 16 Nov 2026). Read via `pdftotext` to `/tmp`; not copied into the project | `find`, `pdfinfo` |

## Connectivity (non-mutating; GET of base URLs / TCP connect only)

| Target | Result | Notes |
|---|---|---|
| `http://192.168.0.233:3000/login` | HTTP 200, `X-Powered-By: Next.js`, title "Login \| Prahu-Hub" | Next.js App Router, **dev build** (webpack chunks, `/_next/webpack-hmr` socket) |
| `http://192.168.0.233:3001/` | HTTP 404 JSON | |
| `http://192.168.0.233:3001/api` | HTTP 401 JSON | Backend requires auth |
| `192.168.0.233:5432` | TCP open | Not verified to be PostgreSQL/`phbid_v2_rehearsal_dryrun`; no auth attempted |
| `https://phbidlautdemo.prahu-hub.com/` | HTTP 302 → `/user/` (Cloudflare) | Not explored further |
| `https://phbiddaratdemo.prahu-hub.com/` | HTTP 302 → `/user` (Cloudflare) | Not explored further |

Re-run any time: `npm run test:connectivity`.

## Discrepancy with the guide

The guide §1 lists `http://localhost:3000` (frontend), `http://localhost:3001/api` (backend). The user-supplied
target is `192.168.0.233:3000`. Runtime discovery (DISC-01) shows the frontend served from 192.168.0.233 calls
`http://192.168.0.233:3001/api/...`, so `API_BASE_URL=http://192.168.0.233:3001/api` is a **runtime observation**.

## Dependency installation

`npm install` (local only, no sudo/global). npm warnings:
- deprecated transitive packages pulled in by `exceljs@4.4.0` (inflight, glob@7, rimraf@2, fstream, lodash.isequal, uuid@8);
- `esbuild` postinstall not run (npm install-scripts policy). `tsx` works without it (verified: `npm run catalog:export`).
No `npm audit` was run.
