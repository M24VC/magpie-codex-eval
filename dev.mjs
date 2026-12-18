import http from 'node:http';
import { readFileSync } from 'node:fs';
import { startServer } from './lib/server.mjs';

const fixture = JSON.parse(readFileSync(new URL('./test/fixtures/analyze.json', import.meta.url), 'utf8'));
const fingerprintText = fixture[0].outputs[0].text;
const pelicanSvg = `<!doctype html><html><head><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef4ff;font-family:system-ui,sans-serif}
.scene{width:360px;height:230px;border-radius:18px;background:linear-gradient(#dceaff,#f8fbff);display:grid;place-items:center;overflow:hidden}
svg{width:300px;height:190px}
circle{animation:pedal 1.6s ease-in-out infinite alternate}
@keyframes pedal{from{transform:translateX(0)}to{transform:translateX(18px)}}
</style></head><body><div class="scene"><svg viewBox="0 0 300 190" role="img" aria-label="Demo pelican"><rect x="20" y="150" width="260" height="6" rx="3" fill="#9fb7df"/><circle cx="110" cy="140" r="36" fill="none" stroke="#315ad9" stroke-width="6"/><circle cx="210" cy="140" r="36" fill="none" stroke="#315ad9" stroke-width="6"/><path d="M110 140 L165 80 L210 140" fill="none" stroke="#315ad9" stroke-width="6" stroke-linecap="round"/><ellipse cx="150" cy="82" rx="44" ry="28" fill="#fff" stroke="#17243a" stroke-width="5"/><path d="M188 80 L245 91 L188 100 Z" fill="#f2a03d" stroke="#17243a" stroke-width="5" stroke-linejoin="round"/><circle cx="172" cy="76" r="4" fill="#17243a"/><path d="M130 78 Q150 52 178 66" fill="none" stroke="#17243a" stroke-width="5" stroke-linecap="round"/></svg></div></body></html>`;
const pelicanAnswer = '```html\n' + pelicanSvg + '\n```';
const candyAnswers = ['21', '21', '121', '21', '20'];
let candyCall = 0;

function sendJson(res, value) {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
}

function sendSSE(res, model, answer) {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'x-magpie-provider': 'codex',
    'x-magpie-model': model.split('/')[1],
  });
  res.end(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: answer })}\n\n` +
    `data: ${JSON.stringify({ type: 'response.completed', response: { status: 'completed', output: [], usage: { input_tokens: 120, output_tokens: 24, output_tokens_details: { reasoning_tokens: 6 } } } })}\n\n`);
}

const magpie = http.createServer(async (req, res) => {
  if (req.url === '/v1/magpie/accounts?models=1') {
    return sendJson(res, { object: 'list', data: [
      { provider: 'codex', providerName: 'Codex', id: 'seat-a', pin: 'codex/seat-a', kind: 'account', label: 'Demo Seat A', user: 'demo-a@example.invalid', plan: 'Pro', on: true, models: ['gpt-6.1-sol', 'gpt-6.2-sol', 'pelican-model', 'fp-model'] },
      { provider: 'codex', providerName: 'Codex', id: 'key-b', pin: 'codex/key-b', kind: 'key', label: 'Demo Key B', on: false, models: ['gpt-6.1-sol'] },
    ] });
  }
  if (req.url === '/v1/models') {
    return sendJson(res, { data: [
      { id: 'codex/gpt-6.1-sol', display_name: 'GPT 6.1 Sol', reasoning_levels: ['minimal', 'low', 'medium', 'high', 'xhigh'] },
      { id: 'codex/gpt-6.2-sol', display_name: 'GPT 6.2 Sol', reasoning_levels: ['low', 'medium', 'high'] },
      { id: 'codex/pelican-model', display_name: 'Pelican Demo' },
      { id: 'codex/fp-model', display_name: 'Fingerprint Demo' },
    ] });
  }
  if (req.method !== 'POST') { res.writeHead(404); return res.end(); }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw || '{}');
  if (req.url === '/v1/chat/completions') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-magpie-provider': 'codex', 'x-magpie-model': String(body.model || '').split('/')[1] || '' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '21' } }], usage: { prompt_tokens: 100, completion_tokens: 20 } })}\n\ndata: [DONE]\n\n`);
    return;
  }
  if (req.url !== '/v1/responses') { res.writeHead(404); return res.end(); }
  const model = String(body.model || '');
  if (model === 'codex/pelican-model') return sendSSE(res, model, pelicanAnswer);
  if (model === 'codex/fp-model') return sendSSE(res, model, fingerprintText);
  return sendSSE(res, model, candyAnswers[candyCall++ % candyAnswers.length]);
});

await new Promise((resolve) => magpie.listen(0, '127.0.0.1', resolve));
const magpieUrl = `http://127.0.0.1:${magpie.address().port}`;
const port = process.env.CODEX_EVAL_PORT === undefined ? 3492 : Number(process.env.CODEX_EVAL_PORT);
const plugin = await startServer({ port, gatewayOptions: { gatewayUrl: magpieUrl, apiKey: 'demo-key', requestMode: 'responses' } });
console.log(`Codex Eval demo: ${plugin.url}`);
console.log('Mock Magpie gateway is local only. Press Ctrl+C to stop.');
const shutdown = async () => {
  await plugin.close();
  await new Promise((resolve) => magpie.close(resolve));
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
