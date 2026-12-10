import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import type { RunReport } from './report-model';
import { EXECUTION_STATUSES } from './report-model';
import { REHEARSAL_SCENARIOS } from '../scenarios/rehearsal-catalog';
import { DOCUMENTED_NON_MIGRATED } from '../reconciliation/baseline';
import { redact, redactString } from '../safety/redact';
import { severityLabel, testNumbers, type MergedFinding } from './findings';

const evidenceText = (f: MergedFinding): string => [...(f.evidence ?? []), f.evidenceNote].filter(Boolean).join('\n') || 'belum ada';

/** Guide §5 "Format laporan temuan" table; evidence paths become links (relative to the report folder). */
function findingsTable(findings: MergedFinding[]): string {
  if (findings.length === 0) return '<p class="muted">— none —</p>';
  const head = ['ID', 'Nomor uji', 'Temuan', 'Akun dan organisasi', 'Langkah', 'Diharapkan', 'Aktual', 'Tingkat', 'Bukti', 'Klasifikasi'];
  const rows = findings.map((f) => {
    const ev = (f.evidence ?? []).map((p) => `<a href="${esc(p)}">${esc(p.split('/').pop())}</a>`);
    if (f.evidenceNote) ev.push(esc(f.evidenceNote));
    const cells = [esc(f.id), esc(testNumbers(f.references)), esc(f.title), esc(f.account ?? '-'), esc(f.steps ?? '-'), esc(f.expected ?? '-'), esc(f.actual ?? '-'), esc(severityLabel(f)) + (f.severityEvidence ? `<br><span class="muted">${esc(f.severityEvidence)}</span>` : ''), ev.join('<br>') || 'belum ada', esc(f.classification)];
    return `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
  });
  return `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

export function writeJson(report: RunReport, dir: string): string {
  const file = path.join(dir, 'phbid-results.json');
  fs.writeFileSync(file, JSON.stringify(redact(report), null, 2));
  return file;
}

function esc(v: unknown): string {
  return redactString(String(v ?? ''))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function table(headers: string[], rows: unknown[][]): string {
  if (rows.length === 0) return '<p class="muted">— none —</p>';
  return `<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

export function writeHtml(report: RunReport, dir: string): string {
  const r = redact(report);
  const statusCells = EXECUTION_STATUSES.map((s) => `<div class="tile s-${s}"><b>${r.totals[s]}</b><span>${s}</span></div>`).join('');
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>PHBID V2 QA Report</title>
<style>
body{font-family:system-ui,sans-serif;margin:24px;color:#1f2328;max-width:1400px}
h1{margin-bottom:4px}h2{margin-top:32px;border-bottom:1px solid #d0d7de;padding-bottom:4px}
table{border-collapse:collapse;width:100%;font-size:13px;margin:8px 0}
th,td{border:1px solid #d0d7de;padding:4px 6px;text-align:left;vertical-align:top}
th{background:#f6f8fa}.muted{color:#656d76}
.tiles{display:flex;gap:8px;flex-wrap:wrap}.tile{border:1px solid #d0d7de;border-radius:6px;padding:8px 14px;min-width:120px}
.tile b{display:block;font-size:22px}.tile span{font-size:12px;color:#656d76}
.banner{background:#fff8c5;border:1px solid #d4a72c;padding:8px 12px;border-radius:6px}
</style></head><body>
<h1>PHBID V2 — QA Execution Report</h1>
<p class="muted">Generated ${esc(r.meta.generatedAt)} · Playwright ${esc(r.meta.playwrightVersion)} · duration ${Math.round(r.meta.durationMs / 1000)}s</p>
<p class="banner">${esc(r.meta.readOnlyPolicy)} A test that was not executed is never counted as Passed. PARTIAL = all executed checks passed but at least one criterion of the guide was not checkable (see reason).</p>
<h2>1. Ringkasan eksekusi</h2><div class="tiles"><div class="tile"><b>${r.totals.TOTAL}</b><span>TOTAL</span></div>${statusCells}</div>
${table(['Project', ...EXECUTION_STATUSES], Object.entries(r.byProject).map(([p, c]) => [p, ...EXECUTION_STATUSES.map((s) => c[s])]))}
<h2>2. Environment</h2>${table(['Key', 'Value'], Object.entries(r.meta.environment))}
<h2>3. Migration reconciliation</h2>
<p class="muted">DOCUMENT_ONLY = angka dari dokumen panduan, belum diverifikasi framework.</p>
${table(
  ['Entity', 'Legacy', 'V2 (dokumen)', 'Selisih', 'Status (angka dokumen)', 'Approved excl.', 'Documented, unapproved', 'Evidence', 'V2 terukur', 'Pengukuran', 'Catatan'],
  r.reconciliation.map((x) => [x.entity, x.legacy, x.v2, x.difference, x.status, x.approvedExcluded, x.documentedUnapproved, x.evidenceLevel, x.measuredV2 ?? '-', x.measurementStatus, [...x.notes, x.measurementNote].filter(Boolean).join(' ')]),
)}
<h2>4. Test case detail</h2>
${table(
  ['ID', 'Title', 'Project', 'Status', 'Reason', 'Module', 'Layers', 'Roles', 'Evidence', 'Guard blocked'],
  r.tests.map((t) => [t.id, t.title, t.project, t.status, t.reason ?? (t.errors[0] ?? ''), t.module ?? '', (t.layers ?? []).join(','), (t.roles ?? []).join(','), t.evidence.map((e) => e.path).join('\n'), (t.guardBlocked ?? []).length]),
)}
<h2>5. Temuan (format panduan §5)</h2>
<p class="muted">ID tetap antar run (docs/findings-registry.json). Tingkat bertanda "(usulan)" belum disetujui.</p>
${findingsTable(r.findings)}
<h2>6. Rekomendasi tiket developer</h2>
${table(['ID', 'Title', 'Current condition', 'Expected', 'Reference', 'Priority', 'Notes'], r.ticketRecommendations.map((f) => [f.id, f.title, f.actual ?? '', f.expected ?? '', f.references.join(', '), severityLabel(f), f.notes ?? '']))}
<h2>7. Klarifikasi BA/PO</h2>
${table(['ID', 'Classification', 'Topic', 'References', 'Notes'], r.clarifications.map((f) => [f.id, f.classification, f.title, f.references.join(', '), f.notes ?? '']))}
<h2>8. Environment & data blocker</h2>
${table(['Blocker', 'Affected'], r.blockers.map((b) => [b.reason, `${b.references.length}: ${b.references.join(', ')}`]))}
<h2>9. Dokumen: hal yang tidak dimigrasi (§4)</h2>
${table(['Item', 'Angka'], DOCUMENTED_NON_MIGRATED.map((d) => [d.item, d.figure ?? '-']))}
</body></html>`;
  const file = path.join(dir, 'phbid-report.html');
  fs.writeFileSync(file, html);
  return file;
}

function sheet(wb: ExcelJS.Workbook, name: string, columns: Array<[string, number]>, rows: unknown[][]): void {
  const ws = wb.addWorksheet(name);
  ws.columns = columns.map(([header, width]) => ({ header, width }));
  for (const row of rows) ws.addRow(row.map((c) => (typeof c === 'number' ? c : redactString(String(c ?? '')))));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.eachRow((row) => (row.alignment = { vertical: 'top', wrapText: true }));
}

export async function writeExcel(report: RunReport, dir: string): Promise<string> {
  const r = redact(report);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'phbidv2-qa';
  wb.created = new Date(r.meta.generatedAt);

  sheet(wb, 'Summary', [['Metric', 30], ['Value', 60]], [
    ['Generated at', r.meta.generatedAt],
    ['Playwright', r.meta.playwrightVersion],
    ['Read-only policy', r.meta.readOnlyPolicy],
    ['TOTAL', r.totals.TOTAL],
    ...EXECUTION_STATUSES.map((s) => [s, r.totals[s]]),
    ...Object.entries(r.meta.environment).map(([k, v]) => [`env: ${k}`, v]),
  ]);
  sheet(
    wb,
    'Test Cases',
    [['ID', 12], ['Title', 50], ['Project', 14], ['Status', 24], ['Reason', 60], ['Module', 30], ['Layers', 12], ['Roles', 24], ['Evidence', 50], ['Duration ms', 12]],
    r.tests.map((t) => [t.id, t.title, t.project, t.status, t.reason ?? t.errors.join(' | '), t.module ?? '', (t.layers ?? []).join(','), (t.roles ?? []).join(','), t.evidence.map((e) => e.path).join('\n'), t.durationMs]),
  );
  sheet(
    wb,
    'Scenario Baseline',
    [['ID', 8], ['No', 5], ['Section', 22], ['Name', 40], ['Module', 28], ['Steps (dokumen)', 50], ['Expected (dokumen)', 50], ['Roles', 22], ['Role stated in doc', 10], ['Preconditions', 50], ['Data requirement', 50], ['Layers', 12], ['Read-only', 18], ['Read-only notes', 50], ['Feasibility', 22], ['Implemented', 10], ['Open questions', 60]],
    REHEARSAL_SCENARIOS.map((s) => [s.id, s.docNo, s.section, s.name, s.module, s.steps, s.expectedResult, s.roles.join(','), s.roleStatedInDocument ? 'yes' : 'no', s.preconditions.join('\n'), s.dataRequirement.join('\n'), s.layers.join(','), s.readOnly, s.readOnlyNotes, s.automationFeasibility, s.implemented ? 'yes' : 'no', s.openQuestions.join('\n')]),
  );
  sheet(
    wb,
    'Migration Reconciliation',
    [['Entity', 16], ['Legacy', 10], ['V2 (doc)', 10], ['Difference', 10], ['Status', 26], ['Approved excl.', 12], ['Documented unapproved', 14], ['Unexplained', 12], ['Evidence level', 16], ['Measured V2', 12], ['Measurement', 14], ['Source', 40], ['Notes', 80]],
    r.reconciliation.map((x) => [x.entity, x.legacy ?? '-', x.v2 ?? '-', x.difference ?? '-', x.status, x.approvedExcluded, x.documentedUnapproved, x.unexplained ?? '-', x.evidenceLevel, x.measuredV2 ?? '-', x.measurementStatus, x.sourceRef, [...x.notes, x.measurementNote].filter(Boolean).join('\n')]),
  );
  sheet(
    wb,
    'Findings',
    [['ID', 9], ['Nomor uji', 14], ['Temuan', 50], ['Akun dan organisasi', 28], ['Langkah', 50], ['Diharapkan', 45], ['Aktual', 50], ['Tingkat', 14], ['Status tingkat', 12], ['Alasan tingkat', 40], ['Bukti', 50], ['Klasifikasi', 28], ['Sumber', 10], ['Kemunculan', 10], ['Catatan', 40]],
    r.findings.map((f) => [f.id, testNumbers(f.references), f.title, f.account ?? '-', f.steps ?? '-', f.expected ?? '-', f.actual ?? '-', f.severity ?? 'belum ditetapkan', f.severity ? (f.severityStatus ?? 'DISETUJUI') : '', f.severityEvidence ?? '', evidenceText(f), f.classification, f.source, f.occurrences, f.notes ?? '']),
  );
  sheet(
    wb,
    'Ticket Recommendations',
    [['ID', 9], ['Title', 50], ['Current Condition / Actual', 60], ['Expected Result', 60], ['Reference', 24], ['Priority', 20], ['Notes', 50]],
    r.ticketRecommendations.map((f) => [f.id, f.title, f.actual ?? '', f.expected ?? '', f.references.join(', '), severityLabel(f), [f.classification === 'LIKELY_BUG' ? 'LIKELY – needs developer confirmation' : '', f.notes ?? ''].filter(Boolean).join(' | ')]),
  );
  sheet(wb, 'BA-PO Clarification', [['ID', 9], ['Classification', 30], ['Topic', 70], ['References', 24], ['Notes', 60]], r.clarifications.map((f) => [f.id, f.classification, f.title, f.references.join(', '), f.notes ?? '']));
  sheet(wb, 'Blockers', [['Blocker', 90], ['Count', 8], ['Affected', 70]], r.blockers.map((b) => [b.reason, b.references.length, b.references.join(', ')]));
  sheet(wb, 'Not Migrated (doc §4)', [['Item', 80], ['Figure', 12]], DOCUMENTED_NON_MIGRATED.map((d) => [d.item, d.figure ?? '-']));

  const file = path.join(dir, 'phbid-results.xlsx');
  await wb.xlsx.writeFile(file);
  return file;
}
