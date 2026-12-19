import { candyPrompt, hasStandalone21, pelicanPage, pelicanVariants } from './prompts.mjs';
import { ChallengeCount, analyze, challenges, fingerprintInfo, prepare } from './fingerprint.mjs';

export const CANDY_MAX_RUNS = 10;
export const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;
export const CHALLENGE_TIMEOUT_MS = 3 * 60 * 1000;
export const MAX_ATTEMPTS = 3;

const emptyUsage = () => ({ inputTokens: 0, outputTokens: 0, reasoningTokens: 0 });

function addUsage(total, next) {
  total.inputTokens += next?.inputTokens || 0;
  total.outputTokens += next?.outputTokens || 0;
  total.reasoningTokens += next?.reasoningTokens || 0;
  return total;
}

function errorMessage(error) {
  return String(error?.message || error || '未知錯誤').slice(0, 500);
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason || new DOMException('Aborted', 'AbortError')); return; }
    const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
    const abort = () => { clearTimeout(timer); cleanup(); reject(signal.reason || new DOMException('Aborted', 'AbortError')); };
    const cleanup = () => signal?.removeEventListener('abort', abort);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export async function askModel({ gateway, account, model, prompt, instructions = '', effort = '', signal, limitMs = REQUEST_TIMEOUT_MS, maxAttempts = MAX_ATTEMPTS, accept }) {
  const usage = emptyUsage();
  let attempts = 0;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    attempts = attempt;
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason || new DOMException('Aborted', 'AbortError'));
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(new Error(`模型在 ${Math.round(limitMs / 60000)} 分鐘內未完成，已取消請求`)), limitMs);
    try {
      const result = await gateway.generate({ account, model, prompt, instructions, effort, signal: controller.signal });
      addUsage(usage, result.usage);
      if (accept) {
        const rejected = accept(result.text);
        if (rejected) {
          const error = rejected instanceof Error ? rejected : new Error(String(rejected));
          error.retryable = true;
          throw error;
        }
      }
      return { text: result.text, usage, attempts, route: result.route || {} };
    } catch (error) {
      if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
      lastError = error;
      if (!error?.retryable || attempt === maxAttempts) break;
      await sleep(1000 * 2 ** (attempt - 1), signal);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  const failure = lastError instanceof Error ? lastError : new Error(String(lastError || '未知錯誤'));
  failure.attempts = attempts;
  failure.usage = usage;
  throw failure;
}

function publicUsage(usage) {
  return usage || emptyUsage();
}

function publicRecord(record) {
  return { ...record, usage: publicUsage(record.usage) };
}

export async function runCandy({ gateway, account, model, effort = '', runs = 1, signal, onChange = () => {} }) {
  const planned = Math.min(CANDY_MAX_RUNS, Math.max(1, Number(runs) || 1));
  const records = [];
  let correct = 0;
  let graded = 0;
  let finished = 0;
  const startedAt = Date.now();
  for (let round = 1; round <= planned; round++) {
    if (signal?.aborted) break;
    const started = Date.now();
    const record = { round, status: 'running', answer: '', error: '', attempts: 0, usage: emptyUsage(), durationMs: 0, route: {} };
    records.push(record);
    onChange({ records: records.map(publicRecord), progress: { completed: finished, total: planned } });
    try {
      const result = await askModel({ gateway, account, model, prompt: candyPrompt, effort, signal });
      record.answer = result.text;
      record.attempts = result.attempts;
      record.usage = result.usage;
      record.route = result.route;
      if (hasStandalone21(result.text)) { record.status = 'correct'; correct++; }
      else record.status = 'wrong';
      graded++;
    } catch (error) {
      if (signal?.aborted) { record.status = 'canceled'; break; }
      record.status = 'failed';
      record.error = errorMessage(error);
      record.attempts = error.attempts || 0;
      record.usage = error.usage || emptyUsage();
    }
    record.durationMs = Date.now() - started;
    finished++;
    onChange({ records: records.map(publicRecord), progress: { completed: finished, total: planned } });
  }
  const wrong = graded - correct;
  const failed = records.filter((record) => record.status === 'failed').length;
  return {
    kind: 'candy',
    correct,
    wrong,
    failed,
    graded,
    planned,
    finished,
    accuracy: graded > 0 ? correct / graded : null,
    records: records.map(publicRecord),
    durationMs: Date.now() - startedAt,
  };
}

export async function runPelican({ gateway, account, model, effort = '', variant = 'original', signal, onChange = () => {} }) {
  const selected = pelicanVariants[variant] ? variant : 'original';
  const spec = pelicanVariants[selected];
  const startedAt = Date.now();
  let page = null;
  let pageError = '';
  onChange({ progress: { completed: 0, total: 1 } });
  try {
    const result = await askModel({
      gateway, account, model, prompt: spec.prompt, effort, signal, accept: (answer) => {
        const parsed = pelicanPage(answer, selected);
        if (parsed.error) return new Error(parsed.error);
        page = parsed.html;
        return null;
      },
    });
    return {
      kind: 'pelican', variant: selected, label: spec.label, answer: result.text, page,
      attempts: result.attempts, usage: result.usage, route: result.route, durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return {
      kind: 'pelican', variant: selected, label: spec.label, answer: '', page: null,
      attempts: error.attempts || 0, usage: error.usage || emptyUsage(), error: errorMessage(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

function fingerprintModelID(model) {
  let value = String(model || '').trim().toLowerCase();
  value = value.slice(value.lastIndexOf('/') + 1);
  if (value === 'gpt-6.1-sol') return 'gpt-6-astra';
  return value;
}

export function fingerprintVerdict(model, attribution) {
  if (!attribution) return { code: 'no_samples', match: false };
  if (attribution.decision === 'not_model') return { code: 'not_model', match: false };
  const modelID = fingerprintModelID(model);
  const predictionID = fingerprintModelID(attribution.prediction);
  const match = modelID === 'deepseek-flash'
    ? predictionID === 'deepseek-v4.1-flash-1017' || predictionID === 'deepseek-v4.1-flash-1214'
    : modelID === predictionID;
  if (attribution.decision === 'partial') return { code: 'partial', match };
  return { code: match ? 'match' : 'differs', match };
}

export async function runFingerprint({ gateway, account, model, signal, onChange = () => {} }) {
  const picked = challenges(ChallengeCount);
  const startedAt = Date.now();
  const samples = picked.map((challenge, index) => ({
    index, text: '', parsed: 0, expected: challenge.expectedCount, valid: false,
    attempts: 0, usage: emptyUsage(), error: '', route: {}, durationMs: 0,
  }));
  let completed = 0;
  onChange({ samples: samples.map((sample) => ({ ...sample, usage: publicUsage(sample.usage) })), progress: { completed, total: ChallengeCount } });
  await Promise.all(picked.map(async (challenge, index) => {
    const sample = samples[index];
    const started = Date.now();
    let prepared = prepare('', challenge.expectedCount);
    try {
      const result = await askModel({
        gateway, account, model, prompt: challenge.prompt, instructions: challenge.instructions,
        signal, limitMs: CHALLENGE_TIMEOUT_MS,
        accept: (answer) => {
          if (answer.length > 64000) { prepared = prepare('', challenge.expectedCount); return new Error('回答過長'); }
          prepared = prepare(answer, challenge.expectedCount);
          if (!prepared.valid()) return new Error('有效數字不足');
          return null;
        },
      });
      sample.text = prepared.text;
      sample.parsed = prepared.count;
      sample.valid = prepared.valid();
      sample.attempts = result.attempts;
      sample.usage = result.usage;
      sample.route = result.route;
    } catch (error) {
      if (signal?.aborted) throw error;
      sample.error = errorMessage(error);
      sample.attempts = error.attempts || 0;
      sample.usage = error.usage || emptyUsage();
      sample.text = prepared.text;
      sample.parsed = prepared.count;
      sample.valid = prepared.valid();
    } finally {
      sample.durationMs = Date.now() - started;
      if (!signal?.aborted) {
        completed++;
        onChange({ samples: samples.map((entry) => ({ ...entry, usage: publicUsage(entry.usage) })), progress: { completed, total: ChallengeCount } });
      }
    }
  }));
  if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
  const replies = picked.map((challenge, index) => prepare(samples[index].text, challenge.expectedCount));
  const attribution = analyze(replies);
  const totalUsage = samples.reduce((total, sample) => addUsage(total, sample.usage), emptyUsage());
  return {
    kind: 'fingerprint',
    bank: fingerprintInfo(),
    attribution,
    verdict: fingerprintVerdict(model, attribution),
    samples: samples.map((sample) => ({ ...sample, usage: publicUsage(sample.usage) })),
    attempts: samples.reduce((total, sample) => total + sample.attempts, 0),
    usage: totalUsage,
    durationMs: Date.now() - startedAt,
  };
}
