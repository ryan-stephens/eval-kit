import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

// Hash text with line endings normalized, so a CRLF checkout hashes the same as LF.
export const sha256 = (text) => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

// JSON with sorted keys, so the same case always hashes the same.
export const canonical = (v) =>
  Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
  : JSON.stringify(v);

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// Nearest-rank percentile.
export function percentile(xs, p) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

export function gitInfo(cwd) {
  try {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    // Dirty = uncommitted changes other than eval summaries and reports, which runs themselves produce.
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n')
      .some((l) => l.trim() && !/\/(summaries|reports)\//.test(l));
    return { sha, dirty };
  } catch {
    return { sha: null, dirty: null };
  }
}

// --key value / --flag / --param k=v (repeatable) / positionals.
export function parseArgs(argv) {
  const out = { _: [], param: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const [key, inline] = a.slice(2).split(/=(.*)/s);
    const next = argv[i + 1];
    const value = inline ?? (next !== undefined && !next.startsWith('--') ? (i++, next) : true);
    if (key === 'param') {
      const [k, v] = String(value).split(/=(.*)/s);
      out.param[k] = v ?? '';
    } else out[key] = value;
  }
  return out;
}

export const usd = (n) => (n == null ? 'n/a' : n < 0.01 ? `$${n.toFixed(5)}` : `$${n.toFixed(4)}`);
export const pct = (n) => (n == null ? 'n/a' : `${(n * 100).toFixed(1)}%`);
