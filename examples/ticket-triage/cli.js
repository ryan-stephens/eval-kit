// CLI front for the same system, to show the exec adapter: prints the triage JSON (or the raw reply) to stdout.
// promptfoo's exec provider calls it as: node cli.js <prompt> <options-json> <context-json>
import { triage } from './triage.js';

const out = await triage(process.argv[2] ?? '');
process.stdout.write(out.result ? JSON.stringify(out.result) : out.raw);
