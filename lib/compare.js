#!/usr/bin/env node
// Compare a baseline run summary with a candidate run summary. Node stdlib only, no imports from this repo,
// so it can be copied anywhere on its own.
//
//   node compare.js <baseline-summary.json> <candidate-summary.json> [--allow-dataset-change] [--out report.md]
//
// Cases match by id. A case "passed" in a run when it passed in more than half of that run's repeats.
// Regression: passed in the baseline and failed in EVERY candidate repeat. These set exit code 1.
// Unstable: passed in the baseline, failed in some (not all) candidate repeats. Listed, not counted.
// Fixed: failed in the baseline, passed in the candidate. Still failing: failed in both.
// New / removed / changed cases (same id, different content) are listed separately and never counted as regressions.
// Different dataset versions (hash) are refused with exit code 2 unless --allow-dataset-change is given.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const passed = (c) => c.passes * 2 > c.runs;

export function compareSummaries(base, cand, { allowDatasetChange = false } = {}) {
  const warnings = [];
  const datasetChanged = base.dataset?.sha256 !== cand.dataset?.sha256;
  if (datasetChanged) {
    const msg = `dataset changed: baseline ${short(base.dataset?.sha256)} (${base.dataset?.cases} cases), candidate ${short(cand.dataset?.sha256)} (${cand.dataset?.cases} cases)`;
    if (!allowDatasetChange) return { refused: `${msg}. Rerun the baseline on the same dataset, or pass --allow-dataset-change to compare only the cases both runs share.` };
    warnings.push(`${msg}; only cases present and unchanged in both are compared`);
  }
  if (judgeName(base) !== judgeName(cand)) warnings.push(`judge changed: ${judgeName(base)} -> ${judgeName(cand)}; judged scores are not directly comparable`);
  const rb = JSON.stringify(sortObj(base.rubrics ?? {})), rc = JSON.stringify(sortObj(cand.rubrics ?? {}));
  if (rb !== rc) warnings.push('rubric files changed (different hashes); judged scores are not directly comparable');

  const regressions = [], unstable = [], fixed = [], stillFailing = [], added = [], removed = [], changed = [];
  for (const [id, c] of Object.entries(cand.cases)) {
    const b = base.cases[id];
    if (!b) { added.push(id); continue; }
    if (b.hash && c.hash && b.hash !== c.hash) { changed.push(id); continue; }
    const row = { id, baseline: `${b.passes}/${b.runs}`, candidate: `${c.passes}/${c.runs}`, failedChecks: Object.keys(c.failedChecks ?? {}) };
    if (passed(b) && c.passes === 0) regressions.push(row);
    else if (passed(b) && c.passes < c.runs) unstable.push(row);
    else if (!passed(b) && passed(c)) fixed.push({ ...row, failedChecks: Object.keys(b.failedChecks ?? {}) });
    else if (!passed(b)) stillFailing.push(row);
  }
  for (const id of Object.keys(base.cases)) if (!cand.cases[id]) removed.push(id);
  return { warnings, regressions, unstable, fixed, stillFailing, added, removed, changed, datasetChanged };
}

export function renderReport(base, cand, result) {
  const L = [];
  const bl = base.label ?? 'baseline', cl = cand.label ?? 'candidate';
  L.push(`# ${bl} vs ${cl}`, '');
  for (const w of result.warnings) L.push(`> WARNING: ${w}`);
  if (result.warnings.length) L.push('');
  L.push(`| | ${bl} | ${cl} | change |`, '|---|---|---|---|');
  const t = (s) => s.totals;
  const row = (name, b, c, fmt, delta) => L.push(`| ${name} | ${fmt(b)} | ${fmt(c)} | ${delta ?? ''} |`);
  const spread = (s) => {
    const r = t(s).passRateByRepeat ?? [];
    return r.length > 1 ? ` (${pct(Math.min(...r))}-${pct(Math.max(...r))})` : '';
  };
  L.push(`| pass rate, all runs | ${pct(t(base).passRate)}${spread(base)} | ${pct(t(cand).passRate)}${spread(cand)} | ${pts(t(base).passRate, t(cand).passRate)} |`);
  const tags = [...new Set([...Object.keys(base.byTag ?? {}), ...Object.keys(cand.byTag ?? {})])].sort();
  for (const tag of tags) {
    const b = base.byTag?.[tag], c = cand.byTag?.[tag];
    row(`tag: ${tag} (n=${c?.cases ?? b?.cases})`, b?.passRate, c?.passRate, pct, pts(b?.passRate, c?.passRate));
  }
  for (const k of [...new Set([...Object.keys(base.namedScores ?? {}), ...Object.keys(cand.namedScores ?? {})])].sort())
    row(`score: ${k}`, base.namedScores?.[k], cand.namedScores?.[k], num, diff(base.namedScores?.[k], cand.namedScores?.[k], 3));
  row('latency mean', t(base).latencyMs?.mean, t(cand).latencyMs?.mean, ms, diff(t(base).latencyMs?.mean, t(cand).latencyMs?.mean, 0, ' ms'));
  row('latency p95', t(base).latencyMs?.p95, t(cand).latencyMs?.p95, ms, diff(t(base).latencyMs?.p95, t(cand).latencyMs?.p95, 0, ' ms'));
  const tok = (s) => { const x = t(s).tokensPerRun; return x?.sutIn == null ? 'n/a' : `${x.sutIn} / ${x.sutOut}`; };
  L.push(`| system tokens in / out per case | ${tok(base)} | ${tok(cand)} | |`);
  const jtok = (s) => { const x = t(s).tokensPerRun; return x ? `${x.judgeIn} / ${x.judgeOut}` : 'n/a'; };
  L.push(`| judge tokens in / out per case | ${jtok(base)} | ${jtok(cand)} | |`);
  row('cost per case (system + judge)', t(base).costUsd?.perRun, t(cand).costUsd?.perRun, usd, ratio(t(base).costUsd?.perRun, t(cand).costUsd?.perRun));
  row('run cost (all cases x repeats)', t(base).costUsd?.total, t(cand).costUsd?.total, usd);
  L.push(`| cases x repeats | ${t(base).cases} x ${base.runner?.repeat ?? '?'} | ${t(cand).cases} x ${cand.runner?.repeat ?? '?'} | |`);
  L.push('');
  L.push(`Baseline: model ${base.sut?.model ?? '?'}, ${params(base)}, git ${short(base.git?.sha)}${base.git?.dirty ? ' (dirty)' : ''}. ` +
    `Candidate: model ${cand.sut?.model ?? '?'}, ${params(cand)}, git ${short(cand.git?.sha)}${cand.git?.dirty ? ' (dirty)' : ''}. ` +
    `Judge: ${judgeName(cand)}. Dataset ${short(cand.dataset?.sha256)}.`, '');
  const list = (title, rows, fmt) => {
    L.push(`## ${title}: ${rows.length}`, '');
    for (const r of rows) L.push(`- ${fmt(r)}`);
    if (rows.length) L.push('');
  };
  const why = (r) => (r.failedChecks.length ? `; failing: ${r.failedChecks.join(', ')}` : '');
  list('Regressions (passed in baseline, failed every candidate run)', result.regressions, (r) => `${r.id}: ${r.baseline} -> ${r.candidate}${why(r)}`);
  list('Unstable (passed in baseline, failed some candidate runs)', result.unstable, (r) => `${r.id}: ${r.baseline} -> ${r.candidate}${why(r)}`);
  list('Fixed (failed in baseline, passes now)', result.fixed, (r) => `${r.id}: ${r.baseline} -> ${r.candidate}${r.failedChecks.length ? `; was failing: ${r.failedChecks.join(', ')}` : ''}`);
  list('Still failing (failed in both)', result.stillFailing, (r) => `${r.id}: ${r.baseline} -> ${r.candidate}${why(r)}`);
  if (result.added.length || result.removed.length || result.changed.length) {
    list('New cases, in candidate only (not compared)', result.added, (id) => id);
    list('Removed cases, in baseline only (not compared)', result.removed, (id) => id);
    list('Changed cases, same id (not compared)', result.changed, (id) => id);
  }
  return L.join('\n');
}

const short = (s) => (s ? String(s).slice(0, 12) : '?');
const pct = (n) => (n == null ? 'n/a' : `${(n * 100).toFixed(1)}%`);
const pts = (a, b) => (a == null || b == null ? '' : `${b - a >= 0 ? '+' : ''}${((b - a) * 100).toFixed(1)} pts`);
const num = (n) => (n == null ? 'n/a' : n.toFixed(3));
const ms = (n) => (n == null ? 'n/a' : `${Math.round(n)} ms`);
const usd = (n) => (n == null ? 'n/a' : `$${n.toFixed(n < 0.01 ? 6 : 4)}`);
const diff = (a, b, d, unit = '') => (a == null || b == null ? '' : `${b - a >= 0 ? '+' : ''}${(b - a).toFixed(d)}${unit}`);
const ratio = (a, b) => (a && b ? `x${(b / a).toFixed(2)}` : '');
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
// A judge provider is an id string or {id, config} (e.g. an Azure deployment with its endpoint and api-version).
const canonical = (v) =>
  Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
  : JSON.stringify(v);
const judgeName = (s) => {
  const p = s.judge?.provider;
  return p == null ? 'none' : typeof p === 'string' ? p : canonical(p);
};
// Parameters from eval-kit.json / --param, plus what the system reported about itself (e.g. its prompt version).
const params = (s) => {
  const reported = Object.entries(s.sut?.reported ?? {}).filter(([k]) => k !== 'model').map(([k, v]) => [k, v.join('|')]);
  return [...Object.entries(s.sut?.parameters ?? {}), ...reported].map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' ') || 'no parameters';
};

export function main(argv = process.argv.slice(2)) {
  const files = argv.filter((a) => !a.startsWith('--'));
  const outIdx = argv.indexOf('--out');
  const out = outIdx >= 0 ? argv[outIdx + 1] : null;
  const positional = files.filter((f) => f !== out);
  if (positional.length !== 2) {
    console.error('usage: compare <baseline-summary.json> <candidate-summary.json> [--allow-dataset-change] [--out report.md]');
    return 2;
  }
  const [base, cand] = positional.map((f) => JSON.parse(readFileSync(f, 'utf8')));
  for (const [f, s] of [[positional[0], base], [positional[1], cand]])
    if (!s.cases || !s.totals) { console.error(`${f} is not an eval-kit run summary`); return 2; }
  const result = compareSummaries(base, cand, { allowDatasetChange: argv.includes('--allow-dataset-change') });
  if (result.refused) { console.error(`Refusing to compare: ${result.refused}`); return 2; }
  const report = renderReport(base, cand, result);
  console.log(report);
  if (out) writeFileSync(out, `${report}\n`);
  return result.regressions.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
