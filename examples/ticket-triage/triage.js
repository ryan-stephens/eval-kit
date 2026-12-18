// The system under test: classify a support ticket with Claude. No SDK, Node stdlib only.
// The prompt version is picked by PROMPT_VERSION (v1 or v2) when the process starts, like a deployed config.
import { readFileSync } from 'node:fs';

export const MODEL = 'claude-haiku-5-5';
export const PARAMS = { max_tokens: 400, output_config: { effort: 'low' } };
export const PROMPT_VERSION = process.env.PROMPT_VERSION ?? 'v2';
const system = readFileSync(new URL(`./prompts/${PROMPT_VERSION}.md`, import.meta.url), 'utf8');

export async function triage(ticket) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, ...PARAMS, system, messages: [{ role: 'user', content: ticket || '(empty ticket)' }] }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${body.error?.message ?? 'request failed'}`);
  const text = body.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim()
    .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, '$1'); // tolerate a fenced reply
  let result = null;
  try { result = JSON.parse(text); } catch {}
  return {
    result, // parsed triage, or null when the model's reply was not JSON
    raw: result ? undefined : text,
    model: body.model,
    promptVersion: PROMPT_VERSION,
    usage: { input_tokens: body.usage.input_tokens, output_tokens: body.usage.output_tokens },
  };
}
