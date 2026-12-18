# promptfoo trial

Question: can [promptfoo](https://www.promptfoo.dev/) be the runner for this kit, so that a project gets config files and datasets rather than our code? Tried on the ticket-triage example (`examples/ticket-triage/`) with promptfoo 0.126.0 and `claude-haiku-5-5` as both the system under test and the judge, December 2026.

## Decision

**Keep promptfoo as the runner; no custom runner.** It covers calling the system, every deterministic check, the judge, repeats and token/cost capture. What it lacks is the bookkeeping around runs: our dataset format, run records, a regression diff, cost estimates, calibration. That bookkeeping is ~700 lines of dependency-free Node in `lib/` that reads and writes promptfoo's files and never calls a model itself. If promptfoo ever has to go, the datasets, rubrics and summaries stay as they are, and only `lib/run.js` (build tests, call the runner) and `lib/summarize.js` (read its output) need replacing.

## Version pin

`promptfoo@0.126.0`, run through `npx`, never installed globally (`PROMPTFOO_VERSION` in `lib/run.js`). 0.127.0 and 0.128.0 (latest at the time) require Node `^22.22.2 || ^24.15.0 || >=26`, and this machine has Node 24.14.0, so they refuse to start. 0.126.0 needs Node >= 22.22. Bump the pin once Node is updated.

## What promptfoo covered

| Need | How | Notes |
|---|---|---|
| HTTP adapter | `http` provider: templated JSON body, `transformResponse` returning `output`, `tokenUsage`, `cost`, `metadata` | `metadata.model` from the service is how the summary records the model that actually ran. |
| CLI adapter | `exec:` provider: `<cmd> <prompt> <options-json> <context-json>`, stdout is the output | No shell; reports no tokens or cost (see gaps). |
| JSON validity and schema | `is-json` with `value: file://schema.json` | |
| contains / not-contains / regex / equals | built-in assertions | Per case through the dataset's `assert` list, or for every case in `defaultTest`. |
| Field checks on structured output | `javascript` assertions, generated per `expected` field | A one-line `javascript` value is an expression; a multi-line value is a function body. A one-line `try {...}` fails with "Unexpected token 'try'". |
| Latency and cost thresholds | `latency` (needs `--no-cache`) and `cost` assertions | `cost` needs a provider that returns cost. |
| LLM judge | `llm-rubric` with a per-assertion `provider` (pinned model) | Rubric text can use case vars (`{{ticket}}`, `{{criteria}}`). Haiku 5.5 worked as the judge with no extra config; adaptive thinking is on by default, and in the candidate run 4,166 of the judge's 6,137 output tokens were reasoning. |
| Repeats | `--repeat N` | Results come back out of order, but `testIdx = case * N + k`, so sorting by `testIdx` gives each case's repeats in order. |
| Tokens and cost | `tokenUsage` per result, the judge's under `tokenUsage.assertions` | promptfoo doesn't price the judge's tokens; the kit does, from `judge.pricePerMTok`. |
| Keeping data local | `--no-write`, `--no-share`, `PROMPTFOO_DISABLE_TELEMETRY=1`, `PROMPTFOO_CONFIG_DIR` | The kit sets all of these, and puts promptfoo's logs in the gitignored `results/.promptfoo/`. |

## What it did not cover, and what the kit does instead

| Gap | Kit |
|---|---|
| Our dataset format (`id`, `input`, `expected`, `criteria`, `tags`). promptfoo tests are `{vars, assert}`. | `lib/suite.js` validates `golden.jsonl` (line-numbered errors, duplicate ids, unknown fields), builds the tests and passes them with `-t`. Passing them as a second `-c` config doesn't work: promptfoo adds a default `{{prompt}}` prompt and every case runs twice. |
| Regression diff between two runs, matched by case id, aware of repeats, refusing mismatched datasets, with a CI exit code. promptfoo's viewer shows evals side by side and `--filter-failing` reruns failures, but neither is a pass→fail diff. | `lib/compare.js`, Node stdlib only, unit-tested. |
| Run record: dataset hash, rubric hashes, git SHA, judge, parameters, all in a file you can commit with no outputs in it. | `lib/summarize.js` writes `summaries/<label>.json`. |
| Pass rate by tag and spread across repeats. | Same summary. |
| Cost estimate before a run. | `eval-kit estimate`; `run` estimates first and refuses above `maxCostUsd` unless `--yes`. |
| Retrieval recall@k and MRR against labeled doc IDs. promptfoo's `context-recall` / `context-relevance` are LLM-graded, not ID-based. | Two inline `javascript` assertions in the retrieval config (`templates/evals/retrieval/`). Still promptfoo, no kit code. |
| Judge calibration against hand labels. | `eval-kit calibrate sheet` / `score` (agreement, Cohen's kappa, disagreements). |
| Cost checks and token capture for CLI adapters. The `cost` assertion errors with "Cost assertion does not support providers that do not return cost". | Exec configs drop the `cost` check; estimates come from `estCostPerCaseUsd` or `estTokensPerCase`. |
| Skipping the judge when a deterministic check has already failed. `PROMPTFOO_SHORT_CIRCUIT_TEST_FAILURES` exists, but it turns the failure into an ERROR result and drops the per-check results. | The kit leaves it off and runs assertions one at a time in listed order (`PROMPTFOO_ASSERTIONS_MAX_CONCURRENCY=1`): deterministic checks first, the judge last, and the judge only on cases with `criteria`. The judge still runs after a failed check. In the example baseline, 12 of 15 judge calls were on runs that had already failed (about $0.003 with Haiku). With an expensive judge, give `criteria` only to cases that deterministic checks can't decide. |

## Things that bit during the trial

- Node engine pin (above).
- An `export`ed `PROMPTFOO_SHORT_CIRCUIT_TEST_FAILURES` in the shell silently turned every judge failure into an ERROR. The kit now sets it to `false` for its runs.
- The first judge criterion asked for "the December invoice". The judge failed a correct summary that left out the month. Criteria should state what matters, not incidental detail.
- The judge called "Acme Cloud" (from the system prompt, not the ticket) an invention. Rubric v1 now says naming the company isn't one.
- Calibration on rubric v1 found the judge passing summaries that added an inferred cause ("indicating a likely account compromise"): 8/10 agreement, kappa 0. Rubric v2 says interpretations count as invented, and agreement went to 10/10 (`examples/ticket-triage/evals/reports/calibration-rubric-v*.md`).
