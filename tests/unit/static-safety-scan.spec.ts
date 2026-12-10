import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

/**
 * Static safety scan of framework source and tests.
 * Catches code paths that would bypass the runtime guards (e.g. page.request.post,
 * raw DML strings, tracing enabled, parallel workers).
 *
 * Files that intentionally contain forbidden patterns as TEST INPUT are listed in
 * EXEMPT with a reason; they only ever target synthetic local servers / fake DB clients.
 */
const ROOT = path.resolve(__dirname, '..', '..');
const SCAN_DIRS = ['src', 'tests', 'scripts'];
const EXEMPT: Record<string, string> = {
  'tests/unit/static-safety-scan.spec.ts': 'contains the patterns themselves',
  'tests/unit/browser-guard.integration.spec.ts': 'attempts mutations against 127.0.0.1 synthetic server to prove they are blocked',
  'tests/unit/sql-validator.spec.ts': 'DML strings are validator test inputs',
  'tests/unit/readonly-db.spec.ts': 'DML strings are validator test inputs (fake DB client)',
  'tests/unit/readonly-policy.spec.ts': 'method names are policy test inputs',
  'tests/unit/api-client.spec.ts': 'checks that mutating methods do not exist',
};

const RULES: Array<{ name: string; re: RegExp; except?: string[] }> = [
  { name: 'APIRequestContext mutation (.post/.put/.patch)', re: /\.(post|put|patch)\s*\(/ },
  { name: 'request/ctx .delete()', re: /\b(request|ctx|api|apiContext|context)\.delete\s*\(/ },
  { name: 'page.request / context.request (bypasses browser guard)', re: /\b(page|context)\.request\b/ },
  { name: 'request.newContext outside ReadOnlyApiClient', re: /request\.newContext|pwRequest\.newContext/, except: ['src/api/readonly-api-client.ts'] },
  { name: 'HTTP mutating method literal', re: /method\s*:\s*['"`](POST|PUT|PATCH|DELETE)['"`]/i },
  { name: 'SQL DML/DDL literal', re: /\b(INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+\w+\s+SET|TRUNCATE\s+\w|DROP\s+(TABLE|SCHEMA|DATABASE)|ALTER\s+TABLE)\b/i },
  { name: 'route.fulfill on real targets', re: /route\.fulfill\s*\(/ },
];

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : walk(p);
    return /\.(ts|js|mjs|cjs)$/.test(e.name) ? [p] : [];
  });
}

test('no guard-bypassing or mutating code in src/tests/scripts', () => {
  const violations: string[] = [];
  for (const d of SCAN_DIRS) {
    for (const file of walk(path.join(ROOT, d))) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      if (EXEMPT[rel]) continue;
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/^\s*(\/\/|\*)/.test(line)) return; // comments
        for (const r of RULES) {
          if (r.except?.includes(rel)) continue;
          if (r.re.test(line)) violations.push(`${rel}:${i + 1} [${r.name}] ${line.trim()}`);
        }
      });
    }
  }
  expect(violations).toEqual([]);
});

test('playwright config keeps safety defaults', () => {
  const cfg = fs.readFileSync(path.join(ROOT, 'playwright.config.ts'), 'utf8');
  expect(cfg).toMatch(/workers:\s*1\b/);
  expect(cfg).toMatch(/fullyParallel:\s*false/);
  expect(cfg).toMatch(/trace:\s*'off'/);
  expect(cfg).toMatch(/video:\s*'off'/);
  expect(cfg).toMatch(/serviceWorkers:\s*'block'/);
  expect(cfg).toMatch(/retries:\s*0/);
});

test('.gitignore covers credentials, auth state and reports', () => {
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  for (const p of ['.env', '.auth/', 'reports/', 'evidence/', 'test-results/']) expect(gi).toContain(p);
});

test('.env.example contains no values for secrets', () => {
  const env = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  for (const line of env.split('\n')) {
    const m = /^([A-Z0-9_]*(PASSWORD|USERNAME|TOKEN|SECRET|DB_USER)[A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (m) expect(m[3], m[1]).toBe('');
  }
});
