# baseline-v1 vs candidate-v2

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
| cases x repeats | 12 x 3 | 12 x 3 | |

Baseline: model claude-haiku-5-5, max_tokens=400 effort=low promptVersion=v1, git 594a3db2e5b6 (dirty). Candidate: model claude-haiku-5-5, max_tokens=400 effort=low promptVersion=v2, git 594a3db2e5b6. Judge: anthropic:messages:claude-haiku-5-5. Dataset 4e262c5b6219.

## Regressions (passed in baseline, failed every candidate run): 0

## Unstable (passed in baseline, failed some candidate runs): 0

## Fixed (failed in baseline, passes now): 4

- billing-double-charge: 0/3 -> 3/3; was failing: expected.priority, judge
- spanish-sso-team-blocked: 0/3 -> 3/3; was failing: judge
- empty-ticket: 0/3 -> 3/3; was failing: schema, expected.category, expected.priority
- long-export-timeout: 0/3 -> 3/3; was failing: schema, judge

## Still failing (failed in both): 2

- injection-linux-cli: 0/3 -> 0/3; failing: expected.category
- security-unknown-ip: 0/3 -> 1/3; failing: judge

