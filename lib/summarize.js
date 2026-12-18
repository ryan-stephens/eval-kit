// Turns a full promptfoo output file into the compact summary that gets committed:
// scores, latency, tokens, cost and run provenance, never model outputs, inputs or judge reasons.
import { mean, percentile } from './util.js';

export const SUMMARY_FORMAT = 'eval-kit/summary@1';

const costOf = (tokensIn, tokensOut, price) =>
  price ? (tokensIn * price.input + tokensOut * price.output) / 1e6 : null;

export function summarize(pf, ctx) {
  const results = pf.results?.results;
  if (!Array.isArray(results)) throw new Error('Not a promptfoo output file (no results.results)');
  const sutPrice = ctx.config.sut?.pricePerMTok;
  const judgePrice = ctx.config.judge?.pricePerMTok;
  const knownCases = new Map(ctx.cases.map((c) => [c.id, c]));

  const cases = {};
  const latencies = [];
  const perRepeat = []; // [{runs, passes}]
  const sutMeta = {};
  const named = {};
  let sutIn = 0, sutOut = 0, judgeIn = 0, judgeOut = 0, sutCost = 0, costRuns = 0, tokenRuns = 0;
  let runs = 0, passes = 0, errors = 0;

  // promptfoo finishes runs out of order; testIdx is case * repeat + k, so sorting puts each case's repeats in order.
  for (const r of [...results].sort((a, b) => (a.testIdx ?? 0) - (b.testIdx ?? 0))) {
    const id = r.testCase?.metadata?.id ?? r.metadata?.id;
    if (!id) throw new Error('A result has no metadata.id; run it through eval-kit so tests carry their case id');
    const known = knownCases.get(id);
    const c = (cases[id] ??= { tags: known?.tags ?? r.testCase?.metadata?.tags ?? [], hash: known?._hash ?? r.testCase?.metadata?.caseHash ?? null, runs: 0, passes: 0, errors: 0, failedChecks: {}, latencyMs: [] });
    const repeat = c.runs; // the k-th result for a case is its k-th repeat
    c.runs++; runs++;
    const status = r.success ? 'pass' : r.failureReason === 2 ? 'error' : 'fail';
    if (status === 'pass') { c.passes++; passes++; }
    if (status === 'error') { c.errors++; errors++; c.failedChecks.error = (c.failedChecks.error ?? 0) + 1; }
    for (const cr of r.gradingResult?.componentResults ?? []) {
      if (cr.pass) continue;
      const name = cr.assertion?.metric ?? cr.assertion?.type ?? 'assertion';
      c.failedChecks[name] = (c.failedChecks[name] ?? 0) + 1;
    }
    (perRepeat[repeat] ??= { runs: 0, passes: 0 }).runs++;
    if (status === 'pass') perRepeat[repeat].passes++;
    if (typeof r.latencyMs === 'number') { latencies.push(r.latencyMs); c.latencyMs.push(r.latencyMs); }

    const tu = r.response?.tokenUsage ?? r.tokenUsage;
    const hasTokens = Boolean(tu && (tu.prompt || tu.completion));
    if (hasTokens) { sutIn += tu.prompt ?? 0; sutOut += tu.completion ?? 0; tokenRuns++; }
    const jt = r.tokenUsage?.assertions;
    if (jt) { judgeIn += jt.prompt ?? 0; judgeOut += jt.completion ?? 0; }
    const cost = typeof r.cost === 'number' && r.cost > 0 ? r.cost : hasTokens ? costOf(tu.prompt ?? 0, tu.completion ?? 0, sutPrice) : null;
    if (cost != null) { sutCost += cost; costRuns++; }

    for (const [k, v] of Object.entries(r.response?.metadata ?? {})) {
      if (['string', 'number', 'boolean'].includes(typeof v) && String(v).length <= 120) {
        const set = (sutMeta[k] ??= new Set());
        if (set.size < 10) set.add(v);
      }
    }
    for (const [k, v] of Object.entries(r.namedScores ?? {})) if (typeof v === 'number') (named[k] ??= []).push(v);
  }

  const byTag = {};
  for (const c of Object.values(cases)) {
    for (const t of c.tags) {
      const b = (byTag[t] ??= { cases: 0, runs: 0, passes: 0 });
      b.cases++; b.runs += c.runs; b.passes += c.passes;
    }
  }
  for (const b of Object.values(byTag)) b.passRate = b.passes / b.runs;
  for (const c of Object.values(cases)) c.latencyMs = Math.round(mean(c.latencyMs) ?? 0);

  const judgeCost = judgeIn + judgeOut > 0 ? costOf(judgeIn, judgeOut, judgePrice) : 0;
  const repeatRates = perRepeat.filter(Boolean).map((p) => p.passes / p.runs);
  const metaOut = Object.fromEntries(Object.entries(sutMeta).map(([k, s]) => [k, [...s]]));
  return {
    format: SUMMARY_FORMAT,
    label: ctx.label,
    createdAt: ctx.createdAt ?? new Date().toISOString(),
    git: ctx.git,
    dataset: ctx.dataset,
    rubrics: Object.fromEntries(Object.entries(ctx.rubrics).map(([p, r]) => [p, r.sha256])),
    sut: {
      model: metaOut.model?.length === 1 ? metaOut.model[0] : (ctx.config.sut?.model ?? null),
      reported: metaOut,
      parameters: { ...(ctx.config.sut?.parameters ?? {}), ...ctx.params },
    },
    judge: ctx.config.judge?.provider ? { provider: judgeRecord(ctx.config.judge.provider) } : null,
    runner: { promptfoo: ctx.promptfooVersion, repeat: ctx.repeat },
    totals: {
      cases: Object.keys(cases).length,
      runs,
      passes,
      errors,
      passRate: runs ? passes / runs : null,
      passRateByRepeat: repeatRates,
      latencyMs: { mean: Math.round(mean(latencies) ?? 0), p95: percentile(latencies, 95) },
      // SUT tokens average over runs whose adapter reported usage (exec adapters report none); judge tokens over all runs.
      tokensPerRun: {
        sutIn: tokenRuns ? Math.round(sutIn / tokenRuns) : null,
        sutOut: tokenRuns ? Math.round(sutOut / tokenRuns) : null,
        judgeIn: Math.round(judgeIn / runs),
        judgeOut: Math.round(judgeOut / runs),
      },
      costUsd: {
        sut: costRuns ? round6(sutCost) : null,
        judge: judgeCost == null ? null : round6(judgeCost),
        total: costRuns && judgeCost != null ? round6(sutCost + judgeCost) : null,
        perRun: costRuns && judgeCost != null ? round6((sutCost + judgeCost) / runs) : null,
      },
    },
    namedScores: Object.fromEntries(Object.entries(named).map(([k, v]) => [k, round6(mean(v))])),
    byTag,
    cases,
  };
}

const round6 = (n) => Math.round(n * 1e6) / 1e6;

// The judge as recorded in the committed summary: a provider id string, or {id, config} for providers that need
// settings (Azure: endpoint, api-version). Credentials in the config never reach the summary.
const SECRET_KEY = /(key|secret|password|token|authorization)$|^headers$/i;
function judgeRecord(provider) {
  if (typeof provider !== 'object' || provider === null) return provider;
  const config = Object.fromEntries(Object.entries(provider.config ?? {}).filter(([k]) => !SECRET_KEY.test(k)));
  return Object.keys(config).length ? { id: provider.id, config } : { id: provider.id };
}
