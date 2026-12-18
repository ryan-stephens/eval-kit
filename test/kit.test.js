import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDataset, toPromptfooTests } from '../lib/suite.js';
import { summarize } from '../lib/summarize.js';
import { score } from '../lib/calibrate.js';
import { sha256 } from '../lib/util.js';

test('dataset errors name the line: bad JSON, duplicate id, unknown field, nothing to check', () => {
  const text = [
    '{"id":"a","input":"x","expected":"y"}',
    '{"id":"a","input":"x","expected":"y"}',
    '{"id":"b","input":"x","expected":"y","expect":"typo"}',
    '{"id":"c","input":"x"}',
    'not json',
  ].join('\n');
  assert.throws(() => parseDataset(text, 'g.jsonl'), (e) =>
    /g\.jsonl:2: duplicate id a/.test(e.message) && /g\.jsonl:3: unknown field\(s\) expect/.test(e.message) &&
    /g\.jsonl:4: needs "expected"/.test(e.message) && /g\.jsonl:5: not JSON/.test(e.message));
});

test('dataset hash ignores CRLF vs LF', () => {
  assert.equal(sha256('a\r\nb\r\n'), sha256('a\nb\n'));
});

test('expected object fields become checks that pass only on an exact field match', () => {
  const suite = { config: {}, rubrics: {}, cases: parseDataset('{"id":"a","input":{"t":"x"},"expected":{"category":"bug","n":[1,2]}}') };
  const [t] = toPromptfooTests(suite);
  const run = (a, output) => new Function('output', 'context', a.value)(output, {});
  const [cat, n] = t.assert;
  assert.equal(run(cat, '{"category":"bug"}'), true);
  assert.equal(run(cat, '{"category":"billing"}').pass, false);
  assert.equal(run(cat, '```json\n{"category":"bug"}\n```').pass, false);
  assert.equal(run(n, '{"n":[1,2]}'), true);
  assert.equal(run(n, '{"n":[2,1]}').pass, false);
  assert.deepEqual(t.vars, { t: 'x', expected: { category: 'bug', n: [1, 2] } });
});

test('criteria get the judge after the deterministic checks', () => {
  const suite = { config: { judge: { provider: 'p' } }, rubrics: { 'r.md': { text: 'R {{criteria}}' } }, cases: parseDataset('{"id":"a","input":"x","expected":"y","criteria":"c","assert":[{"type":"regex","value":"y"}]}') };
  suite.cases[0]._rubric = 'r.md';
  const [t] = toPromptfooTests(suite);
  assert.deepEqual(t.assert.map((a) => a.type), ['equals', 'regex', 'llm-rubric']);
  assert.equal(t.assert[2].provider, 'p');
});

// promptfoo output shape: results finish out of order; testIdx = case * repeat + k.
const pfResult = (id, testIdx, success, { failed = [], output = 'SECRET OUTPUT' } = {}) => ({
  testIdx,
  success,
  failureReason: success ? 0 : 1,
  latencyMs: 100 * (testIdx + 1),
  cost: 0.001,
  testCase: { metadata: { id, tags: ['t'] } },
  response: { output, tokenUsage: { prompt: 10, completion: 5 }, metadata: { model: 'm-1' } },
  tokenUsage: { prompt: 10, completion: 5, assertions: { prompt: 20, completion: 10 } },
  gradingResult: { componentResults: failed.map((metric) => ({ pass: false, reason: 'judge says SECRET OUTPUT is bad', assertion: { metric } })) },
  namedScores: { judge: success ? 1 : 0 },
});

test('summary counts passes per case and per repeat, and contains no outputs or reasons', () => {
  const pf = { results: { results: [pfResult('b', 3, false, { failed: ['judge'] }), pfResult('a', 0, true), pfResult('b', 2, true), pfResult('a', 1, false, { failed: ['schema'] })] } };
  const s = summarize(pf, { label: 'x', config: { judge: { provider: 'j', pricePerMTok: { input: 1, output: 1 } } }, cases: [], dataset: {}, rubrics: {}, params: {}, repeat: 2 });
  assert.deepEqual([s.cases.a.passes, s.cases.a.runs, s.cases.b.passes], [1, 2, 1]);
  assert.deepEqual(s.cases.a.failedChecks, { schema: 1 });
  assert.deepEqual(s.totals.passRateByRepeat, [1, 0]); // repeat 0: a and b passed; repeat 1: both failed
  assert.equal(s.sut.model, 'm-1');
  assert.equal(s.totals.costUsd.sut, 0.004);
  assert.equal(s.totals.costUsd.judge, (4 * 30) / 1e6);
  assert.doesNotMatch(JSON.stringify(s), /SECRET/);
});

test('a judge provider object is recorded without its credentials', () => {
  const provider = { id: 'azure:chat:judge', config: { apiHost: 'contoso.openai.azure.com', apiVersion: '2024-10-21', apiKey: 'SECRET1', azureClientSecret: 'SECRET2', headers: { Authorization: 'SECRET3' } } };
  const s = summarize({ results: { results: [pfResult('a', 0, true)] } }, { label: 'x', config: { judge: { provider } }, cases: [], dataset: {}, rubrics: {}, params: {}, repeat: 1 });
  assert.deepEqual(s.judge.provider, { id: 'azure:chat:judge', config: { apiHost: 'contoso.openai.azure.com', apiVersion: '2024-10-21' } });
});

test('calibration: agreement and Cohen\'s kappa', () => {
  const runs = ['a', 'b', 'c', 'd'].map((id, i) => ({ key: `${id}#0`, judgePass: i < 3 }));
  const labels = [
    { key: 'a#0', human_pass: true }, { key: 'b#0', human_pass: true }, { key: 'c#0', human_pass: false },
    { key: 'd#0', human_pass: false }, { key: 'zzz#0', human_pass: true }, { key: 'b#0', human_pass: null },
  ];
  const s = score(labels, runs);
  assert.equal(s.n, 4);
  assert.equal(s.agreement, 0.75);
  assert.equal(s.kappa, 0.5);
  assert.deepEqual(s.disagreements.map((d) => d.key), ['c#0']);
  assert.deepEqual(s.missing, ['zzz#0']);
});
