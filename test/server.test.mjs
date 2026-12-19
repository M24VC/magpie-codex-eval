import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import test from 'node:test';
import { startServer } from '../lib/server.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/analyze.json', import.meta.url), 'utf8'));
const fingerprintText = fixture[0].outputs[0].text;
const pelicanHtml = '<!doctype html><h1>pelican</h1>';
const pelicanAnswer = '```html\n' + pelicanHtml + '\n```';

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function mockMagpie() {
  const requests = [];
  const { server, url } = await listen(async (req, res) => {
    if (req.url === '/v1/magpie/accounts?models=1') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [
        { provider: 'codex', providerName: 'Codex', id: 'u1', pin: 'codex/u1', kind: 'account', label: 'Seat A', user: 'u1', on: true, models: ['gpt-6.1-sol', 'pelican-model', 'fp-model'] },
        { provider: 'codex', id: 'k1', pin: 'codex/k1', kind: 'key', label: 'Key B', on: false, models: ['gpt-6.1-sol'] },
      ] }));
      return;
    }
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [
        { id: 'codex/gpt-6.1-sol', display_name: 'GPT 6.1', reasoning_levels: ['low', 'high'] },
        { id: 'codex/pelican-model', display_name: 'Pelican' },
        { id: 'codex/fp-model', display_name: 'Fingerprint' },
      ] }));
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    requests.push({ url: req.url, headers: req.headers, body });
    if (req.url === '/v1/responses') {
      let answer = '答案是 21';
      if (body.model === 'codex/pelican-model') answer = pelicanAnswer;
      if (body.model === 'codex/fp-model') answer = fingerprintText;
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'x-magpie-provider': 'codex',
        'x-magpie-model': body.model.split('/')[1],
      });
      res.end(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: answer })}\n\n` +
        `data: ${JSON.stringify({ type: 'response.completed', response: { status: 'completed', output: [], usage: { input_tokens: 100, output_tokens: 20, output_tokens_details: { reasoning_tokens: 5 } } } })}\n\n`);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  return { server, url, requests };
}

async function waitForJob(base, token, jobId) {
  for (let i = 0; i < 120; i++) {
    const response = await fetch(`${base}/api/state`, { headers: { 'x-codex-eval-token': token } });
    assert.equal(response.status, 200);
    const state = await response.json();
    if (state.id === jobId && !state.running) return state;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for job');
}

test('page service lists accounts and runs all three pinned evaluations', async () => {
  const magpie = await mockMagpie();
  const plugin = await startServer({ port: 0, gatewayOptions: { gatewayUrl: magpie.url, apiKey: 'fixture-gateway-key', requestMode: 'responses' } });
  const base = plugin.url.replace(/\/$/, '');
  try {
    const htmlResponse = await fetch(`${base}/`);
    assert.equal(htmlResponse.status, 200);
    assert.match(htmlResponse.headers.get('content-security-policy'), /default-src 'none'/);
    const html = await htmlResponse.text();
    const token = html.match(/name="codex-eval-token" content="([a-f0-9]+)"/)?.[1];
    assert.ok(token);
    assert.equal(html.includes('__CODEX_EVAL_TOKEN__'), false);
    const headers = { 'x-codex-eval-token': token };
    assert.equal((await fetch(`${base}/api/catalog`)).status, 403);
    assert.equal((await fetch(`${base}/api/catalog`, { headers: { 'x-codex-eval-token': 'bad' } })).status, 403);
    const catalogResponse = await fetch(`${base}/api/catalog`, { headers });
    assert.equal(catalogResponse.status, 200);
    const catalog = await catalogResponse.json();
    assert.equal(catalog.accounts.length, 2);
    assert.deepEqual(catalog.accounts[0].models, ['codex/gpt-6.1-sol', 'codex/pelican-model', 'codex/fp-model']);
    assert.equal(catalog.accounts[1].on, false);
    assert.equal(catalog.models[0].name, 'GPT 6.1');
    assert.equal(catalog.fingerprint.model_count, 84);

    const badRun = await fetch(`${base}/api/run`, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ account: 'codex/u1', model: 'codex/not-owned', test: 'candy', runs: 1 }),
    });
    assert.equal(badRun.status, 400);

    const startRun = async (body) => {
      const response = await fetch(`${base}/api/run`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      assert.equal(response.status, 202, await response.clone().text());
      return response.json();
    };

    const candyJob = await startRun({ account: 'codex/u1', model: 'codex/gpt-6.1-sol', test: 'candy', runs: 2, requestMode: 'responses' });
    const candy = await waitForJob(base, token, candyJob.id);
    assert.equal(candy.error, '');
    assert.equal(candy.result.correct, 2);
    assert.equal(candy.result.graded, 2);
    assert.equal(candy.result.accuracy, 1);
    assert.equal(candy.result.records.length, 2);
    const candyRequests = magpie.requests.filter((request) => request.body.model === 'codex/gpt-6.1-sol');
    assert.equal(candyRequests.length, 2);
    assert.equal(candyRequests.every((request) => request.headers['x-magpie-account'] === 'codex/u1'), true);
    assert.equal(candyRequests.every((request) => request.headers.authorization === 'Bearer fixture-gateway-key'), true);
    assert.notEqual(candyRequests[0].headers['x-magpie-session'], candyRequests[1].headers['x-magpie-session']);

    const pelicanJob = await startRun({ account: 'codex/u1', model: 'codex/pelican-model', test: 'pelican', variant: 'original' });
    const pelican = await waitForJob(base, token, pelicanJob.id);
    assert.equal(pelican.result.kind, 'pelican');
    assert.equal(pelican.result.error, undefined);
    assert.equal(pelican.result.page, undefined);
    assert.match(pelican.previewId, /^[a-f0-9]{48}$/);
    const previewResponse = await fetch(`${base}/api/preview/${pelican.previewId}`, { headers });
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json();
    assert.equal(preview.kind, 'original');
    assert.match(preview.html, /<h1>pelican<\/h1>/);
    assert.equal((await fetch(`${base}/api/preview/${'0'.repeat(48)}`, { headers })).status, 404);

    const fpJob = await startRun({ account: 'codex/u1', model: 'codex/fp-model', test: 'fingerprint' });
    const fp = await waitForJob(base, token, fpJob.id);
    assert.equal(fp.error, '');
    assert.equal(fp.result.samples.length, 3);
    assert.equal(fp.result.samples.every((sample) => sample.valid), true);
    assert.equal(fp.result.attribution.used_outputs, 3);
    assert.equal(fp.result.attribution.results.length, 8);
    assert.ok(['match', 'differs'].includes(fp.result.verdict.code));
    const fpRequests = magpie.requests.filter((request) => request.body.model === 'codex/fp-model');
    assert.equal(fpRequests.length, 3);
    assert.equal(fpRequests.every((request) => request.headers['x-magpie-account'] === 'codex/u1'), true);

    const chatResponse = await fetch(`${base}/api/run`, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ account: 'codex/k1', model: 'codex/gpt-6.1-sol', test: 'candy', runs: 1, requestMode: 'chat' }),
    });
    assert.equal(chatResponse.status, 202);
    const chatJob = await chatResponse.json();
    assert.equal(chatJob.requestMode, 'chat');
    assert.equal(chatJob.account.on, false);
    const chatState = await waitForJob(base, token, chatJob.id);
    assert.equal(chatState.result.failed, 1);
    assert.match(chatState.result.records[0].error, /HTTP 404/);
  } finally {
    await plugin.close();
    await new Promise((resolve) => magpie.server.close(resolve));
  }
});

test('fingerprint bank endpoints report and refresh metadata', async () => {
  let info = { built_at: '2026-12-18T17:45:14.810Z', revision: 'sha256:old', model_count: 84, source: 'bundled', checking: false };
  const plugin = await startServer({
    port: 0,
    fingerprintOptions: {
      info: () => info,
      refresh: async () => {
        info = { ...info, built_at: '2026-12-19T00:00:00.000Z', revision: 'sha256:new', source: 'online' };
        return { updated: true };
      },
    },
  });
  const base = plugin.url.replace(/\/$/, '');
  try {
    const html = await (await fetch(`${base}/`)).text();
    const token = html.match(/name="codex-eval-token" content="([a-f0-9]+)"/)?.[1];
    const headers = { 'x-codex-eval-token': token };
    const before = await (await fetch(`${base}/api/fingerprint`, { headers })).json();
    assert.equal(before.revision, 'sha256:old');
    const response = await fetch(`${base}/api/fingerprint/refresh`, { method: 'POST', headers });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.updated, true);
    assert.equal(result.fingerprint.revision, 'sha256:new');
    assert.equal((await fetch(`${base}/api/fingerprint`)).status, 403);
  } finally {
    await plugin.close();
  }
});

test('canceling a running evaluation aborts its pinned request', async () => {
  let aborted = false;
  const gateway = {
    async listAccounts() { return [{ pin: 'codex/seat-a', label: 'Seat A', provider: 'codex', providerName: 'Codex', kind: 'account', on: true, models: ['codex/gpt-6.1-sol'] }]; },
    async listModels() { return [{ id: 'codex/gpt-6.1-sol', name: 'GPT', provider: 'codex', efforts: [] }]; },
    generate({ signal }) {
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => { aborted = true; reject(signal.reason || new DOMException('Aborted', 'AbortError')); }, { once: true });
      });
    },
  };
  const plugin = await startServer({ port: 0, gateway });
  const base = plugin.url.replace(/\/$/, '');
  try {
    const html = await (await fetch(`${base}/`)).text();
    const token = html.match(/name="codex-eval-token" content="([a-f0-9]+)"/)?.[1];
    const headers = { 'x-codex-eval-token': token, 'content-type': 'application/json' };
    const started = await fetch(`${base}/api/run`, {
      method: 'POST', headers,
      body: JSON.stringify({ account: 'codex/seat-a', model: 'codex/gpt-6.1-sol', test: 'candy', runs: 1 }),
    });
    assert.equal(started.status, 202);
    const job = await started.json();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const canceled = await fetch(`${base}/api/cancel`, { method: 'POST', headers });
    assert.equal(canceled.status, 202);
    const state = await waitForJob(base, token, job.id);
    assert.equal(state.canceled, true);
    assert.equal(aborted, true);
    assert.equal(state.result.records[0].status, 'canceled');
  } finally {
    await plugin.close();
  }
});
