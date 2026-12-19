import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createGateway, REQUEST_MODES } from './gateway.mjs';
import { CANDY_MAX_RUNS, runCandy, runFingerprint, runPelican } from './core.mjs';
import { fingerprintInfo, refreshFingerprintData } from './fingerprint.mjs';
import { pelicanVariants } from './prompts.mjs';

export const VERSION = '0.2.0';
const MAX_JSON = 64 * 1024;
const MAX_TEXT = 8000;
const UI_CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const resources = new Map([
  ['/', ['../ui/index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['../ui/index.html', 'text/html; charset=utf-8']],
  ['/app.mjs', ['../ui/app.mjs', 'text/javascript; charset=utf-8']],
  ['/style.css', ['../ui/style.css', 'text/css; charset=utf-8']],
  ['/icon.svg', ['../page/icon.svg', 'image/svg+xml']],
]);

function statusError(status, message) { return Object.assign(new Error(message), { status }); }

async function requestJSON(req, maxSize = MAX_JSON) {
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    throw statusError(415, '請求必須使用 application/json。');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxSize) throw statusError(413, '請求內容超過大小上限。');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw statusError(400, '請求 JSON 格式不正確。'); }
}

function clampText(value, limit = MAX_TEXT) {
  const text = String(value ?? '');
  return text.length > limit ? `${text.slice(0, limit)}\n…（內容過長，已截斷）` : text;
}

function emptyState() {
  return {
    id: null, running: false, canceled: false, test: null, account: null, model: null, requestMode: null,
    startedAt: null, endedAt: null, error: '', progress: { completed: 0, total: 0 }, records: [], samples: [], result: null, previewId: null,
  };
}

function cleanResult(result) {
  if (!result) return null;
  const copy = structuredClone(result);
  if (copy.kind === 'candy') {
    for (const record of copy.records || []) record.answer = clampText(record.answer);
  }
  if (copy.kind === 'fingerprint') {
    for (const sample of copy.samples || []) sample.text = clampText(sample.text);
    if (copy.attribution) {
      copy.attribution.results = (copy.attribution.results || []).slice(0, 8);
    }
  }
  if (copy.kind === 'pelican') {
    delete copy.page;
  }
  return copy;
}

export async function startServer({
  port = 3492, gateway, gatewayOptions = {}, signal,
  fingerprintOptions = {},
  gatewayFactory = (options) => createGateway(options),
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('外掛連接埠必須是 0–65535 的整數。');
  const token = randomBytes(32).toString('hex');
  const tokenBuffer = Buffer.from(token);
  const defaultMode = REQUEST_MODES.includes(gatewayOptions.requestMode) ? gatewayOptions.requestMode : 'responses';
  const gatewayFor = (mode) => gateway || gatewayFactory({ ...gatewayOptions, requestMode: mode });
  const fingerprint = {
    info: typeof fingerprintOptions.info === 'function' ? fingerprintOptions.info : fingerprintInfo,
    refresh: typeof fingerprintOptions.refresh === 'function' ? fingerprintOptions.refresh : refreshFingerprintData,
  };
  let state = emptyState();
  let controller = null;
  let previews = new Map();
  let closing = false;
  let actualPort = port;
  const sockets = new Set();

  const publicState = () => {
    const copy = structuredClone(state);
    if (copy.result) copy.result = cleanResult(copy.result);
    return copy;
  };

  function checkAvailable() {
    if (closing) throw statusError(503, '外掛服務正在關閉。');
    if (state.running) throw statusError(409, '已有一輪測試正在執行，請等待完成或先取消。');
  }

  async function validateRun(body) {
    if (!body || typeof body !== 'object') throw statusError(400, '測試參數格式不正確。');
    const test = String(body.test || '');
    if (!['candy', 'fingerprint', 'pelican'].includes(test)) throw statusError(400, '請選擇糖果題、指紋檢測或畫鵜鶘。');
    const pin = String(body.account || '').trim();
    const model = String(body.model || '').trim();
    if (!pin) throw statusError(400, '請選擇要測試的帳號。');
    if (!model || !model.includes('/')) throw statusError(400, '請選擇此帳號可用的模型。');
    const gateway = gatewayFor(defaultMode);
    const accounts = await gateway.listAccounts();
    const account = accounts.find((item) => item.pin === pin);
    if (!account) throw statusError(400, '找不到所選帳號；請重新整理帳號列表。');
    if (!account.models.includes(model)) throw statusError(400, '所選模型不在這個帳號的可用模型清單中。');
    const effort = String(body.effort || '').trim();
    if (effort.length > 40 || /[\u0000-\u001f]/.test(effort)) throw statusError(400, '推理強度格式不正確。');
    const requestMode = REQUEST_MODES.includes(body.requestMode) ? body.requestMode : defaultMode;
    const runs = test === 'candy' ? Math.min(CANDY_MAX_RUNS, Math.max(1, Number(body.runs) || 1)) : 1;
    const variant = test === 'pelican' && pelicanVariants[body.variant] ? body.variant : 'original';
    return { test, account, model, effort: test === 'fingerprint' ? '' : effort, runs, variant, requestMode };
  }

  function startJob(input) {
    controller = new AbortController();
    previews = new Map();
    state = {
      ...emptyState(),
      id: randomBytes(12).toString('hex'), running: true, test: input.test,
      account: { pin: input.account.pin, label: input.account.label, provider: input.account.provider, providerName: input.account.providerName, kind: input.account.kind, on: input.account.on },
      model: input.model, requestMode: input.requestMode, startedAt: Date.now(),
    };
    const jobSignal = controller.signal;
    const gateway = gatewayFor(input.requestMode);
    const onChange = (patch) => {
      if (jobSignal.aborted) return;
      if (patch.records) state.records = patch.records;
      if (patch.samples) state.samples = patch.samples;
      if (patch.progress) state.progress = patch.progress;
    };
    void (async () => {
      try {
        let result;
        if (input.test === 'candy') {
          result = await runCandy({ gateway, account: input.account, model: input.model, effort: input.effort, runs: input.runs, signal: jobSignal, onChange });
        } else if (input.test === 'fingerprint') {
          result = await runFingerprint({ gateway, account: input.account, model: input.model, signal: jobSignal, onChange });
        } else {
          result = await runPelican({ gateway, account: input.account, model: input.model, effort: input.effort, variant: input.variant, signal: jobSignal, onChange });
          if (result.page) {
            const previewId = randomBytes(24).toString('hex');
            previews.set(previewId, { kind: result.variant, html: result.page });
            state.previewId = previewId;
          }
        }
        state.result = result;
        if (jobSignal.aborted) state.canceled = true;
      } catch (error) {
        if (jobSignal.aborted) state.canceled = true;
        else state.error = String(error?.message || error || '測試失敗').slice(0, 500);
      } finally {
        state.running = false;
        state.endedAt = Date.now();
        if (controller?.signal === jobSignal) controller = null;
      }
    })();
  }

  const cors = (req) => req.headers.origin ? {
    'access-control-allow-origin': req.headers.origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, x-codex-eval-token',
    vary: 'Origin',
  } : {};
  const baseHeaders = () => ({
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', connection: 'close',
  });
  function reply(req, res, status, value, allowCors = true) {
    res.writeHead(status, { ...baseHeaders(), ...(allowCors ? cors(req) : {}), 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(value));
  }

  const server = http.createServer(async (req, res) => {
    const ownHosts = [`127.0.0.1:${actualPort}`, `localhost:${actualPort}`, `[::1]:${actualPort}`];
    if (!ownHosts.includes(String(req.headers.host || '').toLowerCase())) {
      return reply(req, res, 403, { error: '外掛只允許本機 Magpie 頁面存取。' }, false);
    }
    const ownOrigin = `http://${req.headers.host}`;
    if (req.headers.origin && !['null', ownOrigin].includes(req.headers.origin)) {
      return reply(req, res, 403, { error: '請求來源不被允許。' }, false);
    }
    if (closing) return reply(req, res, 503, { error: '外掛服務正在關閉。' });
    try {
      const url = new URL(req.url, ownOrigin);
      const path = url.pathname;
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...baseHeaders(), ...cors(req) });
        return res.end();
      }
      if (path === '/api/health' && req.method === 'GET') {
        return reply(req, res, 200, { ok: true, plugin: 'magpie-codex-eval', version: VERSION });
      }
      if (path.startsWith('/api/')) {
        const supplied = Buffer.from(String(req.headers['x-codex-eval-token'] || ''));
        if (supplied.length !== tokenBuffer.length || !timingSafeEqual(supplied, tokenBuffer)) {
          return reply(req, res, 403, { error: '外掛頁面憑證已失效，請重新開啟 Codex 評測頁面。' });
        }
        if (req.method === 'GET' && path === '/api/catalog') {
          const gateway = gatewayFor(defaultMode);
          const accounts = await gateway.listAccounts();
          let models = [];
          try { models = await gateway.listModels(); } catch { /* accounts already carry usable model IDs */ }
          return reply(req, res, 200, {
            accounts, models, requestMode: defaultMode, requestModes: REQUEST_MODES, version: VERSION,
            fingerprint: fingerprint.info(),
          });
        }
        if (req.method === 'GET' && path === '/api/fingerprint') return reply(req, res, 200, fingerprint.info());
        if (req.method === 'POST' && path === '/api/fingerprint/refresh') {
          const result = await fingerprint.refresh();
          return reply(req, res, 200, { updated: Boolean(result.updated), fingerprint: fingerprint.info() });
        }
        if (req.method === 'GET' && path === '/api/state') return reply(req, res, 200, publicState());
        if (req.method === 'POST' && path === '/api/run') {
          checkAvailable();
          const input = await validateRun(await requestJSON(req));
          checkAvailable();
          startJob(input);
          return reply(req, res, 202, publicState());
        }
        if (req.method === 'POST' && path === '/api/cancel') {
          if (controller) controller.abort();
          if (state.running) state.canceled = true;
          return reply(req, res, 202, publicState());
        }
        const preview = path.match(/^\/api\/preview\/([a-f0-9]{48})$/);
        if (req.method === 'GET' && preview) {
          const artwork = previews.get(preview[1]);
          if (!artwork) throw statusError(404, '預覽已過期，請重新執行畫鵜鶘。');
          return reply(req, res, 200, artwork);
        }
        return reply(req, res, 404, { error: '不存在的外掛接口。' });
      }
      const resource = resources.get(path);
      if (req.method !== 'GET' || !resource) return reply(req, res, 404, { error: '頁面不存在。' }, false);
      let body = await readFile(new URL(resource[0], import.meta.url));
      const html = resource[1].startsWith('text/html');
      if (html) body = Buffer.from(body.toString('utf8').replaceAll('__CODEX_EVAL_TOKEN__', token));
      res.writeHead(200, {
        ...baseHeaders(), ...(!html ? cors(req) : {}), 'content-type': resource[1],
        ...(html ? { 'content-security-policy': UI_CSP } : {}),
      });
      res.end(body);
    } catch (error) {
      if (!res.headersSent) reply(req, res, error.status || 500, { error: error.status ? error.message : `外掛服務發生錯誤：${String(error?.message || error).slice(0, 300)}` });
      else res.end();
    }
  });
  server.requestTimeout = 180_000;
  server.headersTimeout = 15_000;
  server.maxConnections = 64;
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve, reject) => {
    const onError = (error) => { server.removeListener('listening', onListening); reject(error); };
    const onListening = () => { server.removeListener('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
  actualPort = server.address().port;
  let closed = false;
  const close = () => {
    if (closed) return Promise.resolve();
    closed = true;
    closing = true;
    if (controller) controller.abort();
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => server.close(() => resolve()));
  };
  const stop = () => { void close(); };
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted) stop();
  return { port: actualPort, url: `http://127.0.0.1:${actualPort}/`, server, close };
}
