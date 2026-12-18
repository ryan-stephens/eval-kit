// Loads an eval suite: eval-kit.json, the golden dataset and rubric files, and turns cases into promptfoo tests.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { sha256, canonical } from './util.js';

const CASE_KEYS = new Set(['id', 'input', 'expected', 'criteria', 'tags', 'assert', 'rubric']);

export function loadSuite(suiteArg) {
  const configPath = resolve(suiteArg.endsWith('.json') ? suiteArg : `${suiteArg}/eval-kit.json`);
  if (!existsSync(configPath)) throw new Error(`No eval-kit.json at ${configPath}`);
  const dir = dirname(configPath);
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  for (const k of ['promptfooConfig', 'dataset']) if (!config[k]) throw new Error(`eval-kit.json: "${k}" is required`);
  const datasetPath = resolve(dir, config.dataset);
  const datasetText = readFileSync(datasetPath, 'utf8');
  const cases = parseDataset(datasetText, datasetPath);

  const rubrics = {}; // relative path -> { text, sha256 }
  const loadRubric = (p) => {
    const rel = relative(dir, resolve(dir, p)).replace(/\\/g, '/');
    if (!rubrics[rel]) {
      const text = readFileSync(resolve(dir, p), 'utf8');
      rubrics[rel] = { text, sha256: sha256(text) };
    }
    return rel;
  };
  for (const c of cases) {
    if (c.criteria === undefined) continue;
    const p = c.rubric ?? config.rubric;
    if (!p) throw new Error(`case ${c.id} has criteria but there is no rubric (set "rubric" in eval-kit.json)`);
    if (!config.judge?.provider) throw new Error(`case ${c.id} has criteria but eval-kit.json has no judge.provider`);
    c._rubric = loadRubric(p);
  }

  return {
    dir,
    configPath,
    config,
    promptfooConfigPath: resolve(dir, config.promptfooConfig),
    dataset: { path: relative(dir, datasetPath).replace(/\\/g, '/'), sha256: sha256(datasetText), cases: cases.length },
    cases,
    rubrics,
    repeat: Number(config.repeat ?? 1),
  };
}

export function parseDataset(text, name = 'dataset') {
  const cases = [];
  const ids = new Set();
  const errors = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const where = `${name}:${i + 1}`;
    let c;
    try { c = JSON.parse(line); } catch (e) { errors.push(`${where}: not JSON (${e.message})`); return; }
    const unknown = Object.keys(c).filter((k) => !CASE_KEYS.has(k));
    if (unknown.length) errors.push(`${where}: unknown field(s) ${unknown.join(', ')}`);
    if (typeof c.id !== 'string' || !c.id) errors.push(`${where}: "id" must be a non-empty string`);
    else if (ids.has(c.id)) errors.push(`${where}: duplicate id ${c.id}`);
    else ids.add(c.id);
    if (c.input === undefined || (typeof c.input !== 'string' && (typeof c.input !== 'object' || c.input === null || Array.isArray(c.input))))
      errors.push(`${where}: "input" must be a string or an object of named inputs`);
    if (c.expected === undefined && c.criteria === undefined && !c.assert) errors.push(`${where}: needs "expected", "criteria" or "assert"`);
    if (c.tags !== undefined && (!Array.isArray(c.tags) || c.tags.some((t) => typeof t !== 'string'))) errors.push(`${where}: "tags" must be an array of strings`);
    if (c.assert !== undefined && !Array.isArray(c.assert)) errors.push(`${where}: "assert" must be an array of promptfoo assertions`);
    cases.push({ ...c, tags: c.tags ?? [], _hash: sha256(canonical(c)).slice(0, 16) });
  });
  if (errors.length) throw new Error(`Invalid dataset:\n  ${errors.join('\n  ')}`);
  if (!cases.length) throw new Error(`${name} has no cases`);
  return cases;
}

// One promptfoo assertion per expected field, on the output parsed as JSON.
function fieldCheck(key, want) {
  return {
    type: 'javascript',
    metric: `expected.${key}`,
    value: [
      'const c = (v) => Array.isArray(v) ? `[${v.map(c).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${c(v[k])}`).join(",")}}` : JSON.stringify(v);',
      'let o;',
      'try { o = JSON.parse(output); } catch { return { pass: false, score: 0, reason: "output is not JSON" }; }',
      `const want = ${JSON.stringify(want)};`,
      `const got = o == null ? undefined : o[${JSON.stringify(key)}];`,
      `return c(got) === c(want) ? true : { pass: false, score: 0, reason: ${JSON.stringify(`${key}: expected ${JSON.stringify(want)}, got `)} + c(got) };`,
    ].join('\n'),
  };
}

export function toPromptfooTests(suite) {
  const expectedCheck = suite.config.expectedCheck ?? 'auto';
  return suite.cases.map((c) => {
    const vars = typeof c.input === 'string' ? { input: c.input } : { ...c.input };
    const assert = [];
    if (c.expected !== undefined) {
      vars.expected = c.expected;
      if (expectedCheck === 'auto') {
        if (c.expected && typeof c.expected === 'object' && !Array.isArray(c.expected))
          for (const [k, v] of Object.entries(c.expected)) assert.push(fieldCheck(k, v));
        else assert.push({ type: 'equals', metric: 'expected', value: c.expected });
      }
    }
    if (c.assert) assert.push(...c.assert);
    if (c.criteria !== undefined) {
      vars.criteria = c.criteria;
      assert.push({ type: 'llm-rubric', metric: 'judge', provider: suite.config.judge.provider, value: suite.rubrics[c._rubric].text });
    }
    return { description: c.id, vars, assert, metadata: { id: c.id, tags: c.tags, caseHash: c._hash } };
  });
}
