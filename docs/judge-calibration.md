# Judge calibration

An LLM judge is only useful if it agrees with you. Before trusting judged scores, and again after changing the rubric or the judge model, check about 10 of its verdicts against your own.

1. Run the suite once (`eval-kit run <suite> --label <name>`).
2. Make a labeling sheet from that run:

   ```
   node bin/eval-kit.js calibrate sheet <suite>/results/<name>/promptfoo.json --n 10
   ```

   This picks 10 judged runs (up to half of them ones the judge failed, so both verdicts get tested; `--seed` changes the pick) and writes `promptfoo.calibration-sheet.jsonl` next to the results. Each line has the case inputs (including its `criteria`) and the output, but not the judge's verdict, so you can't be anchored by it. The sheet holds outputs, so it stays in the gitignored `results/` folder.
3. Label each line yourself, against the same rubric file the judge used: set `"human_pass"` to `true` or `false`, and add a short `"note"` saying which rule a failed output breaks.
4. Score it:

   ```
   node bin/eval-kit.js calibrate score <suite>/results/<name>/promptfoo.calibration-sheet.jsonl <suite>/results/<name>/promptfoo.json
   ```

   This prints agreement, Cohen's kappa (agreement corrected for chance: 0 means no better than always giving the same verdict), a confusion matrix and each disagreement with your note.
5. Decide:
   - **9 or 10 out of 10:** rely on the judge for this rubric and judge model.
   - **Fewer:** read the disagreements. If the judge is too lenient or too strict about a rule, make that rule explicit in a new rubric file (`<name>.v2.md`, keeping v1), point `eval-kit.json` at it, rerun, and calibrate on a fresh sample. If the rubric is clear and the judge still disagrees, try a stronger judge model.
6. Commit the printed result (numbers and case ids, no outputs) next to the summaries, e.g. `reports/calibration-<rubric>.md`.

A rubric or judge change makes judged scores incomparable with earlier runs: `compare` warns when the rubric hashes or the judge differ. Rerun the baseline with the new rubric before comparing.

The worked example went through this loop once: [rubric v1](../examples/ticket-triage/evals/reports/calibration-rubric-v1.md) (8/10, judge too lenient about inferred causes), then [rubric v2](../examples/ticket-triage/evals/reports/calibration-rubric-v2.md) (10/10).
