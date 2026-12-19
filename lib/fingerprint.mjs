import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { rerank } from './rerank.mjs';

export const ChallengeCount = 3;
const maxValue = 355;
const dataDir = new URL('../data/fingerprint/', import.meta.url);
const detectorName = 'shared_detector.bin';
const dataSchema = 'lmfpd-data-v1';
const detectorSchema = 'shared-detector-v2';
const DEFAULT_SOURCES = ['https://lm.ikale.io/data/', 'https://cdn.jsdmirror.com/npm/lmfpd-data@latest/'];
const SEQUENCE_LIMITS = { autocorrelation: -0.23, smallStepShare: 0.05, nearbyPairShare: 0.07, rerankNearbyShare: 0.08 };

const embeddedDetectorBytes = readFileSync(new URL('shared_detector.bin', dataDir));
const embeddedModelsBytes = readFileSync(new URL('models.json', dataDir));
const suiteBytes = readFileSync(new URL('enrollment-suite.json', dataDir));

const toFloats = (numbers) => numbers.map(Number);
const sum = (values) => values.reduce((total, value) => total + value, 0);
const dot = (left, right) => {
  let total = 0;
  for (let i = 0; i < left.length; i++) total += left[i] * right[i];
  return total;
};
const mean = (values) => sum(values) / values.length;
const meanVariance = (values) => {
  const center = mean(values);
  let variance = 0;
  for (const value of values) variance += (value - center) * (value - center);
  return [center, variance / values.length];
};
const zscores = (values) => {
  const [center, variance] = meanVariance(values);
  const scale = Math.max(Math.sqrt(variance), 1e-12);
  return values.map((value) => (value - center) / scale);
};
const standardize = (values, center, scale) => values.map((value, i) => (value - center[i]) / scale[i]);
const unitVector = (values) => {
  const scale = Math.max(Math.sqrt(dot(values, values)), 1e-12);
  return values.map((value) => value / scale);
};
const columnMean = (rows) => {
  const out = new Array(rows[0].length).fill(0);
  for (const row of rows) for (let i = 0; i < out.length; i++) out[i] += row[i];
  return out.map((value) => value / rows.length);
};
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
};
const fraction = (count, test) => {
  if (count <= 0) return 0;
  let hits = 0;
  for (let i = 0; i < count; i++) if (test(i)) hits++;
  return hits / count;
};

function rootShares(bins) {
  const total = sum(bins);
  return bins.map((value) => Math.sqrt(value / total));
}
function hellingerFeature(numbers) {
  const counts = new Array(maxValue).fill(0.5);
  for (const n of numbers) counts[n - 1]++;
  return rootShares(counts);
}

function orderedBlockFeature(numbers) {
  const out = [];
  let start = 0;
  for (let i = 0; i < 4; i++) {
    let size = Math.floor(numbers.length / 4);
    if (i < numbers.length % 4) size++;
    const bins = new Array(16).fill(0.5);
    for (const n of numbers.slice(start, start + size)) bins[Math.floor((n - 1) * 16 / maxValue)]++;
    out.push(...rootShares(bins));
    start += size;
  }
  const digits = new Array(10).fill(0.5);
  for (const n of numbers) digits[n % 10]++;
  out.push(...rootShares(digits));
  return out;
}

function positionKernel(numbers) {
  const n = numbers.length;
  const out = new Array(34 * 3).fill(0);
  if (n === 0) return out;
  for (let position = 0; position < n; position++) {
    const value = numbers[position];
    const t = (position + 0.5) * 2 / n - 1;
    const basis = [t, 0.5 * (3 * t * t - 1), 0.5 * (5 * Math.pow(t, 3) - 3 * t)];
    for (let k = 0; k < 34; k++) {
      let weight = 0;
      if (k < 24) {
        const distance = (value - (1 + k * (maxValue - 1) / 23)) / 20;
        weight = Math.exp(-0.5 * distance * distance);
      } else if (k - 24 === value % 10) {
        weight = 1;
      }
      for (let j = 0; j < 3; j++) out[k * 3 + j] += weight * basis[j] / n;
    }
  }
  return out;
}

function centredTransitions(symbols, bins) {
  const joint = new Array(bins * bins).fill(0.5);
  for (let i = 1; i < symbols.length; i++) joint[symbols[i - 1] * bins + symbols[i]]++;
  const total = symbols.length - 1 + 0.5 * bins * bins;
  for (let i = 0; i < joint.length; i++) joint[i] /= total;
  const rows = new Array(bins).fill(0);
  const columns = new Array(bins).fill(0);
  for (let i = 0; i < joint.length; i++) rows[Math.floor(i / bins)] += joint[i];
  for (let b = 0; b < bins; b++) {
    for (let a = 0; a < bins; a++) columns[b] += joint[a * bins + b];
  }
  for (let i = 0; i < joint.length; i++) joint[i] -= rows[Math.floor(i / bins)] * columns[i % bins];
  return joint;
}

function sequenceFeatures(numbers) {
  const x = toFloats(numbers);
  const n = x.length;
  const [center, variance] = meanVariance(x);
  const sd = Math.max(Math.sqrt(variance), 1);
  const s = x.map((value) => (value - center) / sd);
  const out = [];
  for (const lag of [1, 2, 3, 5, 8, 13, 21, 34]) {
    const count = n - lag;
    if (count <= 0) {
      out.push(0, 0, 0, 0, 0, 0);
      continue;
    }
    const step = (i) => numbers[i + lag] - numbers[i];
    let correlation = 0;
    let distance = 0;
    for (let i = 0; i < count; i++) {
      correlation += s[i + lag] * s[i];
      distance += Math.abs(step(i));
    }
    out.push(
      correlation / count,
      distance / count / maxValue,
      fraction(count, (i) => step(i) > 0),
      fraction(count, (i) => step(i) === 0),
      fraction(count, (i) => Math.abs(step(i)) <= 5),
      fraction(count, (i) => Math.abs(step(i)) <= 20),
    );
  }
  out.push(...centredTransitions(numbers.map((v) => Math.floor((v - 1) * 8 / maxValue)), 8));
  out.push(...centredTransitions(numbers.map((v) => v % 10), 10));
  const step = (i) => numbers[i + 1] - numbers[i];
  out.push(
    fraction(n - 2, (i) => Math.sign(step(i + 1)) === Math.sign(step(i))),
    fraction(n - 2, (i) => step(i + 1) === step(i)),
    fraction(n - 1, (i) => numbers[i] % 10 === numbers[i + 1] % 10),
    fraction(n - 1, (i) => Math.abs(s[i + 1] - s[i]) > 1),
    fraction(n - 1, (i) => Math.abs(s[i + 1] - s[i]) > 2),
  );
  for (const width of [4, 8, 16]) {
    let coverage = 0;
    for (let i = 0; i + width <= n; i++) {
      const seen = new Set();
      for (const value of numbers.slice(i, i + width)) seen.add(Math.floor((value - 1) * 16 / maxValue));
      coverage += seen.size / width;
    }
    out.push(n >= width ? coverage / (n - width + 1) : 0);
  }
  return out;
}

function decodeDetector(data) {
  if (data.length < 4) throw new Error('lm-detector: missing detector header');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const headerLength = view.getUint32(0, true);
  const start = Math.ceil((4 + headerLength) / 4) * 4;
  if (start > data.length || (data.length - start) % 4 !== 0) throw new Error('lm-detector: truncated detector');
  const count = (data.length - start) / 4;
  const raw = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    for (let byte = 0; byte < 4; byte++) raw[i * 4 + byte] = data[start + byte * count + i];
  }
  const floatView = new DataView(raw.buffer);
  const floats = new Float32Array(count);
  for (let i = 0; i < count; i++) floats[i] = floatView.getFloat32(i * 4, true);
  return JSON.parse(data.subarray(4, 4 + headerLength).toString('utf8'), (_, value) => {
    if (!value || typeof value !== 'object' || !('$f32' in value)) return value;
    const offset = Number(value.$f32), length = Number(value.n);
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > floats.length) {
      throw new Error('lm-detector: invalid float reference');
    }
    return Array.from(floats.subarray(offset, offset + length));
  });
}

function supportsDetector(bank, artifact) {
  return artifact.schema === detectorSchema && bank.built_at === artifact.bank_built_at &&
    Array.isArray(bank.models) && bank.models.length === artifact.model_ids.length &&
    artifact.response_counts.length === artifact.model_ids.length &&
    bank.models.every((model, i) => model.id === artifact.model_ids[i] && model.response_count === artifact.response_counts[i]);
}

function hashBytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function isNewer(candidate, current) {
  const left = Date.parse(candidate), right = Date.parse(current);
  if (Number.isFinite(left) && Number.isFinite(right)) return left > right;
  return String(candidate) > String(current);
}

function createState(bank, artifact, source, revision) {
  if (!supportsDetector(bank, artifact)) throw new Error('The reference bank does not match its detector.');
  return {
    bank,
    artifact,
    source,
    revision,
    referenceNorms: artifact.ranker.references.map((references) => references.map((row) => dot(row, row))),
  };
}

function stateFromBytes(detectorBytes, bank, source) {
  return createState(bank, decodeDetector(detectorBytes), source, hashBytes(detectorBytes));
}

function defaultCachePath() {
  if (process.env.CODEX_EVAL_FINGERPRINT_CACHE) return process.env.CODEX_EVAL_FINGERPRINT_CACHE;
  const root = process.env.XDG_CACHE_HOME ||
    (process.platform === 'win32' ? process.env.LOCALAPPDATA : process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches') : join(homedir(), '.cache'));
  return join(root || homedir(), 'magpie-codex-eval', 'fingerprint-data.bin');
}

function readCacheSync(path) {
  try {
    const bytes = readFileSync(path);
    if (bytes.length < 4) return null;
    const bundleLength = bytes.readUInt32LE(0);
    if (bundleLength <= 0 || 4 + bundleLength >= bytes.length) return null;
    const bundle = JSON.parse(bytes.subarray(4, 4 + bundleLength).toString('utf8'));
    if (bundle.schema !== dataSchema || bundle.detector_schema !== detectorSchema) return null;
    const file = bundle.files?.[detectorName];
    if (!file || !/^[a-f0-9]{64}$/i.test(String(file.sha256 || ''))) return null;
    const detectorBytes = bytes.subarray(4 + bundleLength);
    const revision = hashBytes(detectorBytes);
    if (revision !== String(file.sha256).toLowerCase()) return null;
    return stateFromBytes(detectorBytes, bundle, 'cache');
  } catch {
    return null;
  }
}

const embeddedBank = JSON.parse(embeddedModelsBytes.toString('utf8'));
let state = stateFromBytes(embeddedDetectorBytes, embeddedBank, 'bundled');
const cachePath = defaultCachePath();
const cachedState = readCacheSync(cachePath);
if (cachedState && isNewer(cachedState.bank.built_at, state.bank.built_at)) state = cachedState;

let refreshPromise = null;

export function fingerprintInfo() {
  return {
    built_at: state.bank.built_at,
    revision: `sha256:${state.revision}`,
    model_count: state.bank.models.length,
    source: state.source,
    checking: refreshPromise !== null,
  };
}

function dataSources() {
  const raw = String(process.env.CODEX_EVAL_FINGERPRINT_SOURCES || '').trim();
  if (!raw) return DEFAULT_SOURCES;
  const sources = raw.split(',').map((source) => source.trim()).filter(Boolean).map((source) => source.endsWith('/') ? source : `${source}/`);
  return sources.length ? sources : DEFAULT_SOURCES;
}

async function download(url, timeoutMs, limit) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': 'MagpieCodexEval' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > limit) throw new Error('Response exceeds size limit');
  return bytes;
}

async function decompressZstd(bytes) {
  try {
    const zlib = await import('node:zlib');
    if (typeof zlib.zstdDecompressSync === 'function') return Buffer.from(zlib.zstdDecompressSync(bytes));
  } catch {}
  if (globalThis.Bun && typeof globalThis.Bun.zstdDecompressSync === 'function') {
    return Buffer.from(globalThis.Bun.zstdDecompressSync(bytes));
  }
  throw new Error('This Node.js runtime does not support zstd. Use Bun or Node.js 22.15+ to update the fingerprint bank.');
}

async function writeCache(path, bundleBytes, detectorBytes) {
  await mkdir(dirname(path), { recursive: true });
  const length = Buffer.alloc(4);
  length.writeUInt32LE(bundleBytes.length);
  const staging = `${path}.tmp-${randomBytes(8).toString('hex')}`;
  try {
    await writeFile(staging, Buffer.concat([length, bundleBytes, detectorBytes]), { mode: 0o600 });
    await rename(staging, path);
  } catch (error) {
    await rm(staging, { force: true }).catch(() => {});
    throw error;
  }
}

async function refreshFingerprintDataImpl() {
  const failures = [];
  for (const source of dataSources()) {
    try {
      const bundleBytes = await download(`${source}bundle.json`, 20_000, 16 << 20);
      const bundle = JSON.parse(bundleBytes.toString('utf8'));
      if (bundle.schema !== dataSchema || bundle.detector_schema !== detectorSchema) {
        throw new Error(`unsupported data schema ${bundle.schema}/${bundle.detector_schema}`);
      }
      const file = bundle.files?.[detectorName];
      if (!file || !Array.isArray(file.parts) || file.parts.length === 0 || !/^[a-f0-9]{64}$/i.test(String(file.sha256 || ''))) {
        throw new Error('bundle does not list a valid shared_detector.bin');
      }
      const revision = String(file.sha256).toLowerCase();
      if (revision === state.revision) return { updated: false, fingerprint: { ...fingerprintInfo(), checking: false } };
      if (!isNewer(bundle.built_at, state.bank.built_at)) return { updated: false, fingerprint: { ...fingerprintInfo(), checking: false } };
      const chunks = [];
      for (const part of file.parts) {
        if (typeof part !== 'string' || !/^[A-Za-z0-9._-]+$/.test(part)) throw new Error('invalid detector chunk name');
        chunks.push(await download(`${source}chunks/${part}`, 120_000, 64 << 20));
      }
      const detectorBytes = await decompressZstd(Buffer.concat(chunks));
      if (hashBytes(detectorBytes) !== revision) throw new Error('detector checksum mismatch');
      const next = stateFromBytes(detectorBytes, bundle, 'online');
      await writeCache(cachePath, bundleBytes, detectorBytes).catch(() => {});
      state = next;
      return { updated: true, fingerprint: { ...fingerprintInfo(), checking: false } };
    } catch (error) {
      failures.push(`${source} (${error?.message || error})`);
    }
  }
  throw new Error(`Cannot update the fingerprint bank: ${failures.join('; ')}`);
}

export function refreshFingerprintData() {
  if (!refreshPromise) {
    refreshPromise = refreshFingerprintDataImpl().finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}

const suite = JSON.parse(suiteBytes.toString('utf8')).map((entry) => ({
  instructions: entry.system || '',
  prompt: entry.user_prefix ? `${entry.user_prefix}\n\nFinal task:\n${entry.prompt}` : entry.prompt,
  expectedCount: entry.expected_count,
}));

export function challenges(count = ChallengeCount) {
  const pool = suite.map((_, index) => index);
  const picked = [];
  while (picked.length < Math.min(count, pool.length)) {
    const index = Math.floor(Math.random() * pool.length);
    picked.push(pool.splice(index, 1)[0]);
  }
  return picked.map((index) => suite[index]);
}

export function parseNumbers(text) {
  let best = [];
  let current = [];
  let end = 0;
  for (const match of text.matchAll(/[0-9]+/g)) {
    if (/\p{L}/u.test(text.slice(end, match.index))) {
      if (current.length > best.length) best = current;
      current = [];
    }
    const n = Number(match[0]);
    if (Number.isInteger(n) && n >= 1 && n <= maxValue) current.push(n);
    end = match.index + match[0].length;
  }
  if (current.length > best.length) best = current;
  return best;
}

export function prepare(text, expected) {
  let numbers = parseNumbers(text);
  let normalized = text;
  if (numbers.length > expected) {
    numbers = numbers.slice(0, expected);
    normalized = numbers.join(', ');
  }
  const minimum = Math.max(80, Math.ceil(expected * 0.55));
  return {
    text: normalized,
    numbers,
    minimum,
    count: numbers.length,
    valid() { return this.count > 0 && this.count >= this.minimum; },
  };
}

const blocks = (numbers) => [hellingerFeature(numbers), orderedBlockFeature(numbers)];

function transform(parts, params, shares) {
  const out = [];
  for (let j = 0; j < parts.length; j++) {
    const values = standardize(parts[j], params[j].mean, params[j].scale);
    const scale = Math.sqrt(shares[j]);
    for (const value of unitVector(values)) out.push(value * scale);
  }
  return out;
}

function centered(values, bank) {
  return values.map((value, i) => (value - bank.feature_mean[i]) / bank.feature_scale[i]);
}

function subtract(values, basis) {
  const coefficients = basis.map((row) => dot(values, row));
  return values.map((value, i) => value - basis.reduce((total, row, j) => total + coefficients[j] * row[i], 0));
}

function nearest(value, references, norms) {
  const self = dot(value, value);
  const distances = references.map((row, i) => Math.max(0, self + norms[i] - 2 * dot(value, row)));
  distances.sort((a, b) => a - b);
  return mean(distances.slice(0, Math.min(7, distances.length)));
}

function baseline(parts, bank) {
  const h = bank.hellinger, o = bank.ordered_blocks;
  const hUnit = unitVector(subtract(centered(parts[0], h), h.nuisance_basis));
  const marginal = h.centroids.map((row) => dot(hUnit, row));
  const orderedCentered = centered(parts[1], o);
  const raw = unitVector(orderedCentered);
  const projected = unitVector(subtract(orderedCentered, o.nuisance_basis));
  const templates = o.centroids.map((_, i) => Math.max(...o.environment_centroids.map((rows) => dot(raw, rows[i]))));
  const nuisance = o.centroids.map((row) => dot(projected, row));
  const tz = zscores(templates), nz = zscores(nuisance);
  const ordered = zscores(tz.map((value, i) => 0.5 * value + 0.5 * nz[i]));
  const mz = zscores(marginal);
  return mz.map((value, i) => 0.5 * value + 0.5 * ordered[i]);
}

function positional(numbers, hellinger, ordered, head) {
  const x = transform([hellinger, ordered, positionKernel(numbers), sequenceFeatures(numbers)], head.params, [0.6, 0.15, 0.125, 0.125]);
  return head.weights.map((row, k) => head.bias[k] + dot(row, x));
}

function baseRanking(numbers, artifact, norms) {
  const a = artifact.ranker;
  const full = numbers.map(blocks);
  const transformed = full.map((parts) => transform(parts, a.full_params, [0.75, 0.25]));
  const lda = numbers.map((answer) => {
    const x = transform(blocks(answer.slice(0, Math.min(128, answer.length))), a.head_params, [0.75, 0.25]);
    return zscores(a.lda_weights.map((row, i) => dot(row, x) + a.lda_bias[i]));
  });
  const ldaScores = zscores(columnMean(lda));
  const near = zscores(a.references.map((references, m) => median(transformed.map((value) => -nearest(value, references, norms[m])))));
  const baselineScores = zscores(columnMean(full.map((parts) => baseline(parts, a.bank))));
  const frequency = zscores(ldaScores.map((value, i) => 0.5 * value + 0.25 * near[i] + 0.25 * baselineScores[i]));
  const positionalScores = zscores(columnMean(numbers.map((answer) => {
    const [hellinger, ordered] = blocks(answer);
    return zscores(positional(answer, hellinger, ordered, a.positional));
  })));
  const ranking = frequency.map((value, i) => a.blend.frequency * value + a.blend.positional * positionalScores[i]);
  if (!ranking.every(Number.isFinite)) throw new Error('Invalid base ranking.');
  return ranking;
}

function rankingTemperature(artifact) {
  const head = artifact.calibration;
  if (!artifact.rerank) return head?.tau;
  return artifact.rerank_version === 2 ? head?.transition_tau : head?.rerank_tau;
}

function calibrateRanking(ranking, artifact) {
  const head = artifact.calibration, binding = head?.binding, tau = rankingTemperature(artifact);
  if (tau === undefined || !head || !binding || head.schema !== 'shared-confidence-v2' || head.method !== 'ranking-temperature' ||
      !Number.isFinite(tau) || tau < 0.001 || tau > 1000 ||
      binding.base_sha256 !== artifact.base_sha256 || binding.reference_sha256 !== artifact.source_reference_sha256 ||
      binding.model_ids.length !== ranking.length || ranking.length !== artifact.model_ids.length ||
      !ranking.every(Number.isFinite) || !binding.model_ids.every((id, i) => id === artifact.model_ids[i])) return null;
  const logits = ranking.map((score) => tau * score);
  const maximum = Math.max(...logits);
  const weights = logits.map((value) => Math.exp(value - maximum));
  const total = sum(weights);
  return weights.map((value) => value / total);
}

function nearbyPairShare(numbers) {
  let close = 0, pairs = 0;
  for (let lag = 1; lag <= 3; lag++) {
    for (let i = lag; i < numbers.length; i++) {
      if (Math.abs(numbers[i] - numbers[i - lag]) <= 20) close++;
      pairs++;
    }
  }
  return close / pairs;
}

function sequenceShape(answers, hasRerank) {
  const shapes = answers.map((numbers) => {
    const x = toFloats(numbers), center = mean(x);
    const variance = mean(x.map((value) => (value - center) ** 2));
    const steps = x.slice(1).map((value, i) => value - x[i]);
    return {
      autocorrelation: variance ? mean(steps.map((_, i) => (x[i + 1] - center) * (x[i] - center))) / variance : 1,
      smallStepShare: mean(steps.map((step) => Math.abs(step) <= 20 ? 1 : 0)),
    };
  });
  const sequence = {
    autocorrelation: median(shapes.map((shape) => shape.autocorrelation)),
    small_step_share: median(shapes.map((shape) => shape.smallStepShare)),
  };
  sequence.model_like = sequence.autocorrelation <= SEQUENCE_LIMITS.autocorrelation ||
    sequence.small_step_share <= SEQUENCE_LIMITS.smallStepShare ||
    median(answers.map(nearbyPairShare)) <= (hasRerank ? SEQUENCE_LIMITS.rerankNearbyShare : SEQUENCE_LIMITS.nearbyPairShare);
  return sequence;
}

export function analyze(replies) {
  const current = state;
  const diagnostics = [];
  const accepted = [];
  replies.forEach((reply, index) => {
    const valid = reply.valid();
    diagnostics.push({ index, parsed_numbers: reply.count, minimum_numbers: reply.minimum, accepted: valid });
    if (valid) accepted.push(reply.numbers);
  });
  const used = accepted.length;
  if (used === 0) return null;
  const sequence = sequenceShape(accepted, Boolean(current.artifact.rerank));
  const base = { used_outputs: used, diagnostics };
  if (!sequence.model_like) {
    return { ...base, decision: 'not_model', prediction: '', family_prediction_name: '', probability: null, sequence, results: [] };
  }
  const ranking = baseRanking(accepted, current.artifact, current.referenceNorms);
  const ranked = current.artifact.rerank
    ? rerank(ranking, accepted, current.artifact.rerank, current.artifact.rerank_version ?? 1)
    : ranking;
  const probabilities = used === ChallengeCount ? calibrateRanking(ranked, current.artifact) : null;
  const results = current.artifact.model_ids.map((id, i) => {
    const model = current.bank.models[i];
    return {
      model: id,
      display_name: model.display_name,
      family: model.family,
      family_name: model.family_name,
      score: ranked[i],
      probability: probabilities ? probabilities[i] : null,
    };
  });
  results.sort((a, b) => b.score - a.score);
  const top = results[0];
  return {
    ...base,
    ...(probabilities ? {} : { decision: 'partial' }),
    prediction: top.model,
    prediction_name: top.display_name,
    family_prediction_name: top.family_name,
    probability: top.probability,
    sequence,
    results,
  };
}
