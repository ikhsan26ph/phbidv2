import fs from 'node:fs';
import path from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import { ANN, ATT } from './annotations';
import { buildReport, type ReconciliationRow, type TestRecord, type EvidenceRef } from './report-model';
import { writeExcel, writeHtml, writeJson } from './writers';
import type { Finding, FindingRegistry } from './findings';
import type { ExecutionStatus } from '../scenarios/types';
import { describeEnvironment } from '../config/env';
import { redactString } from '../safety/redact';

const ANSI = /\x1b\[[0-9;]*m/g;

/** Stable QC ids and reviewed guide-§5 fields (steps, severity proposals). Versioned with the docs; no secrets. */
const REGISTRY_FILE = path.resolve(process.env.PHBID_FINDINGS_REGISTRY ?? 'docs/findings-registry.json');
const ROLE_LABEL: Record<string, string> = { platform_admin: 'admin platform', shipper_a: 'shipper', shipper_b: 'shipper B', transporter: 'transporter' };

function loadRegistry(): FindingRegistry {
  try {
    return JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8')) as FindingRegistry;
  } catch {
    return { nextId: 1, entries: {} };
  }
}

function parseJson<T>(s: string | undefined): T | undefined {
  if (!s) return undefined;
  try {
    return JSON.parse(s) as T;
  } catch {
    return undefined;
  }
}

function mapPlaywrightStatus(s: TestResult['status']): ExecutionStatus {
  if (s === 'passed') return 'PASSED';
  if (s === 'skipped') return 'NOT_EXECUTED';
  return 'FAILED';
}

interface Options {
  outputDir?: string;
}

export default class PhbidReporter implements Reporter {
  private readonly records = new Map<string, TestRecord>();
  private readonly recon: ReconciliationRow[] = [];
  private startedAt = new Date();
  private readonly outRoot: string;

  constructor(opts: Options = {}) {
    this.outRoot = path.resolve(opts.outputDir ?? 'reports/phbid');
  }

  onBegin(_config: FullConfig, _suite: Suite): void {
    this.startedAt = new Date();
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const ann = test.annotations;
    const idAnn = ann.find((a) => a.type === ANN.id)?.description;
    const statusAnns = ann.filter((a) => a.type === ANN.status);
    const declared = parseJson<{ status: ExecutionStatus; reason?: string }>(statusAnns[statusAnns.length - 1]?.description);
    const meta = parseJson<{ module?: string; layers?: string[]; roles?: string[] }>(ann.find((a) => a.type === ANN.meta)?.description) ?? {};
    const findings = ann
      .filter((a) => a.type === ANN.finding)
      .map((a) => parseJson<Finding>(a.description))
      .filter((f): f is Finding => Boolean(f));
    const accounts = [
      ...new Set(
        ann
          .filter((a) => a.type === ANN.account)
          .map((a) => parseJson<{ role: string; organization: string | null }>(a.description))
          .filter((a): a is { role: string; organization: string | null } => Boolean(a))
          .map((a) => `${ROLE_LABEL[a.role] ?? a.role} – ${a.organization ?? 'organisasi tidak terbaca'}`),
      ),
    ];
    if (accounts.length) for (const f of findings) f.account ??= accounts.join('; ');

    const pwStatus = mapPlaywrightStatus(result.status);
    let status: ExecutionStatus;
    let reason = declared?.reason;
    if (pwStatus === 'FAILED') {
      status = 'FAILED'; // a real failure always wins over any declared status
    } else if (declared) {
      status = declared.status;
      if ((status === 'PASSED' || status === 'PARTIAL') && pwStatus !== 'PASSED') status = 'NOT_EXECUTED';
    } else {
      status = pwStatus;
      if (pwStatus === 'NOT_EXECUTED') reason = ann.find((a) => a.type === 'skip')?.description ?? reason;
    }

    const evidence: EvidenceRef[] = [];
    let guardSummary: Record<string, number> | undefined;
    let guardBlocked: TestRecord['guardBlocked'];
    for (const a of result.attachments) {
      if (a.name.startsWith(ATT.evidencePrefix) && a.path) evidence.push({ name: a.name.slice(ATT.evidencePrefix.length), path: a.path });
      if (a.name === 'screenshot' && a.path) evidence.push({ name: 'failure-screenshot', path: a.path });
      if (a.name === ATT.reconciliation && a.body) {
        const rows = parseJson<ReconciliationRow[]>(a.body.toString('utf8'));
        if (rows) this.recon.push(...rows);
      }
      if (a.name === ATT.guardLog && a.body) {
        const g = parseJson<{ summary: Record<string, number>; blocked: Array<{ method: string; url: string; category: string }> }>(a.body.toString('utf8'));
        guardSummary = g?.summary;
        guardBlocked = g?.blocked;
      }
    }

    const file = path.relative(process.cwd(), test.location.file);
    const id = idAnn ?? test.title.split(' ')[0];
    this.records.set(test.id, {
      id,
      title: test.title,
      project: test.parent.project()?.name ?? '',
      file,
      status,
      playwrightStatus: result.status,
      reason: reason ? redactString(reason) : undefined,
      durationMs: result.duration,
      module: meta.module,
      layers: meta.layers,
      roles: meta.roles,
      evidence,
      findings,
      errors: result.errors.map((e) => redactString((e.message ?? String(e.value ?? '')).replace(ANSI, '')).slice(0, 2000)),
      guardSummary,
      guardBlocked,
    });
  }

  async onEnd(_result: FullResult): Promise<void> {
    if (this.records.size === 0) return; // e.g. `playwright test --list`: nothing executed, no report
    const ts = this.startedAt.toISOString().replace(/[:.]/g, '-');
    const runDir = path.join(this.outRoot, `run-${ts}`);
    const evDir = path.join(runDir, 'evidence');
    fs.mkdirSync(evDir, { recursive: true });

    // Copy evidence out of test-results/ (which Playwright wipes on each run).
    const tests = [...this.records.values()].map((t) => ({
      ...t,
      evidence: t.evidence.map((e) => {
        if (!fs.existsSync(e.path)) return e;
        const target = path.join(evDir, `${t.id}-${path.basename(e.path)}`.replace(/[^A-Za-z0-9._-]/g, '_'));
        fs.copyFileSync(e.path, target);
        return { name: e.name, path: path.relative(runDir, target) };
      }),
    }));
    // Guide §5 "Bukti": a finding without its own evidence list links the screenshots of the test that raised it.
    for (const t of tests) for (const f of t.findings) if (!f.evidence?.length && t.evidence.length) f.evidence = t.evidence.map((e) => e.path);

    const hasFindings = tests.some((t) => t.findings.length > 0);
    const registry = hasFindings ? loadRegistry() : undefined;
    const registryBefore = JSON.stringify(registry);

    const pwVersion = (() => {
      try {
        return require('@playwright/test/package.json').version as string;
      } catch {
        return 'unknown';
      }
    })();

    const report = buildReport({
      tests,
      reconciliation: this.recon,
      environment: describeEnvironment(),
      startedAt: this.startedAt.toISOString(),
      durationMs: Date.now() - this.startedAt.getTime(),
      playwrightVersion: pwVersion,
      registry,
    });
    if (registry && JSON.stringify(registry) !== registryBefore) fs.writeFileSync(REGISTRY_FILE, JSON.stringify(registry, null, 2) + '\n');

    writeJson(report, runDir);
    writeHtml(report, runDir);
    await writeExcel(report, runDir);

    // `latest` mirrors the last rehearsal/migration run; unit-, discovery- or connectivity-only runs must not replace it.
    const updatesLatest = tests.some((t) => ['rehearsal', 'migration', 'legacy'].includes(t.project));
    const latest = path.join(this.outRoot, 'latest');
    if (updatesLatest) {
      fs.rmSync(latest, { recursive: true, force: true }); // only our own generated output folder
      fs.cpSync(runDir, latest, { recursive: true });
    }

    const t = report.totals;
    console.log(
      `\n[phbid-reporter] TOTAL=${t.TOTAL} PASSED=${t.PASSED} PARTIAL=${t.PARTIAL} FAILED=${t.FAILED} BLOCKED=${t.BLOCKED} NOT_EXECUTED=${t.NOT_EXECUTED} NOT_EXECUTED_READ_ONLY=${t.NOT_EXECUTED_READ_ONLY}` +
        `\n[phbid-reporter] report: ${path.relative(process.cwd(), runDir)}/ (phbid-report.html, phbid-results.json, phbid-results.xlsx)`,
    );
  }

  printsToStdio(): boolean {
    return false;
  }
}
