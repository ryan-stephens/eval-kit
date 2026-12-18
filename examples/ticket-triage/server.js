// Tiny HTTP front for the example system under test.
//   POST /triage  {"ticket": "..."}  -> {result, raw?, model, promptVersion, usage}
//   POST /search  {"query": "...", "k": 3} -> {ids: [...]}   (help-article retrieval, no model call)
// Run: PROMPT_VERSION=v1 node examples/ticket-triage/server.js
import { createServer } from 'node:http';
import { triage, PROMPT_VERSION } from './triage.js';
import { search } from './search.js';

const port = Number(process.env.PORT ?? 8787);

createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  try {
    let data = '';
    for await (const chunk of req) data += chunk;
    const body = data ? JSON.parse(data) : {};
    if (req.method === 'POST' && req.url === '/triage') return send(200, await triage(String(body.ticket ?? '')));
    if (req.method === 'POST' && req.url === '/search') return send(200, { ids: search(String(body.query ?? ''), Number(body.k ?? 3)) });
    send(404, { error: 'not found' });
  } catch (err) {
    send(500, { error: err.message });
  }
}).listen(port, () => console.log(`ticket-triage (prompt ${PROMPT_VERSION}) listening on http://localhost:${port}`));
