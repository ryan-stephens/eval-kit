#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from '../lib/util.js';
import { loadSuite } from '../lib/suite.js';
import { estimate, printEstimate, runSuite, writeSummary, printRun } from '../lib/run.js';
import { main as compare } from '../lib/compare.js';
import { runCalibrate } from '../lib/calibrate.js';

const USAGE = `eval-kit <command>

  estimate  <suite>                       cost of a full run, before running it
  run       <suite> --label <name>        estimate, run promptfoo, write results/<name>/ and summaries/<name>.json
            [--repeat N] [--param key=value ...] [--concurrency N] [--first-n N] [--yes]
  summarize <suite> <promptfoo.json> --label <name> [--repeat N] [--param key=value ...]
  show      <summary.json>                print a summary
  compare   <baseline-summary.json> <candidate-summary.json> [--allow-dataset-change] [--out report.md]
  calibrate sheet <promptfoo.json> [--n 10] [--seed 1] [--out sheet.jsonl]
  calibrate score <sheet.jsonl> <promptfoo.json>

<suite> is a folder with eval-kit.json (or the path to that file).`;

const [cmd, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);
try {
  process.exitCode = (() => {
    switch (cmd) {
      case 'estimate': {
        const e = estimate(loadSuite(need(args._[0])), args.repeat ? { repeat: Number(args.repeat) } : {});
        printEstimate(e);
        return e.total != null && e.total > e.max ? 3 : 0;
      }
      case 'run':
        return runSuite(loadSuite(need(args._[0])), args);
      case 'summarize': {
        const suite = loadSuite(need(args._[0]));
        return writeSummary(suite, need(args._[1]), { label: need(args.label), repeat: Number(args.repeat ?? suite.repeat), params: args.param });
      }
      case 'show':
        printRun(JSON.parse(readFileSync(need(args._[0]), 'utf8')));
        return 0;
      case 'compare':
        return compare(rest);
      case 'calibrate':
        return runCalibrate(args);
      default:
        console.log(USAGE);
        return cmd ? 2 : 0;
    }
  })();
} catch (err) {
  console.error(err.message);
  process.exitCode = 2;
}

function need(v) {
  if (v === undefined || v === true) {
    console.error(USAGE);
    process.exit(2);
  }
  return v;
}
