// estimate / run / summarize for one eval suite (a folder with eval-kit.json).
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadSuite, toPromptfooTests } from './suite.js';
import { summarize } from './summarize.js';
import { gitInfo, usd, pct } from './util.js';

// promptfoo 0.127+ needs Node >= 24.15 (or 22.22.2); 0.126.0 runs on any Node >= 22.22.
export const PROMPTFOO_VERSION = '0.126.0';

// Measured per-run tokens from the newest summary of this suite, if any.
function lastSummary(suite) {
  const dir = join(suite.dir, 'summaries');
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => join(dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const f of files) {
    const s = JSON.parse(readFileSync(f, 'utf8'));
    if (s.totals?.tokensPerRun?.sutIn != null) return { file: f, summary: s };
  }
  return null;
}

export function estimate(suite, { repeat = suite.repeat, cases = suite.cases.length } = {}) {
  const { sut = {}, judge = {} } = suite.config;
  const judged = suite.cases.slice(0, cases).filter((c) => c.criteria !== undefined).length;
  const runs = cases * repeat;
  const price = (p, i, o) => (p ? (i * p.input + o * p.output) / 1e6 : null);
  const last = lastSummary(suite);
  let sutCost, judgeCost, basis;
  if (typeof sut.estCostPerCaseUsd === 'number') {
    // Systems not billed per token (retrievers, flat-priced APIs) give a per-call cost instead.
    sutCost = sut.estCostPerCaseUsd * runs;
    judgeCost = judged === 0 ? 0 : judge.estTokensPerCase ? price(judge.pricePerMTok, judge.estTokensPerCase.input, judge.estTokensPerCase.output) * judged * repeat : null;
    basis = 'estCostPerCaseUsd in eval-kit.json';
  } else if (last) {
    const t = last.summary.totals.tokensPerRun;
    sutCost = price(sut.pricePerMTok, t.sutIn, t.sutOut);
    judgeCost = price(judge.pricePerMTok, t.judgeIn, t.judgeOut);
    sutCost = sutCost == null ? null : sutCost * runs;
    judgeCost = judgeCost == null ? null : judgeCost * runs;
    basis = `measured tokens from ${last.file.replace(/\\/g, '/').split('/').slice(-2).join('/')}`;
  } else {
    const st = sut.estTokensPerCase, jt = judge.estTokensPerCase;
    sutCost = st ? price(sut.pricePerMTok, st.input, st.output) * runs : null;
    judgeCost = judged === 0 ? 0 : jt ? price(judge.pricePerMTok, jt.input, jt.output) * judged * repeat : null;
    basis = 'estTokensPerCase in eval-kit.json';
  }
  const total = sutCost == null || judgeCost == null ? null : sutCost + judgeCost;
  return { cases, judged, repeat, runs, sutCost, judgeCost, total, basis, max: suite.config.maxCostUsd ?? 5 };
}

export function printEstimate(e) {
  console.log(`Estimate: ${e.cases} cases x ${e.repeat} repeats = ${e.runs} system calls, ${e.judged * e.repeat} judge calls (${e.basis})`);
  console.log(`  system ${usd(e.sutCost)} + judge ${usd(e.judgeCost)} = ${usd(e.total)} (limit ${usd(e.max)}, maxCostUsd in eval-kit.json)`);
  if (e.total == null) console.log('  Cost unknown: set sut/judge pricePerMTok and estTokensPerCase in eval-kit.json.');
}

export function runSuite(suite, args) {
  const label = String(args.label ?? new Date().toISOString().replace(/[:.]/g, '-'));
  if (!/^[\w.-]+$/.test(label)) throw new Error('--label may only contain letters, digits, ".", "_" and "-"');
  const repeat = Number(args.repeat ?? suite.repeat);
  const firstN = args['first-n'] ? Number(args['first-n']) : null;
  const est = estimate(suite, { repeat, cases: firstN ? Math.min(firstN, suite.cases.length) : suite.cases.length });
  printEstimate(est);
  if ((est.total == null || est.total > est.max) && !args.yes) {
    console.error(est.total == null ? 'Refusing to run with an unknown cost; pass --yes to run anyway.' : `Estimate is over the limit; pass --yes to run anyway.`);
    return 3;
  }

  const outDir = join(suite.dir, 'results', label);
  mkdirSync(outDir, { recursive: true });
  const testsPath = join(outDir, 'tests.json');
  const outPath = join(outDir, 'promptfoo.json');
  writeFileSync(testsPath, JSON.stringify(toPromptfooTests(suite), null, 2));
  const q = (s) => `"${s}"`;
  const cmd = [
    'npx', '-y', `promptfoo@${PROMPTFOO_VERSION}`, 'eval',
    '-c', q(suite.promptfooConfigPath), '-t', q(testsPath), '-o', q(outPath),
    '--repeat', String(repeat), '--no-cache', '--no-write', '--no-share', '--no-table', '--no-progress-bar',
    ...(args.concurrency ? ['--max-concurrency', String(Number(args.concurrency))] : []),
    ...(firstN ? ['--filter-first-n', String(firstN)] : []),
  ].join(' ');
  console.log(`\n$ ${cmd}\n`);
  const startedAt = new Date().toISOString();
  spawnSync(cmd, {
    cwd: suite.dir,
    shell: true,
    stdio: 'inherit',
    env: {
      ...process.env,
      PROMPTFOO_DISABLE_TELEMETRY: '1',
      PROMPTFOO_DISABLE_UPDATE: '1',
      PROMPTFOO_DISABLE_SHARING: '1',
      // Assertions run one at a time in listed order: deterministic checks first, the judge last.
      PROMPTFOO_ASSERTIONS_MAX_CONCURRENCY: '1',
      // Short-circuiting would skip the judge after a failed check, but it turns the failure into an ERROR result
      // and drops the per-check detail the summary needs; keep it off.
      PROMPTFOO_SHORT_CIRCUIT_TEST_FAILURES: 'false',
      // promptfoo's own logs and database stay inside the gitignored results folder.
      PROMPTFOO_CONFIG_DIR: join(suite.dir, 'results', '.promptfoo'),
    },
  });
  if (!existsSync(outPath) || statSync(outPath).mtime.toISOString() < startedAt) {
    console.error(`promptfoo did not write ${outPath}; see its output above.`);
    return 2;
  }
  return writeSummary(suite, outPath, { label, repeat, params: args.param ?? {} });
}

export function writeSummary(suite, promptfooPath, { label, repeat, params }) {
  const pf = JSON.parse(readFileSync(promptfooPath, 'utf8'));
  const summary = summarize(pf, {
    label,
    config: suite.config,
    cases: suite.cases,
    dataset: suite.dataset,
    rubrics: suite.rubrics,
    git: gitInfo(suite.dir),
    params,
    repeat,
    promptfooVersion: PROMPTFOO_VERSION,
  });
  mkdirSync(join(suite.dir, 'summaries'), { recursive: true });
  const summaryPath = join(suite.dir, 'summaries', `${label}.json`);
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  printRun(summary);
  console.log(`\nFull results (with outputs, not committed): ${promptfooPath}\nSummary (safe to commit): ${summaryPath}`);
  return 0;
}

export function printRun(s) {
  const t = s.totals;
  const r = t.passRateByRepeat;
  console.log(`\n${s.label}: ${t.passes}/${t.runs} runs passed (${pct(t.passRate)}${r.length > 1 ? `, per repeat ${r.map(pct).join(' / ')}` : ''})${t.errors ? `, ${t.errors} errors` : ''}`);
  for (const [tag, b] of Object.entries(s.byTag).sort()) console.log(`  ${tag.padEnd(18)} ${pct(b.passRate).padStart(6)}  (${b.cases} cases)`);
  for (const [k, v] of Object.entries(s.namedScores)) console.log(`  score ${k}: ${v.toFixed(3)}`);
  console.log(`  latency mean ${t.latencyMs.mean} ms, p95 ${t.latencyMs.p95} ms`);
  const tk = t.tokensPerRun;
  console.log(`  tokens per case: system ${tk.sutIn ?? 'n/a'} in / ${tk.sutOut ?? 'n/a'} out, judge ${tk.judgeIn} in / ${tk.judgeOut} out`);
  console.log(`  actual cost: system ${usd(t.costUsd.sut)} + judge ${usd(t.costUsd.judge)} = ${usd(t.costUsd.total)} (${usd(t.costUsd.perRun)} per case)`);
  const failing = Object.entries(s.cases).filter(([, c]) => c.passes < c.runs);
  if (failing.length) {
    console.log('  failing cases:');
    for (const [id, c] of failing) console.log(`    ${id}: ${c.passes}/${c.runs} passed; ${Object.entries(c.failedChecks).map(([k, n]) => `${k} x${n}`).join(', ')}`);
  }
}
