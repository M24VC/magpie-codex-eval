import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const USER_AGENT = 'magpie-codex-eval/0.1.0';
export const REQUEST_MODES = ['responses', 'chat'];

export function accountHeader(account) {
  const value = typeof account === 'string' ? account : account?.pin || account?.id || '';
  return /^[\x20-\x7e]*$/.test(value) ? value : encodeURIComponent(value);
}

function decodeHeaderValue(value) {
  if (!value || /^[\x00-\x7f]*$/.test(value)) return value || undefined;
  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code > 0xff) return value;
    bytes[i] = code;
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return value; }
}

export function localGateway(value) {
  let text = String(value || '').trim();
  if (!text) return 'http://127.0.0.1:3425';
  if (!/^https?:\/\//i.test(text)) text = `http://${text}`;
  const url = new URL(text);
  if (['0.0.0.0', '[::]'].includes(url.hostname)) url.hostname = '127.0.0.1';
  if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('只允許連線到本機 Magpie Gateway，不會把呼叫金鑰送到遠端位址。');
  }
  return url.origin;
}

export function defaultConfigDir(env = process.env) {
  return env.MAGPIE_CONFIG_DIR || (env.XDG_CONFIG_HOME ? join(env.XDG_CONFIG_HOME, 'magpie') : join(homedir(), '.config', 'magpie'));
}

async function jsonFile(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error('無法讀取 Magpie 設定檔；請檢查設定資料夾權限與格式。');
  }
}

function statusError(message, status) {
  return Object.assign(new Error(message), { status });
}

function safeMessage(value, key) {
  const raw = typeof value === 'string' ? value : value?.error?.message || value?.message || '';
  return String(raw).replaceAll(key || '\u0000', '[redacted]').slice(0, 400);
}

function retryable(status) {
  return status === 408 || status === 429 || status >= 500;
}

export function normalizeUsage(value) {
  if (!value || typeof value !== 'object') return { inputTokens: 0, outputTokens: 0, reasoningTokens: 0 };
  return {
    inputTokens: Number(value.input_tokens ?? value.prompt_tokens ?? 0) || 0,
    outputTokens: Number(value.output_tokens ?? value.completion_tokens ?? 0) || 0,
    reasoningTokens: Number(value.output_tokens_details?.reasoning_tokens ?? value.completion_tokens_details?.reasoning_tokens ?? value.reasoning_tokens ?? 0) || 0,
  };
}

function addUsage(total, next) {
  total.inputTokens += next.inputTokens;
  total.outputTokens += next.outputTokens;
  total.reasoningTokens += next.reasoningTokens;
  return total;
}

function textFromContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => typeof part === 'string' ? part : part?.text || part?.content || '').join('');
}

function responseTextFromOutput(output) {
  if (!Array.isArray(output)) return '';
  let text = '';
  for (const item of output) {
    if (item?.type !== 'message') continue;
    if (typeof item.content === 'string') { text += item.content; continue; }
    if (!Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part?.type === 'output_text' || part?.type === 'text') text += part.text || '';
    }
  }
  return text;
}

function parseResponsesPayload(payload, key) {
  if (payload?.error) {
    const error = new Error(`Magpie 模型錯誤：${safeMessage(payload, key) || '未知錯誤'}`);
    error.retryable = false;
    throw error;
  }
  if (payload?.status && payload.status !== 'completed') {
    const error = new Error(`模型回應未完成（${payload.status}）${payload.error ? `：${safeMessage(payload.error, key)}` : ''}`);
    error.retryable = true;
    throw error;
  }
  return { text: responseTextFromOutput(payload?.output), usage: normalizeUsage(payload?.usage) };
}

function parseChatPayload(payload, key) {
  if (payload?.error) {
    const error = new Error(`Magpie 模型錯誤：${safeMessage(payload, key) || '未知錯誤'}`);
    error.retryable = false;
    throw error;
  }
  const choice = payload?.choices?.[0];
  return { text: textFromContent(choice?.message?.content ?? choice?.delta?.content ?? ''), usage: normalizeUsage(payload?.usage) };
}

export function parseSSE(body, mode, key = '') {
  let text = '';
  let completed = false;
  let finalPayload = null;
  let usage = normalizeUsage();
  const items = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    let event;
    try { event = JSON.parse(data); }
    catch { continue; }
    if (event?.type === 'error' || event?.error) {
      const error = new Error(`Magpie 串流錯誤：${safeMessage(event, key) || '未知錯誤'}`);
      error.retryable = true;
      throw error;
    }
    if (mode === 'responses') {
      switch (event?.type) {
        case 'response.output_text.delta':
          if (typeof event.delta === 'string') text += event.delta;
          break;
        case 'response.output_item.done':
          if (event.item?.type === 'message') items.push(event.item);
          break;
        case 'response.completed':
        case 'response.incomplete':
        case 'response.failed':
          finalPayload = event.response;
          completed = true;
          break;
        default:
          break;
      }
    } else {
      const delta = event?.choices?.[0]?.delta?.content;
      if (typeof delta === 'string') text += delta;
      else if (Array.isArray(delta)) text += textFromContent(delta);
      if (event?.usage) usage = normalizeUsage(event.usage);
    }
    if (completed) break;
  }
  if (mode === 'responses') {
    if (!completed) {
      const error = new Error('模型回應串流在完成前中斷');
      error.retryable = true;
      throw error;
    }
    const parsed = parseResponsesPayload(finalPayload, key);
    const finalText = parsed.text || responseTextFromOutput(items) || text;
    return { text: finalText, usage: parsed.usage };
  }
  return { text, usage };
}

export function parseResponseBody(body, mode, contentType = '', key = '') {
  const trimmed = body.trim();
  if (!trimmed) {
    const error = new Error('模型未傳回任何內容');
    error.retryable = true;
    throw error;
  }
  if (trimmed.startsWith('{') || contentType.toLowerCase().includes('application/json')) {
    let payload;
    try { payload = JSON.parse(trimmed); }
    catch {
      const error = new Error('無法解析 Magpie 回應 JSON');
      error.retryable = true;
      throw error;
    }
    return mode === 'responses' ? parseResponsesPayload(payload, key) : parseChatPayload(payload, key);
  }
  return parseSSE(body, mode, key);
}

export function createGateway({ configDir, env = process.env, fetcher = fetch, gatewayKeyName, gatewayUrl, apiKey, requestMode = 'responses' } = {}) {
  const dir = configDir || defaultConfigDir(env);
  const mode = REQUEST_MODES.includes(requestMode) ? requestMode : 'responses';
  const selectedGatewayKeyName = gatewayKeyName === undefined || gatewayKeyName === '' ? env.MAGPIE_GATEWAY_KEY_NAME : gatewayKeyName;
  async function connection() {
    if (gatewayUrl) {
      return { base: localGateway(gatewayUrl), headers: { 'content-type': 'application/json', 'user-agent': USER_AGENT, ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) } };
    }
    const settings = await jsonFile(join(dir, 'settings.json'), {});
    const port = Number(settings.port ?? settings.gatewayPort ?? settings.listen);
    const configured = Number.isInteger(port) && port > 0 && port < 65_536 ? `127.0.0.1:${port}` : '';
    const base = localGateway(env.MAGPIE_ADDR || configured || '127.0.0.1:3425');
    let key = env.MAGPIE_API_KEY || env.MAGPIE_GATEWAY_KEY || '';
    if (!key) {
      const keys = await jsonFile(join(dir, 'caller-keys.json'), []);
      const enabled = Array.isArray(keys) ? keys.filter((item) => item && item.disabled !== true && item.enabled !== false) : [];
      if (selectedGatewayKeyName !== undefined && selectedGatewayKeyName !== '') {
        const matches = enabled.filter((item) => item.name === selectedGatewayKeyName);
        if (matches.length !== 1 || typeof matches[0]?.secret !== 'string' || !matches[0].secret) {
          throw statusError('指定的 Magpie 呼叫金鑰名稱不存在、未啟用或不唯一。', 400);
        }
        key = matches[0].secret;
      } else {
        key = enabled.find((item) => typeof item.secret === 'string' && item.secret)?.secret || '';
      }
    }
    const headers = { 'content-type': 'application/json', accept: 'application/json', 'user-agent': USER_AGENT };
    if (key) headers.authorization = `Bearer ${key}`;
    return { base, headers };
  }

  async function getJSON(path) {
    const { base, headers } = await connection();
    let response;
    try {
      response = await fetcher(`${base}${path}`, { headers, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      if (error?.name === 'TimeoutError') throw new Error('讀取 Magpie 目錄逾時；請確認 Gateway 正在執行。');
      throw new Error('無法連線本機 Magpie Gateway；請確認 Magpie 正在執行且 Gateway 已啟動。');
    }
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      const detail = safeMessage(body, '');
      await response.body?.cancel?.();
      if (response.status === 404 && path.startsWith('/v1/magpie/accounts')) {
        throw statusError('此 Magpie 版本尚未提供逐帳號列表 API（/v1/magpie/accounts），請更新 Magpie 後再試。', 404);
      }
      throw statusError(`Magpie 目錄讀取失敗（HTTP ${response.status}）${detail ? `：${detail}` : ''}`, response.status);
    }
    try { return await response.json(); }
    catch { throw new Error('Magpie 目錄回應不是有效 JSON。'); }
  }

  return {
    requestMode: mode,
    async listAccounts() {
      const payload = await getJSON('/v1/magpie/accounts?models=1');
      const rows = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
      return rows.filter((row) => row && typeof row.provider === 'string').map((row) => {
        const provider = row.provider;
        const pin = typeof row.pin === 'string' && row.pin ? row.pin : row.id ? `${provider}/${row.id}` : '';
        if (!pin) return null;
        const rawModels = Array.isArray(row.models) ? row.models.map((model) => typeof model === 'string' ? model : model?.id).filter(Boolean) : [];
        const models = [...new Set(rawModels.map((model) => model.startsWith(`${provider}/`) ? model : `${provider}/${model}`))];
        return {
          provider,
          providerName: row.providerName || row.provider,
          id: row.id || '',
          pin,
          kind: row.kind || 'account',
          label: row.label || row.user || row.id || row.pin,
          user: row.user || '',
          plan: row.plan || '',
          on: row.on !== false,
          models,
        };
      }).filter(Boolean);
    },
    async listModels() {
      const payload = await getJSON('/v1/models');
      return (Array.isArray(payload?.data) ? payload.data : []).map((model) => {
        const id = String(model?.id || '');
        const provider = id.split('/')[0] || '';
        const efforts = (Array.isArray(model?.reasoning_levels) ? model.reasoning_levels : (model?.supported_reasoning_levels || []).map((item) => item?.effort))
          .filter((value) => typeof value === 'string');
        return { id, name: String(model?.display_name || model?.name || id), provider, efforts };
      }).filter((model) => model.id.includes('/') && !model.id.startsWith('group/'));
    },
    async generate({ account, model, prompt, instructions = '', effort = '', signal }) {
      const { base, headers } = await connection();
      signal?.throwIfAborted?.();
      const session = randomUUID();
      const requestHeaders = {
        ...headers,
        accept: 'text/event-stream, application/json',
        'x-magpie-session': session,
        'x-magpie-account': accountHeader(account),
      };
      const responses = mode === 'responses';
      const body = responses
        ? { model, input: prompt, stream: true, store: false, ...(instructions ? { instructions } : {}), ...(effort ? { reasoning: { effort } } : {}) }
        : { model, messages: [...(instructions ? [{ role: 'system', content: instructions }] : []), { role: 'user', content: prompt }], stream: true };
      let response;
      try {
        response = await fetcher(`${base}/v1/${responses ? 'responses' : 'chat/completions'}`, {
          method: 'POST', headers: requestHeaders, body: JSON.stringify(body), signal, redirect: 'error',
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        const failure = new Error('無法連線本機 Magpie Gateway；請確認 Gateway 正在執行。');
        failure.retryable = true;
        throw failure;
      }
      const route = {
        provider: decodeHeaderValue(response.headers.get('x-magpie-provider')),
        model: decodeHeaderValue(response.headers.get('x-magpie-model')),
      };
      const raw = await response.text().catch((error) => { throw error; });
      if (!response.ok) {
        const detail = safeMessage(raw, headers.authorization?.replace(/^Bearer\s+/i, '') || '');
        const failure = new Error(`Magpie 回傳 HTTP ${response.status}${detail ? `：${detail}` : ''}`);
        failure.status = response.status;
        failure.retryable = retryable(response.status);
        throw failure;
      }
      const parsed = parseResponseBody(raw, mode, response.headers.get('content-type') || '', headers.authorization?.replace(/^Bearer\s+/i, '') || '');
      if (!parsed.text.trim()) {
        const failure = new Error('模型未傳回文字內容');
        failure.retryable = true;
        throw failure;
      }
      return { ...parsed, route };
    },
  };
}
