# PHBID V2 — Read-only QA Automation Framework

Playwright + TypeScript framework for the PHBID V2 rehearsal (migration of the legacy
Laut and Darat demo systems into PHBID V2).

> **Status (2026-11-23): execution phase, target = STAGING** (`https://phbid-staging.prahu-hub.com`,
> API `https://apiphbid-staging.prahu-hub.com/api`). 143 unit tests pass; login works for admin, shipper, transporter.
>
> Latest run (`reports/phbid/latest/`, 2026-11-23 08:38 WIB):
>
> | Project | PASSED | PARTIAL | FAILED | BLOCKED | NOT_EXECUTED | NOT_EXECUTED_READ_ONLY |
> |---|---|---|---|---|---|---|
> | rehearsal (29) | 9 | 4 (RH-05, 13, 14, 15) | 2 (RH-07, 16) | 3 (RH-23, 27, 28) | 2 (RH-22, 25) | 9 |
> | migration (17) | 6 (incl. MIG-VER-*) | 1 (MIG-AGG-ORDER) | 3 (MIG-AGG-INVOICE/LELANG/PENUGASAN) | 6 | 1 | – |
>
> Counts are checked against two references: guide §2 figures and a record-level comparison of the "versi panduan"
> snapshot (LAN 2026-11-19) with staging (`npm run compare:snapshots` → `data/extracts/perbedaan-versi-data.xlsx`).
> Tickets: `docs/tiket-developer.md` (QC-002 reproduced on staging; QC-022 open). Blockers/questions:
> [docs/blockers-and-questions.md](docs/blockers-and-questions.md).

## Read-only policy (mandatory)

Everything this framework runs is read-only. Protection is layered:

| Layer | Where | What it does |
|---|---|---|
| Browser request guard | `src/safety/readonly-policy.ts`, `src/safety/browser-guard.ts` | Deny-by-default `context.route`: blocks every non-GET/HEAD request (incl. Next.js server actions, form posts, beacons), WebSockets (except Next.js dev HMR), third-party origins, GET paths that look side-effecting (`logout`, `mark-read`, `generate`, …) and **API GETs that are not in the verified allowlist** |
| API client | `src/api/readonly-api-client.ts`, `src/api/endpoint-allowlist.ts` | Only `get()`/`head()`, addressed by endpoint id, allowlisted endpoints with a recorded side-effect review only, no redirects, declared query params only. Allowlist is **empty** today (V2 GETs run in provisional log mode) |
| DB adapter | `src/db/readonly-db.ts` | Refuses accounts with INSERT/UPDATE/DELETE/TRUNCATE privileges or superuser; `default_transaction_read_only=on`; every query in `BEGIN … READ ONLY` + `ROLLBACK`; `statement_timeout`/`lock_timeout`; single connection |
| SQL validator | `src/safety/sql-validator.ts` | Extra lexical check (single SELECT/WITH statement, no DML/DDL, no locking clauses, no dangerous functions). Not a replacement for DB privileges |
| Static scan | `tests/unit/static-safety-scan.spec.ts` | Fails if code uses `page.request`, `.post(`, mutating method literals, DML strings, or if config enables tracing/parallelism |
| Fixtures | `src/fixtures/test.ts` | Guard installed on every context before any page exists; Playwright's built-in `request` fixture is disabled |

Auth: the login submit and the observed `POST /api/auth/refresh` are **blocked** until
`AUTH_POST_APPROVED=true` **and** the exact requests are listed in `AUTH_POST_EXCEPTIONS`.
Do this only after their backend side effects (session rows, last-login, audit log) are known and approved.

Scenarios that need data changes are reported as `NOT_EXECUTED_READ_ONLY`, never worked around.

## Requirements

Verified on this machine: Node v26.8.1, npm 11.19.0, Chromium revision 1234 already in `~/.cache/ms-playwright`.

```bash
npm install            # local devDependencies only (no global install, no sudo)
# Only if Chromium rev 1234 is missing on another machine:
# npx playwright install chromium
cp .env.example .env   # fill locally; never commit
```

Installed versions (exact, from `package.json`): `@playwright/test 1.62.1`, `typescript 5.9.3`,
`pg 8.23.1`, `@types/pg 8.23.1`, `@types/node 26.6.6`, `exceljs 4.4.0`, `tsx 4.23.15`.
`.env` files are read with Node's built-in `process.loadEnvFile` (no dotenv).

## Commands

| Command | Touches PHBID targets? | Purpose |
|---|---|---|
| `npm run typecheck` | no | TypeScript check |
| `npm run test:list` | no | Test discovery |
| `npm run test:unit` | no (synthetic local server / fake DB only) | Guards, SQL validator, redaction, reconciliation, catalog, reporting |
| `npm run test:connectivity` | GET of configured base URLs, TCP probe of DB port | Reachability (unreachable = `BLOCKED`) |
| `npm run test:discovery` | GET `/login` in a guarded browser, nothing typed or submitted | Login page structure + observed requests |
| `npm run test:rehearsal` | only once a scenario is implemented and unblocked | RH-01..RH-29 |
| `npm run test:legacy` | GET (read-only) of legacy Laut/Darat; only the two legacy login POSTs in `AUTH_POST_EXCEPTIONS` | Legacy observation and login (comparison oracle) |
| `npm run test:migration` | SELECT-only DB, only when configured + verified queries exist | Aggregate / record reconciliation |
| `npm run test:readonly-all` | as above | All projects |
| `npm run catalog:export` | no | Regenerates `docs/rehearsal-scenarios.md` |
| `npm run report:show` | no | Opens Playwright HTML report |

Execution is single-worker, no retries, trace and video off.

## Reports & evidence

Each run writes `reports/phbid/run-<timestamp>/` and mirrors it to `reports/phbid/latest/`:

- `phbid-report.html` — summary, environment, migration reconciliation, test detail, merged findings, developer-ticket recommendations, BA/PO clarifications, environment/data blockers
- `phbid-results.json` — same data, machine-readable
- `phbid-results.xlsx` — sheets: Summary, Test Cases, Scenario Baseline, Migration Reconciliation, Findings, Ticket Recommendations, BA-PO Clarification, Blockers, Not Migrated (doc §4)
- `evidence/` — screenshots copied out of `test-results/`

Also `reports/playwright-html/` and `reports/playwright-results.json`.
All report output passes through `src/safety/redact.ts`. `reports/` is git-ignored (screenshots may contain business data).

### Statuses

`PASSED` (an assertion actually ran and passed) · `PARTIAL` (all executed checks passed, but at least one criterion of the guide could not be checked — the reason says which; never counted as PASSED) · `FAILED` (an assertion failed — not automatically a bug) ·
`BLOCKED` (external condition: access, credentials, approval, data) · `NOT_EXECUTED` (check not implemented) ·
`NOT_EXECUTED_READ_ONLY` (would require mutation).

### Finding format (guide §5) and stable ids

Findings are reported with the guide §5 columns: ID, Nomor uji, Akun dan organisasi (role + organisation, never
username/password), Langkah, Diharapkan/Aktual, Tingkat, Bukti (screenshots of the test that raised the finding,
or a document/data-file note). `docs/findings-registry.json` keeps QC ids stable across runs (an id is never reused;
new root causes get `nextId`) and holds the reviewed fields: steps, account/evidence fallbacks and the severity.
Severity entries marked `"severityStatus": "USULAN"` are QA proposals; change to `"DISETUJUI"` once approved.

### Finding classification

`src/reporting/findings.ts`: CONFIRMED_BUG, LIKELY_BUG, AUTOMATION_ISSUE, LOCATOR_ISSUE, TEST_DATA_ISSUE,
ENVIRONMENT_ISSUE, AUTH_ISSUE, DEPENDENCY_ISSUE, PRECONDITION_ISSUE, EXPECTED_BEHAVIOR_CLARIFICATION,
BA_PO_CLARIFICATION, KNOWN_ISSUE_PER_DOCUMENT, MIGRATION_DIFFERENCE_PENDING, BLOCKED_EXTERNAL, INCONCLUSIVE.
Findings are merged by `rootCauseKey` and numbered `QC-001…` (guide §5 format). Only CONFIRMED/LIKELY bugs
become ticket recommendations; severity (Kritis/Tinggi/Sedang/Rendah) is kept only when `severityEvidence` is given.

### Migration reconciliation

`src/reconciliation/`: aggregate engine (MATCHED, APPROVED_EXCLUSION, UNEXPLAINED_DIFFERENCE, UNABLE_TO_VALIDATE)
and a generic record-level engine (adds MISSING, MISMATCHED, DUPLICATE). Document figures are tagged
`DOCUMENT_ONLY`; documented reasons are **not** treated as approved exclusions. The record-level engine refuses
to run without a `KeyMapping` marked `verified` with evidence; no entity mapping exists yet.

## Layout

```
playwright.config.ts      projects: unit, connectivity, discovery, rehearsal, migration
src/config/env.ts         environment-based configuration (.env.<PHBID_ENV>, .env)
src/safety/               read-only policy, browser guard, SQL validator, redaction
src/api/                  read-only API client + verified endpoint allowlist (empty)
src/db/                   PostgreSQL read-only adapter
src/reconciliation/       aggregate + record engines, document baseline, count queries (empty)
src/scenarios/            29-scenario rehearsal catalog
src/pages/LoginPage.ts    POM (selectors from discovery DISC-01)
src/fixtures/             guarded test fixture, role gate, status helpers
src/evidence/             screenshot evidence (password values hidden)
src/reporting/            findings, report model, HTML/JSON/Excel writers, Playwright reporter
tests/unit|connectivity|discovery|rehearsal|migration
docs/                     environment audit, discovery report, blockers & questions, scenario baseline
```

## Adding a real check (workflow)

1. Discover the page/endpoint and record it in `docs/discovery-report.md`. `GUARD_UNVERIFIED_GET=log` lets unverified API GETs through (non-GET and risky-looking GETs stay blocked) — use it **only with explicit approval**, because an unverified GET is not proven side-effect free.
2. Get the endpoint's side effects confirmed (developer/code review), then add it to `endpoint-allowlist.ts` with the review evidence.
3. Add page objects under `src/pages/` using observed selectors only.
4. Implement the scenario and set `implemented: true` in the catalog; add findings with an explicit classification.
