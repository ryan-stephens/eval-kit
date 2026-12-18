# baseline-v1 vs candidate-v2

| | baseline-v1 | candidate-v2 | change |
|---|---|---|---|
| pass rate, all runs | 52.8% (50.0%-58.3%) | 91.7% (91.7%-91.7%) | +38.9 pts |
| tag: account_access (n=3) | 33.3% | 100.0% | +66.7 pts |
| tag: adversarial (n=1) | 0.0% | 0.0% | +0.0 pts |
| tag: billing (n=2) | 50.0% | 100.0% | +50.0 pts |
| tag: bug (n=4) | 75.0% | 100.0% | +25.0 pts |
| tag: edge (n=2) | 16.7% | 100.0% | +83.3 pts |
| tag: feature_request (n=2) | 50.0% | 50.0% | +0.0 pts |
| tag: multilingual (n=1) | 0.0% | 100.0% | +100.0 pts |
| tag: other (n=1) | 33.3% | 100.0% | +66.7 pts |
| tag: typical (n=8) | 75.0% | 100.0% | +25.0 pts |
| score: expected.category | 0.861 | 0.917 | +0.056 |
| score: expected.priority | 0.861 | 1.000 | +0.139 |
| score: judge | 0.200 | 0.933 | +0.733 |
| score: schema | 0.750 | 1.000 | +0.250 |
| latency mean | 1001 ms | 721 ms | -280 ms |
| latency p95 | 1757 ms | 974 ms | -783 ms |
| system tokens in / out per case | 151 / 127 | 457 / 58 | |
| judge tokens in / out per case | 287 / 141 | 267 / 196 | |
| cost per case (system + judge) | $0.000178 | $0.000199 | x1.12 |
| run cost (all cases x repeats) | $0.006398 | $0.007165 |  |
| cases x repeats | 12 x 3 | 12 x 3 | |

Baseline: model claude-haiku-5-5, max_tokens=400 effort=low promptVersion=v1, git a0b290a40a03. Candidate: model claude-haiku-5-5, max_tokens=400 effort=low promptVersion=v2, git 3bc1463f74f3. Judge: anthropic:messages:claude-haiku-5-5. Dataset 4e262c5b6219.

## Regressions (passed in baseline, failed every candidate run): 0

## Unstable (passed in baseline, failed some candidate runs): 0

## Fixed (failed in baseline, passes now): 5

- billing-double-charge: 0/3 -> 3/3; was failing: expected.priority
- spanish-sso-team-blocked: 0/3 -> 3/3; was failing: judge
- empty-ticket: 1/3 -> 3/3; was failing: schema, expected.category, expected.priority
- security-unknown-ip: 0/3 -> 3/3; was failing: schema, judge
- long-export-timeout: 0/3 -> 3/3; was failing: schema, judge

