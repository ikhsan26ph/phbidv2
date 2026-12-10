import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import { applyRegistry, mergeFindings, testNumbers, type Finding, type FindingRegistry } from '../../src/reporting/findings';
import { pickOrganizationName } from '../../src/fixtures/v2-session';
import { buildReport, type TestRecord } from '../../src/reporting/report-model';
import { writeExcel, writeHtml, writeJson } from '../../src/reporting/writers';

const f = (o: Partial<Finding>): Finding => ({
  rootCauseKey: 'k',
  classification: 'INCONCLUSIVE',
  title: 't',
  references: [],
  source: 'runtime',
  ...o,
});

test.describe('Finding merge', () => {
  test('merges by root cause, unions references, keeps strongest classification', () => {
    const m = mergeFindings([
      f({ rootCauseKey: 'pdf-500', classification: 'INCONCLUSIVE', references: ['RH-16'] }),
      f({ rootCauseKey: 'PDF-500', classification: 'LIKELY_BUG', references: ['RH-15', 'RH-16'] }),
      f({ rootCauseKey: 'other', classification: 'BA_PO_CLARIFICATION', references: ['RH-03'] }),
    ]);
    expect(m).toHaveLength(2);
    const pdf = m.find((x) => x.rootCauseKey.toLowerCase() === 'pdf-500')!;
    expect(pdf).toMatchObject({ classification: 'LIKELY_BUG', references: ['RH-15', 'RH-16'], occurrences: 2 });
    expect(m.map((x) => x.id)).toEqual(['QC-001', 'QC-002']);
  });

  test('severity is only kept when backed by evidence', () => {
    const [noEvidence] = mergeFindings([f({ severity: 'Kritis' })]);
    expect(noEvidence.severity).toBeUndefined();
    const [withEvidence] = mergeFindings([f({ severity: 'Tinggi', severityEvidence: 'all shippers affected' })]);
    expect(withEvidence.severity).toBe('Tinggi');
  });
});

test.describe('Finding registry (guide §5)', () => {
  test('keeps ids stable, never reuses them, and fills reviewed fields', () => {
    const reg: FindingRegistry = { nextId: 3, entries: { b: { id: 'QC-002', steps: 'langkah b', severity: 'Sedang', severityReason: 'alasan' }, a: { id: 'QC-001' } } };
    const m = applyRegistry(mergeFindings([f({ rootCauseKey: 'new' }), f({ rootCauseKey: 'B', account: 'shipper – Org' })]), reg);
    expect(m.map((x) => [x.rootCauseKey.toLowerCase(), x.id])).toEqual([['b', 'QC-002'], ['new', 'QC-003']]);
    expect(m[0]).toMatchObject({ steps: 'langkah b', severity: 'Sedang', severityStatus: 'USULAN', account: 'shipper – Org' });
    expect(reg.nextId).toBe(4);
    expect(reg.entries.new.id).toBe('QC-003');
  });

  test('test numbers follow the guide numbering', () => {
    expect(testNumbers(['RH-07', 'RH-16', 'MIG-AGG-ORDER'])).toBe('7, 16, MIG-AGG-ORDER');
  });

  test('organisation name never taken from the user name of auth/me', () => {
    expect(pickOrganizationName({ data: { id: 1, name: 'Person Name' } }, false)).toBeUndefined();
    expect(pickOrganizationName({ data: { id: 1, name: 'Org A' } }, true)).toBe('Org A');
    expect(pickOrganizationName({ data: { user: { organization: { name: 'Org B' } } } }, false)).toBe('Org B');
  });
});

const rec = (o: Partial<TestRecord>): TestRecord => ({
  id: 'X',
  title: 'x',
  project: 'unit',
  file: 'f',
  status: 'PASSED',
  playwrightStatus: 'passed',
  durationMs: 1,
  evidence: [],
  findings: [],
  errors: [],
  ...o,
});

test.describe('Report model + writers (synthetic data)', () => {
  const secret = 'Synthetic-Secret-Value-123';

  const report = () =>
    buildReport({
      tests: [
        rec({ id: 'A', status: 'PASSED' }),
        rec({ id: 'B', status: 'BLOCKED', reason: 'no creds | auth not approved' }),
        rec({ id: 'C', status: 'BLOCKED', reason: 'no creds' }),
        rec({ id: 'D', status: 'NOT_EXECUTED_READ_ONLY', reason: 'creates data' }),
        rec({ id: 'G', status: 'PARTIAL', reason: 'one criterion not checkable' }),
        rec({ id: 'E', status: 'FAILED', errors: [`login failed password=${secret}`], findings: [f({ rootCauseKey: 'bug1', classification: 'CONFIRMED_BUG', title: 'Bug', references: ['E'] })] }),
        rec({ id: 'F', status: 'NOT_EXECUTED', findings: [f({ rootCauseKey: 'q1', classification: 'BA_PO_CLARIFICATION', title: 'Q', references: ['F'] })] }),
      ],
      reconciliation: [],
      environment: { DB: `postgres://u:${secret}@h/db` },
      startedAt: new Date().toISOString(),
      durationMs: 5,
      playwrightVersion: 'test',
    });

  test('totals, tickets, clarifications, blockers', () => {
    const r = report();
    expect(r.totals).toMatchObject({ TOTAL: 7, PASSED: 1, PARTIAL: 1, FAILED: 1, BLOCKED: 2, NOT_EXECUTED: 1, NOT_EXECUTED_READ_ONLY: 1 });
    expect(r.ticketRecommendations.map((t) => t.title)).toEqual(['Bug']);
    expect(r.clarifications.map((t) => t.title)).toEqual(['Q']);
    expect(r.blockers.find((b) => b.reason === 'no creds')?.references).toEqual(['B', 'C']);
  });

  test('writers produce JSON, HTML, XLSX without secrets', async ({}, info) => {
    const dir = info.outputPath('report');
    fs.mkdirSync(dir, { recursive: true });
    const r = report();
    const files = [writeJson(r, dir), writeHtml(r, dir), await writeExcel(r, dir)];
    for (const file of files) expect(fs.existsSync(file)).toBe(true);
    for (const file of files.slice(0, 2)) expect(fs.readFileSync(file, 'utf8')).not.toContain(secret);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(dir, 'phbid-results.xlsx'));
    const names = wb.worksheets.map((w) => w.name);
    expect(names).toEqual(expect.arrayContaining(['Summary', 'Test Cases', 'Scenario Baseline', 'Migration Reconciliation', 'Findings', 'Ticket Recommendations', 'BA-PO Clarification', 'Blockers']));
    let all = '';
    wb.eachSheet((ws) => ws.eachRow((row) => (all += JSON.stringify(row.values))));
    expect(all).not.toContain(secret);
    expect(wb.getWorksheet('Scenario Baseline')!.rowCount).toBe(30); // header + 29
  });
});
