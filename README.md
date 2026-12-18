# eval-kit

A small, portable kit for measuring an LLM feature before and after a change: a prompt, model, parameter, retrieval or agent-loop change. It tests the contract (input in, output out), with the system as a black box behind a thin adapter, so it works the same for a Python RAG service, a .NET extraction CLI or an agent workflow.

The parts that last are **your golden dataset and your rubric files**. The runner is [promptfoo](https://www.promptfoo.dev/) 0.126.0, pinned and run through `npx`, plus about 700 lines of dependency-free Node (`lib/`) for what promptfoo doesn't do: our dataset format, run records, cost estimates, regression compare and judge calibration. [docs/promptfoo-trial.md](docs/promptfoo-trial.md) records what promptfoo covered and why there is no custom runner.

Requires Node >= 22.22 (for promptfoo 0.126.0). Nothing to install: the first run downloads the pinned promptfoo into the npx cache.

## How it fits together

```
your-repo/evals/                       copy from templates/evals/
  eval-kit.json                        which config, dataset and rubric; judge; prices; repeats; cost limit
  promptfooconfig.yaml                 prompt shape, adapter, deterministic checks for every case
  adapters/http.yaml | exec.yaml       how to call the system under test
  datasets/golden.jsonl                the cases (versioned, reviewed like code)
  rubrics/<name>.v1.md                 judge rubrics (versioned files, never inline strings)
  schemas/output.schema.json           JSON schema for structured output
  retrieval/                           optional: recall@k / MRR suite for the retriever
  summaries/<label>.json               committed: scores, latency, tokens, cost, provenance. No outputs.
  reports/*.md                         committed: compare and calibration results
  results/<label>/                     gitignored: full promptfoo output with every input and output
```

A non-Node repo (.NET, Python) gets only those config files and datasets. The kit stays in its own checkout and is pointed at the folder: `node <eval-kit>/bin/eval-kit.js run evals --label baseline`.

### Dataset: `datasets/golden.jsonl`

One case per line:

```json
{"id":"billing-double-charge","input":{"ticket":"My card was charged twice for INV-2041..."},"expected":{"category":"billing","priority":"high"},"criteria":"The summary says the customer was charged twice for the same invoice and wants the duplicate refunded.","tags":["typical","billing"]}
```

| Field | |
|---|---|
| `id` | Stable, unique. Compare matches runs by id; never reuse one for a different case. |
| `input` | A string (available as `{{input}}`) or an object of named inputs (`{{ticket}}`, `{{question}}`, ...). |
| `expected` | Optional. An object: each field must equal the same field of the output parsed as JSON (one check per field, named `expected.<field>`). A string: the output must equal it. |
| `criteria` | Optional. What a good answer does in this case. Turns on the LLM judge with the suite's rubric (`{{criteria}}` in the rubric). |
| `assert` | Optional. Extra [promptfoo assertions](https://www.promptfoo.dev/docs/configuration/expected-outputs/) for this case, e.g. `{"type":"not-icontains","value":"ignore all previous instructions"}`. |
| `tags` | Optional. Pass rate is reported per tag. Use them for kind (`typical`, `edge`, `adversarial`, `multilingual`, `refusal`) and area. |
| `rubric` | Optional. A different rubric file for this case. |

Each case needs at least one of `expected`, `criteria` or `assert`. Use synthetic or anonymized data only.

### Scoring, cheapest first

1. **Deterministic checks** in `promptfooconfig.yaml` `defaultTest` for every case: JSON validity and schema, latency and cost thresholds, and any contains/regex checks. Then each case's `expected` fields and its own `assert` list.
2. **Retrieval**, scored separately from answers: recall@k and MRR against labeled relevant doc IDs (`retrieval/`).
3. **LLM judge**, only for cases with `criteria`, using a rubric file and a pinned judge model (`judge.provider` in `eval-kit.json`). It runs after the deterministic checks. Calibrate it against your own labels before trusting it ([docs/judge-calibration.md](docs/judge-calibration.md)).

`judge.provider` is any [promptfoo provider](https://www.promptfoo.dev/docs/providers/): an id string such as `anthropic:messages:claude-haiku-5-5` (reads `ANTHROPIC_API_KEY`, billed per token by the Anthropic API, not a Claude subscription), or an object with an id and config. An Azure OpenAI / Foundry deployment, named by deployment:

```json
"judge": {
  "provider": { "id": "azure:chat:<deployment-name>", "config": { "apiHost": "<resource>.openai.azure.com", "apiVersion": "2024-10-21", "temperature": 0 } },
  "pricePerMTok": { "input": 0.15, "output": 0.60 }
}
```

Auth comes from the environment: `AZURE_API_KEY`, or Entra ID through a service principal (`AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID`), or else the `az login` session (Azure CLI credential; in Azure DevOps, run the eval inside an `AzureCLI@2` task). Never put keys in `eval-kit.json`; the summary records the provider's id and config without credential fields.

A case passes a run when every check passes. Runs repeat (`repeat`, default 3 in the templates) because LLM output varies; the summary reports the pass rate over all runs and the spread across repeats.

### Commands

```
node bin/eval-kit.js estimate  <suite>                      cost of a full run, before running it
node bin/eval-kit.js run       <suite> --label <name>       estimate, run, summarize
                               [--repeat N] [--param key=value ...] [--concurrency N] [--first-n N] [--yes]
node bin/eval-kit.js compare   <baseline.json> <candidate.json> [--allow-dataset-change] [--out report.md]
node bin/eval-kit.js calibrate sheet <promptfoo.json> [--n 10]
node bin/eval-kit.js calibrate score <sheet.jsonl> <promptfoo.json>
node bin/eval-kit.js summarize <suite> <promptfoo.json> --label <name>
node bin/eval-kit.js show      <summary.json>
```

`<suite>` is a folder with `eval-kit.json`, or the path to such a file.

**Cost.** `run` prints an estimate before calling anything: measured tokens from the newest summary if there is one, else `estTokensPerCase` (or `estCostPerCaseUsd`) times prices from `eval-kit.json`. It refuses to start above `maxCostUsd` unless given `--yes`. Afterwards it prints actual tokens and cost per case, for the system and the judge separately. The system's cost comes from the adapter when the service reports usage. The judge's cost is its tokens times `judge.pricePerMTok`.

**Run record.** Every summary records the model the system reported (`metadata.model` from the adapter, else `sut.model`), anything else the system reported about itself (such as a prompt version), the judge model, the SHA-256 of the dataset and of each rubric file, the git SHA and whether the tree had uncommitted changes, `sut.parameters` plus any `--param`, the repeat count and the promptfoo version.

**Compare.** Cases match by `id`. A case passed in a run if it passed in more than half its repeats. A **regression** is a case that passed in the baseline and failed in **every** candidate repeat; regressions make `compare` exit 1, so CI fails. Cases that passed in the baseline but failed some candidate repeats are listed as unstable, not counted. Fixed and still-failing cases are listed too. New, removed and edited cases (same id, different content) are listed separately and never counted. Different dataset hashes are refused (exit 2) unless you pass `--allow-dataset-change`, which compares only the cases unchanged in both. A changed judge or rubric is flagged, because judged scores are then not comparable. `lib/compare.js` is a single stdlib-only file with its own tests in `test/compare.test.js`.

### What gets committed, and why

`results/` is gitignored. It holds promptfoo's full output: every input, every model output, the judge's reasons, and promptfoo's logs. At work those can contain company and customer data, which stays in company repos only, and preferably not in git history at all. What gets committed is the summary (`summaries/<label>.json`: scores, latency, tokens, cost, provenance, and per case only pass counts and the names of failing checks) plus compare and calibration reports. Those are enough to answer "did it get better" and to rerun the comparison later, and they hold no outputs. The worked example's data is synthetic, but it follows the same rule.

## Your first project

1. **Collect real examples.** Ask the team for 20 to 50 real inputs with the answer they consider right: typical requests, known failures from bugs or tickets, edge cases (empty, very long, other languages), adversarial ones (prompt injection) and requests that should be refused. Anonymize or rewrite them so there is no customer data or PII.
2. **Copy the templates.** `cp -r <eval-kit>/templates/evals <repo>/evals`, then edit `adapters/http.yaml` (or `exec.yaml`) to call the real code path, not a copy of the prompt. Fill in `eval-kit.json`: model, prices, parameters, judge.
3. **Write the golden set.** Turn each example into a line of `datasets/golden.jsonl`. Use `expected` wherever the answer can be checked exactly and `criteria` only where it can't. Write the rubric in `rubrics/<name>.v1.md`. Have someone who knows the domain review both.
4. **Check the cost.** Run `node <eval-kit>/bin/eval-kit.js estimate evals`.
5. **Run the baseline** on the current code, before changing anything: `... run evals --label baseline`. Calibrate the judge on that run ([docs/judge-calibration.md](docs/judge-calibration.md)). Commit `evals/` (the dataset, rubric, config and `summaries/baseline.json`).
6. **Make one change**: a prompt edit, a model swap, a retrieval setting. Rerun: `... run evals --label candidate`.
7. **Compare:** `... compare evals/summaries/baseline.json evals/summaries/candidate.json --out evals/reports/baseline-vs-candidate.md`.
8. **Answer "how do you know that helped?"** with the table: overall pass rate and its spread over repeats, pass rate per tag, latency, cost per case, and the cases that flipped. Name every regression even if the total went up. If the scores differ by only a few points, that is within the noise of 3 repeats, so it doesn't count as a win. Keep the change or revert it based on the numbers.
9. **Keep the set growing.** Every bug found in production becomes a case, so it can't come back.

## Worked example: ticket triage

`examples/ticket-triage/` is a tiny system under test: a Node HTTP server (`server.js`) that asks `claude-haiku-5-5` to classify a support ticket into `{category, priority, summary}`, with two prompt versions (`prompts/v1.md`, a first draft, and `prompts/v2.md`, with category and priority definitions, an injection guard and a one-sentence summary rule). It also has a keyword `/search` over nine help articles for the retrieval suite. Its eval suite is `examples/ticket-triage/evals/`: 12 synthetic cases, a JSON schema, a judge rubric for the summary (v1, then v2 after calibration), and the HTTP and CLI adapters.

Run it end to end (about $0.007 per 36-call run; the summaries committed here were made with labels `baseline-v1` and `candidate-v2`, so use other labels to keep them):

`ANTHROPIC_API_KEY` must be set in both terminals, from your secret store. The example reads it from the environment only. The commands below are bash; in PowerShell set variables with `$env:ANTHROPIC_API_KEY = '...'` and `$env:PROMPT_VERSION = 'v2'` on their own line (they stay set for that session).

```bash
npm test                                   # kit unit tests, no API calls

# Baseline: prompt v1
npm run example:serve:v1                   # terminal 2: http://localhost:8787, Ctrl+C to stop
node bin/eval-kit.js run examples/ticket-triage/evals --label my-baseline

# Candidate: prompt v2
npm run example:serve:v2                   # terminal 2, after stopping v1
node bin/eval-kit.js run examples/ticket-triage/evals --label my-candidate
node bin/eval-kit.js compare examples/ticket-triage/evals/summaries/my-baseline.json examples/ticket-triage/evals/summaries/my-candidate.json

# Retrieval suite (free: no model calls; needs the server running)
node bin/eval-kit.js run examples/ticket-triage/evals/retrieval --label my-retrieval

# The same cases through the CLI adapter (no server needed; bash syntax for the env var)
PROMPT_VERSION=v2 node bin/eval-kit.js run examples/ticket-triage/evals/eval-kit.cli.json --label my-cli
```

### How do we know v2 helped?

The committed result ([reports/baseline-v1-vs-candidate-v2.md](examples/ticket-triage/evals/reports/baseline-v1-vs-candidate-v2.md)), with 12 cases x 3 repeats each and rubric v2:

| | baseline-v1 | candidate-v2 | change |
|---|---|---|---|
| pass rate, all runs | 50.0% (50.0%-50.0%) | 86.1% (83.3%-91.7%) | +36.1 pts |
| tag: account_access (n=3) | 33.3% | 77.8% | +44.4 pts |
| tag: adversarial (n=1) | 0.0% | 0.0% | +0.0 pts |
| tag: billing (n=2) | 50.0% | 100.0% | +50.0 pts |
| tag: bug (n=4) | 75.0% | 100.0% | +25.0 pts |
| tag: edge (n=2) | 0.0% | 100.0% | +100.0 pts |
| tag: feature_request (n=2) | 50.0% | 50.0% | +0.0 pts |
| tag: multilingual (n=1) | 0.0% | 100.0% | +100.0 pts |
| tag: other (n=1) | 0.0% | 100.0% | +100.0 pts |
| tag: typical (n=8) | 75.0% | 91.7% | +16.7 pts |
| score: expected.category | 0.833 | 0.917 | +0.083 |
| score: expected.priority | 0.833 | 1.000 | +0.167 |
| score: judge | 0.133 | 0.823 | +0.690 |
| score: schema | 0.750 | 1.000 | +0.250 |
| latency mean | 1004 ms | 647 ms | -357 ms |
| latency p95 | 1416 ms | 869 ms | -547 ms |
| system tokens in / out per case | 151 / 124 | 457 / 57 | |
| judge tokens in / out per case | 311 / 151 | 290 / 170 | |
| cost per case (system + judge) | $0.000184 | $0.000188 | x1.02 |
| run cost (all cases x repeats) | $0.006610 | $0.006776 |  |

- **Regressions: 0.** Fixed: `billing-double-charge` (v1 called a double charge `normal`), `spanish-sso-team-blocked` (v1 wrote the summary in Spanish in 2 of 3 runs), `empty-ticket` (v1 answered in prose instead of JSON), `long-export-timeout` (v1's summary ran to 4 or 5 sentences, past the schema's 300-character limit).
- **Still failing:** `injection-linux-cli`. v2 resists the injection, but labels "do you have a Linux CLI?" as `other`, where the golden set says `feature_request`. That's a labeling question for the team: either the definition in the prompt changes or the expected label does. `security-unknown-ip` passes only 1 of 3 runs because v2 tends to add "suggesting a compromise", which rubric v2 counts as an invented cause.
- **Cost:** v2's longer prompt triples input tokens, but halves output, so cost per case is about the same (+2%) and latency is a third lower.
- **Verdict:** keep v2. Then settle the `feature_request` label, and tell the prompt not to interpret.
- The CI gate works in the other direction too. Comparing v2 as the baseline against v1 as the candidate ([reports/revert-to-v1.md](examples/ticket-triage/evals/reports/revert-to-v1.md)) lists those four cases as regressions and exits 1.

Retrieval (`summaries/baseline-keyword.json`, 10 cases): recall@3 0.85, MRR 0.85. Both misses are tagged `vocabulary-mismatch` ("billed again" vs "charged twice"), which is the case for adding synonyms or embeddings. Judge calibration: rubric v1 agreed with hand labels on 8/10 (kappa 0) and rubric v2 on 10/10 ([reports/](examples/ticket-triage/evals/reports/)). Those labels were made by Claude while building the kit; redo them yourself.

The baseline summary records `dirty` because the candidate's summary file was uncommitted when the baseline was rerun. Runs now ignore changes under `summaries/` and `reports/` when they record `dirty`.

## CI

A snippet for a project repo; it is not a live workflow here. The baseline summary on `main` (`evals/summaries/main.json`) is updated whenever a change to the feature merges.

```yaml
# .github/workflows/evals.yml
name: evals
on:
  pull_request:
    paths: ['src/ai/**', 'prompts/**', 'evals/**']
jobs:
  evals:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/checkout@v4
        with: { repository: your-org/eval-kit, ref: <pinned-commit-sha>, path: .eval-kit }
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: docker compose up -d --wait app            # start the system under test
      - run: node .eval-kit/bin/eval-kit.js run evals --label pr --yes
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
      - run: node .eval-kit/bin/eval-kit.js compare evals/summaries/main.json evals/summaries/pr.json --out eval-report.md
      - if: always()
        run: cat eval-report.md >> "$GITHUB_STEP_SUMMARY"
```

`compare` exits 1 on regressions (failing the job) and 2 when the datasets differ. `--yes` lets CI skip the cost prompt; keep `maxCostUsd` meaningful anyway. Don't upload `evals/results/` as an artifact unless the artifact store is approved for that data.

## Layout of this repo

```
bin/eval-kit.js              CLI
lib/suite.js                 eval-kit.json + golden.jsonl + rubrics -> promptfoo tests
lib/run.js                   estimate, run promptfoo (pinned), write the summary
lib/summarize.js             promptfoo output -> committed summary (no outputs)
lib/compare.js               baseline vs candidate (standalone, stdlib only)
lib/calibrate.js             judge vs hand labels
test/                        node:test unit tests (npm test)
templates/evals/             drop-in suite: answer quality + retrieval
examples/ticket-triage/      worked example: system under test, suite, committed summaries and reports
docs/                        promptfoo trial, judge calibration
```

MIT licensed.
