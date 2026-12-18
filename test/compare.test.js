import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareSummaries, renderReport, main } from '../lib/compare.js';

// A minimal run summary: cases maps id -> [passes, runs] (optionally with a content hash).
const summary = (cases, { dataset = 'd1', judge = 'judge-a', rubrics = { 'r.md': 'h1' } } = {}) => ({
  label: 'run',
  dataset: { sha256: dataset, cases: Object.keys(cases).length },
  judge: { provider: judge },
  rubrics,
  runner: { repeat: 3 },
  totals: { passRate: 0.5, passRateByRepeat: [0.5], latencyMs: { mean: 1, p95: 1 }, tokensPerRun: null, costUsd: {} },
  byTag: {},
  cases: Object.fromEntries(Object.entries(cases).map(([id, [passes, runs, hash = `h-${id}`]]) => [id, { passes, runs, hash, tags: [], failedChecks: passes < runs ? { judge: runs - passes } : {} }])),
});

test('a regression is a baseline pass that fails every candidate repeat', () => {
  const r = compareSummaries(summary({ a: [3, 3], b: [2, 3], c: [3, 3] }), summary({ a: [0, 3], b: [0, 3], c: [1, 3] }));
  assert.deepEqual(r.regressions.map((x) => x.id), ['a', 'b']);
  assert.deepEqual(r.unstable.map((x) => x.id), ['c']);
  assert.deepEqual(r.regressions[0].failedChecks, ['judge']);
});

test('a baseline case that passed only in a minority of repeats does not count as passed', () => {
  const r = compareSummaries(summary({ a: [1, 3] }), summary({ a: [0, 3] }));
  assert.equal(r.regressions.length, 0);
  assert.deepEqual(r.stillFailing.map((x) => x.id), ['a']);
});

test('fixed cases are listed and are not regressions', () => {
  const r = compareSummaries(summary({ a: [0, 3] }), summary({ a: [3, 3] }));
  assert.deepEqual(r.fixed.map((x) => x.id), ['a']);
  assert.equal(r.regressions.length, 0);
});

test('different dataset versions are refused by default', () => {
  const r = compareSummaries(summary({ a: [3, 3] }), summary({ a: [0, 3] }, { dataset: 'd2' }));
  assert.match(r.refused, /dataset changed/);
});

test('with --allow-dataset-change, new, removed and edited cases are listed but never regressions', () => {
  const base = summary({ kept: [3, 3], gone: [3, 3], edited: [3, 3, 'old'] });
  const cand = summary({ kept: [0, 3], added: [0, 3], edited: [0, 3, 'new'] }, { dataset: 'd2' });
  const r = compareSummaries(base, cand, { allowDatasetChange: true });
  assert.deepEqual(r.regressions.map((x) => x.id), ['kept']);
  assert.deepEqual(r.added, ['added']);
  assert.deepEqual(r.removed, ['gone']);
  assert.deepEqual(r.changed, ['edited']);
  assert.match(r.warnings[0], /dataset changed/);
  assert.match(renderReport(base, cand, r), /WARNING: dataset changed/);
});

test('a judge or rubric change is flagged', () => {
  const r = compareSummaries(summary({ a: [3, 3] }), summary({ a: [3, 3] }, { judge: 'judge-b', rubrics: { 'r.md': 'h2' } }));
  assert.equal(r.warnings.length, 2);
});

test('a judge given as {id, config} (Azure) is flagged only when it differs', () => {
  const azure = (apiVersion) => ({ id: 'azure:chat:judge', config: { apiHost: 'contoso.openai.azure.com', apiVersion } });
  const base = summary({ a: [3, 3] }, { judge: azure('2024-10-21') });
  assert.deepEqual(compareSummaries(base, summary({ a: [3, 3] }, { judge: azure('2024-10-21') })).warnings, []);
  const r = compareSummaries(base, summary({ a: [3, 3] }, { judge: azure('2025-01-01') }));
  assert.match(r.warnings[0], /judge changed: .*2024-10-21.* -> .*2025-01-01/);
  assert.doesNotMatch(renderReport(base, base, compareSummaries(base, base)), /object Object/);
});

test('exit code: 0 without regressions, 1 with regressions, 2 when refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-kit-'));
  const write = (name, s) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(s)); return p; };
  const base = write('base.json', summary({ a: [3, 3] }));
  const same = write('same.json', summary({ a: [3, 3] }));
  const worse = write('worse.json', summary({ a: [0, 3] }));
  const otherDataset = write('other.json', summary({ a: [3, 3] }, { dataset: 'd2' }));
  const log = console.log, err = console.error;
  console.log = console.error = () => {};
  try {
    assert.equal(main([base, same]), 0);
    assert.equal(main([base, worse]), 1);
    assert.equal(main([base, otherDataset]), 2);
    assert.equal(main([base, otherDataset, '--allow-dataset-change']), 0);
  } finally {
    console.log = log; console.error = err;
  }
});
