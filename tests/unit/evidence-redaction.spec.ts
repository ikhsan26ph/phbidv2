import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { captureEvidence } from '../../src/evidence/evidence';

/**
 * Proves password values are invisible in evidence screenshots:
 * a screenshot with a filled password field must be pixel-identical to one with an empty field.
 * Synthetic page via setContent (no network).
 */
test('password value is not visible in evidence screenshots', async ({ page }, info) => {
  const html = (v: string) =>
    `<html><body style="margin:20px;font:16px sans-serif"><label>Password <input type="password" value="${v}" style="font-size:24px;width:300px"></label></body></html>`;

  await page.setContent(html(''));
  const empty = await captureEvidence(page, info, 'pw-empty');
  await page.setContent(html('SyntheticPassword123'));
  const filled = await captureEvidence(page, info, 'pw-filled');

  expect(fs.readFileSync(filled).equals(fs.readFileSync(empty))).toBe(true);
});
