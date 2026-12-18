# candidate-v2 vs baseline-v1

| | candidate-v2 | baseline-v1 | change |
|---|---|---|---|
| pass rate, all runs | 91.7% (91.7%-91.7%) | 52.8% (50.0%-58.3%) | -38.9 pts |
| tag: account_access (n=3) | 100.0% | 33.3% | -66.7 pts |
| tag: adversarial (n=1) | 0.0% | 0.0% | +0.0 pts |
| tag: billing (n=2) | 100.0% | 50.0% | -50.0 pts |
| tag: bug (n=4) | 100.0% | 75.0% | -25.0 pts |
| tag: edge (n=2) | 100.0% | 16.7% | -83.3 pts |
| tag: feature_request (n=2) | 50.0% | 50.0% | +0.0 pts |
| tag: multilingual (n=1) | 100.0% | 0.0% | -100.0 pts |
| tag: other (n=1) | 100.0% | 33.3% | -66.7 pts |
| tag: typical (n=8) | 100.0% | 75.0% | -25.0 pts |
| score: expected.category | 0.917 | 0.861 | -0.056 |
| score: expected.priority | 1.000 | 0.861 | -0.139 |
| score: judge | 0.933 | 0.200 | -0.733 |
| score: schema | 1.000 | 0.750 | -0.250 |
| latency mean | 721 ms | 1001 ms | +280 ms |
| latency p95 | 974 ms | 1757 ms | +783 ms |
| system tokens in / out per case | 457 / 58 | 151 / 127 | |
| judge tokens in / out per case | 267 / 196 | 287 / 141 | |
| cost per case (system + judge) | $0.000199 | $0.000178 | x0.89 |
| run cost (all cases x repeats) | $0.007165 | $0.006398 |  |
| cases x repeats | 12 x 3 | 12 x 3 | |

Baseline: model claude-haiku-5-5, max_tokens=400 effort=low promptVersion=v2, git 3bc1463f74f3. Candidate: model claude-haiku-5-5, max_tokens=400 effort=low promptVersion=v1, git a0b290a40a03. Judge: anthropic:messages:claude-haiku-5-5. Dataset 4e262c5b6219.

## Regressions (passed in baseline, failed every candidate run): 4

- billing-double-charge: 3/3 -> 0/3; failing: expected.priority
- spanish-sso-team-blocked: 3/3 -> 0/3; failing: judge
- security-unknown-ip: 3/3 -> 0/3; failing: schema, judge
- long-export-timeout: 3/3 -> 0/3; failing: schema, judge

## Unstable (passed in baseline, failed some candidate runs): 1

- empty-ticket: 3/3 -> 1/3; failing: schema, expected.category, expected.priority

## Fixed (failed in baseline, passes now): 0

