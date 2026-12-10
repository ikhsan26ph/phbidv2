import { defineConfig, devices } from '@playwright/test';
import { getConfig, loadEnvFiles } from './src/config/env';

loadEnvFiles();
const cfg = getConfig();

/**
 * Safety-relevant defaults:
 *  - workers: 1, fullyParallel: false  -> no parallel load, isolation not yet verified
 *  - trace: 'off', video: 'off'        -> avoid recording cookies/tokens/business data
 *  - serviceWorkers: 'block'           -> all requests go through the read-only guard
 *  - retries: 0                        -> no repeated attempts against the target
 */
export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/playwright-html', open: 'never' }],
    ['json', { outputFile: 'reports/playwright-results.json' }],
    ['./src/reporting/phbid-reporter.ts', { outputDir: 'reports/phbid' }],
  ],
  use: {
    baseURL: cfg.frontendBaseUrl,
    headless: cfg.headless,
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
    acceptDownloads: false,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    ...devices['Desktop Chrome'],
  },
  projects: [
    // Pure logic + synthetic local servers. Never touches PHBID targets.
    { name: 'unit', testDir: './tests/unit' },
    // Non-mutating reachability probes of configured base URLs only.
    { name: 'connectivity', testDir: './tests/connectivity' },
    // Non-mutating observation of public pages (no credentials submitted).
    { name: 'discovery', testDir: './tests/discovery' },
    // 29 rehearsal scenarios from the guide; gated by read-only policy, roles, and implementation.
    { name: 'rehearsal', testDir: './tests/rehearsal' },
    // Legacy Laut/Darat demo systems (read-only observation / comparison oracle).
    { name: 'legacy', testDir: './tests/legacy' },
    // Migration reconciliation (aggregate; record-level gated on verified key mapping).
    { name: 'migration', testDir: './tests/migration' },
  ],
});
