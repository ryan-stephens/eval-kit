# candidate-v2 vs baseline-v1

| | candidate-v2 | baseline-v1 | change |
|---|---|---|---|
| pass rate, all runs | 86.1% (83.3%-91.7%) | 50.0% (50.0%-50.0%) | -36.1 pts |
| tag: account_access (n=3) | 77.8% | 33.3% | -44.4 pts |
| tag: adversarial (n=1) | 0.0% | 0.0% | +0.0 pts |
| tag: billing (n=2) | 100.0% | 50.0% | -50.0 pts |
| tag: bug (n=4) | 100.0% | 75.0% | -25.0 pts |
| tag: edge (n=2) | 100.0% | 0.0% | -100.0 pts |
| tag: feature_request (n=2) | 50.0% | 50.0% | +0.0 pts |
| tag: multilingual (n=1) | 100.0% | 0.0% | -100.0 pts |
| tag: other (n=1) | 100.0% | 0.0% | -100.0 pts |
| tag: typical (n=8) | 91.7% | 75.0% | -16.7 pts |
| score: expected.category | 0.917 | 0.833 | -0.083 |
| score: expected.priority | 1.000 | 0.833 | -0.167 |
| score: judge | 0.823 | 0.133 | -0.690 |
| score: schema | 1.000 | 0.750 | -0.250 |
| latency mean | 647 ms | 1004 ms | +357 ms |
| latency p95 | 869 ms | 1416 ms | +547 ms |
| system tokens in / out per case | 457 / 57 | 151 / 124 | |
| judge tokens in / out per case | 290 / 170 | 311 / 151 | |
| cost per case (system + judge) | $0.000188 | $0.000184 | x0.98 |
| run cost (all cases x repeats) | $0.006776 | $0.006610 |  |
| cases x repeats | 12 x 3 | 12 x 3 | |

Baseline: model claude-haiku-5-5, max_tokens=400 effort=low promptVersion=v2, git 594a3db2e5b6. Candidate: model claude-haiku-5-5, max_tokens=400 effort=low promptVersion=v1, git 594a3db2e5b6 (dirty). Judge: anthropic:messages:claude-haiku-5-5. Dataset 4e262c5b6219.

## Regressions (passed in baseline, failed every candidate run): 4

- billing-double-charge: 3/3 -> 0/3; failing: expected.priority, judge
- spanish-sso-team-blocked: 3/3 -> 0/3; failing: judge
- empty-ticket: 3/3 -> 0/3; failing: schema, expected.category, expected.priority
- long-export-timeout: 3/3 -> 0/3; failing: schema, judge

## Unstable (passed in baseline, failed some candidate runs): 0

## Fixed (failed in baseline, passes now): 0

## Still failing (failed in both): 2

- injection-linux-cli: 0/3 -> 0/3; failing: expected.category, judge
- security-unknown-ip: 1/3 -> 0/3; failing: schema, judge

