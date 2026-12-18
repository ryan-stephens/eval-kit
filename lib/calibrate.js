// Judge calibration: hand-label a sample of judged outputs, then measure how often the judge agrees.
//   sheet: pick N judged runs from a promptfoo output file into a labeling sheet (judge verdicts left out, so they can't anchor you)
//   score: compare your labels with the judge's verdicts for the same runs
import { readFileSync, writeFileSync } from 'node:fs';

// Every judged run in a promptfoo output, keyed "<case id>#<repeat>".
export function judgedRuns(pf) {
  const seen = {};
  const runs = [];
  for (const r of [...(pf.results?.results ?? [])].sort((a, b) => (a.testIdx ?? 0) - (b.testIdx ?? 0))) {
    const id = r.testCase?.metadata?.id;
    if (!id) continue;
    const k = (seen[id] = (seen[id] ?? -1) + 1);
    const judge = (r.gradingResult?.componentResults ?? []).find((c) => c.assertion?.type === 'llm-rubric');
    if (!judge) continue;
    const { expected, ...inputs } = r.vars ?? r.testCase?.vars ?? {};
    runs.push({ key: `${id}#${k}`, id, inputs, output: r.response?.output ?? '', judgePass: Boolean(judge.pass) });
  }
  return runs;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sample n runs, with up to half from judge failures so the sheet tests both verdicts.
export function sample(runs, n, seed = 1) {
  const rand = rng(seed);
  const shuffle = (xs) => xs.map((x) => [rand(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const fails = shuffle(runs.filter((r) => !r.judgePass));
  const passes = shuffle(runs.filter((r) => r.judgePass));
  const pickFails = fails.slice(0, Math.min(fails.length, Math.floor(n / 2)));
  const pickPasses = passes.slice(0, n - pickFails.length);
  const rest = fails.slice(pickFails.length, pickFails.length + (n - pickFails.length - pickPasses.length));
  return shuffle([...pickFails, ...pickPasses, ...rest]);
}

export function score(labels, runs) {
  const byKey = new Map(runs.map((r) => [r.key, r]));
  const m = { pp: 0, pf: 0, fp: 0, ff: 0 }; // human x judge
  const disagreements = [];
  const missing = [];
  for (const l of labels) {
    if (typeof l.human_pass !== 'boolean') continue;
    const r = byKey.get(l.key);
    if (!r) { missing.push(l.key); continue; }
    m[(l.human_pass ? 'p' : 'f') + (r.judgePass ? 'p' : 'f')]++;
    if (l.human_pass !== r.judgePass) disagreements.push({ key: l.key, human: l.human_pass, judge: r.judgePass, note: l.note ?? '' });
  }
  const n = m.pp + m.pf + m.fp + m.ff;
  const agreement = n ? (m.pp + m.ff) / n : null;
  // Cohen's kappa: agreement corrected for chance.
  const pe = n ? (((m.pp + m.pf) / n) * ((m.pp + m.fp) / n) + ((m.fp + m.ff) / n) * ((m.pf + m.ff) / n)) : null;
  const kappa = n && pe !== 1 ? (agreement - pe) / (1 - pe) : null;
  return { n, matrix: m, agreement, kappa, disagreements, missing };
}

export function runCalibrate(args) {
  const [sub, a, b] = args._;
  if (sub === 'sheet' && a) {
    const runs = judgedRuns(JSON.parse(readFileSync(a, 'utf8')));
    if (!runs.length) throw new Error(`${a} has no judged (llm-rubric) results`);
    const picked = sample(runs, Number(args.n ?? 10), Number(args.seed ?? 1));
    const out = args.out ?? a.replace(/\.json$/, '.calibration-sheet.jsonl');
    writeFileSync(out, picked.map((r) => JSON.stringify({ key: r.key, inputs: r.inputs, output: r.output, human_pass: null, note: '' })).join('\n') + '\n');
    console.log(`Wrote ${picked.length} runs to ${out}. Set "human_pass" to true or false on each line (and a short "note" when you fail one), then run:\n  eval-kit calibrate score ${out} ${a}`);
    return 0;
  }
  if (sub === 'score' && a && b) {
    const labels = readFileSync(a, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
    const s = score(labels, judgedRuns(JSON.parse(readFileSync(b, 'utf8'))));
    if (!s.n) { console.error('No labeled lines (human_pass true/false) matched judged runs.'); return 2; }
    const { pp, pf, fp, ff } = s.matrix;
    console.log(`Labeled runs: ${s.n}`);
    console.log(`Agreement: ${(s.agreement * 100).toFixed(0)}% (${pp + ff}/${s.n})   Cohen's kappa: ${s.kappa == null ? 'n/a (one class only)' : s.kappa.toFixed(2)}`);
    console.log('\n|             | judge pass | judge fail |\n|-------------|-----------:|-----------:|');
    console.log(`| human pass  | ${String(pp).padStart(10)} | ${String(pf).padStart(10)} |\n| human fail  | ${String(fp).padStart(10)} | ${String(ff).padStart(10)} |`);
    if (s.disagreements.length) {
      console.log('\nDisagreements:');
      for (const d of s.disagreements) console.log(`- ${d.key}: human ${d.human ? 'pass' : 'fail'}, judge ${d.judge ? 'pass' : 'fail'}${d.note ? ` (${d.note})` : ''}`);
    }
    if (s.missing.length) console.log(`\nNot found in the results file: ${s.missing.join(', ')}`);
    console.log(`\n${s.agreement >= 0.9 ? 'Judge agrees with you on at least 9 in 10: OK to rely on it for this rubric.' : 'Judge agrees on fewer than 9 in 10: tighten the rubric (or change the judge model) and recalibrate before trusting judged scores.'}`);
    return 0;
  }
  console.error('usage: eval-kit calibrate sheet <promptfoo.json> [--n 10] [--seed 1] [--out sheet.jsonl]\n       eval-kit calibrate score <sheet.jsonl> <promptfoo.json>');
  return 2;
}
