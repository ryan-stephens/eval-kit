# Judge calibration: rubric v1, run candidate-v2

Hand labels for 10 sampled judged runs (labeled by Claude while building the kit, blind to the judge verdicts; redo them yourself before relying on this). Produced by:

```
eval-kit calibrate sheet results/candidate-v2/promptfoo.json --n 10
eval-kit calibrate score results/candidate-v2/promptfoo.calibration-sheet.jsonl results/candidate-v2/promptfoo.json
```

```
Labeled runs: 10
Agreement: 80% (8/10)   Cohen's kappa: 0.00

|             | judge pass | judge fail |
|-------------|-----------:|-----------:|
| human pass  |          8 |          0 |
| human fail  |          2 |          0 |

Disagreements:
- security-unknown-ip#2: human fail, judge pass (adds an inferred cause (account compromise) the ticket does not state; rule 3)
- security-unknown-ip#1: human fail, judge pass (adds an inferred cause (account compromise) the ticket does not state; rule 3)

Judge agrees on fewer than 9 in 10: tighten the rubric (or change the judge model) and recalibrate before trusting judged scores.
```

The judge passed summaries that add an inferred cause ("indicating a likely account compromise"), which rule 3 of the rubric forbids. Kappa is 0 because the judge passed all 10. Next: rubric v2 spells out that interpretations count as invented, then rerun and recalibrate.
