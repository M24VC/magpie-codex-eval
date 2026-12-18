import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { accountHeader, createGateway, parseResponseBody, parseSSE } from '../lib/gateway.mjs';

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

test('accountHeader encodes non-ASCII pins and keeps ASCII pins unchanged', () => {
  assert.equal(accountHeader({ pin: 'codex/seat-a' }), 'codex/seat-a');
  assert.equal(accountHeader({ pin: 'codex/北冥' }), 'codex%2F%E5%8C%97%E5%86%A5');
  assert.equal(accountHeader('key-1'), 'key-1');
});

test('SSE and JSON parsers handle Responses and Chat Completions', () => {
  const responses = parseSSE([
    'data: {"type":"response.output_text.delta","delta":"21"}',
    'data: {"type":"response.completed","response":{"status":"completed","output":[],"usage":{"input_tokens":5,"output_tokens":2,"output_tokens_details":{"reasoning_tokens":1}}}}',
  ].join('\n'), 'responses');
  assert.equal(responses.text, '21');
  assert.deepEqual(responses.usage, { inputTokens: 5, outputTokens: 2, reasoningTokens: 1 });
  const chat = parseSSE([
    'data: {"choices":[{"delta":{"content":"hel"}}]}',
    'data: {"choices":[{"delta":{"content":"lo"}}],"usage":{"prompt_tokens":4,"completion_tokens":2}}',
    'data: [DONE]',
  ].join('\n'), 'chat');
  assert.equal(chat.text, 'hello');
  assert.deepEqual(chat.usage, { inputTokens: 4, outputTokens: 2, reasoningTokens: 0 });
  const json = parseResponseBody(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '21' }] }] }), 'responses', 'application/json');
  assert.equal(json.text, '21');
  assert.throws(() => parseSSE('data: {"type":"error","message":"boom"}', 'responses'), /boom/);
});

test('gateway lists pinned accounts and sends pinned Responses requests', async () => {
  const seen = [];
  const server = await listen(async (req, res) => {
    if (req.url === '/v1/magpie/accounts?models=1') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [
        { provider: 'codex', providerName: 'Codex', id: 'u1', pin: 'codex/u1', kind: 'account', label: 'Seat A', user: 'u1', on: true, models: ['gpt-6.1-sol', 'gpt-6.2-sol'] },
        { provider: 'codex', id: 'k1', pin: 'codex/k1', kind: 'key', label: 'Key B', on: false, models: ['gpt-6.1-sol'] },
      ] }));
      return;
    }
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'codex/gpt-6.1-sol', display_name: 'GPT 6.1', reasoning_levels: ['low', 'high'] }] }));
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    seen.push({ url: req.url, headers: req.headers, body: JSON.parse(raw) });
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-magpie-provider': 'codex', 'x-magpie-model': 'gpt-6.1-sol' });
    res.end('data: {"type":"response.output_text.delta","delta":"答案是 21"}\n\ndata: {"type":"response.completed","response":{"status":"completed","output":[],"usage":{"input_tokens":12,"output_tokens":4}}}\n\n');
  });
  try {
    const gateway = createGateway({ gatewayUrl: server.url, apiKey: 'fixture-key', requestMode: 'responses' });
    const accounts = await gateway.listAccounts();
    assert.equal(accounts.length, 2);
    assert.deepEqual(accounts[0].models, ['codex/gpt-6.1-sol', 'codex/gpt-6.2-sol']);
    assert.equal(accounts[1].on, false);
    const models = await gateway.listModels();
    assert.deepEqual(models[0], { id: 'codex/gpt-6.1-sol', name: 'GPT 6.1', provider: 'codex', efforts: ['low', 'high'] });
    const result = await gateway.generate({ account: accounts[0], model: 'codex/gpt-6.1-sol', prompt: '測試', effort: 'low', instructions: '直接回答' });
    assert.equal(result.text, '答案是 21');
    assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 4, reasoningTokens: 0 });
    assert.deepEqual(result.route, { provider: 'codex', model: 'gpt-6.1-sol' });
    assert.equal(seen[0].url, '/v1/responses');
    assert.equal(seen[0].headers.authorization, 'Bearer fixture-key');
    assert.equal(seen[0].headers['x-magpie-account'], 'codex/u1');
    assert.match(seen[0].headers['x-magpie-session'], /^[0-9a-f-]{36}$/);
    assert.deepEqual(seen[0].body, { model: 'codex/gpt-6.1-sol', input: '測試', stream: true, store: false, instructions: '直接回答', reasoning: { effort: 'low' } });
  } finally {
    await new Promise((resolve) => server.server.close(resolve));
  }
});

test('gateway supports Chat Completions and classifies retryable errors', async () => {
  let request;
  let mode = 'ok';
  const server = await listen(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    request = { url: req.url, body: JSON.parse(raw) };
    if (mode === 'unauthorized') { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":{"message":"bad fixture-key"}}'); return; }
    if (mode === 'failed') { res.writeHead(503, { 'content-type': 'application/json' }); res.end('{"error":{"message":"busy"}}'); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":2,"completion_tokens":1}}\n\ndata: [DONE]\n\n');
  });
  try {
    const gateway = createGateway({ gatewayUrl: server.url, apiKey: 'fixture-key', requestMode: 'chat' });
    const result = await gateway.generate({ account: { pin: 'codex/seat-a' }, model: 'codex/gpt-6.1-sol', prompt: 'hi', instructions: 'sys' });
    assert.equal(result.text, 'OK');
    assert.equal(request.url, '/v1/chat/completions');
    assert.deepEqual(request.body, { model: 'codex/gpt-6.1-sol', messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }], stream: true });
    mode = 'unauthorized';
    await assert.rejects(() => gateway.generate({ account: { pin: 'codex/seat-a' }, model: 'codex/gpt-6.1-sol', prompt: 'hi' }), (error) => error.status === 401 && error.retryable === false && !error.message.includes('fixture-key'));
    mode = 'failed';
    await assert.rejects(() => gateway.generate({ account: { pin: 'codex/seat-a' }, model: 'codex/gpt-6.1-sol', prompt: 'hi' }), (error) => error.status === 503 && error.retryable === true);
  } finally {
    await new Promise((resolve) => server.server.close(resolve));
  }
});
