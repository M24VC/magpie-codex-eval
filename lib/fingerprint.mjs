import { readFileSync } from 'node:fs';

export const ChallengeCount = 3;
const maxValue = 355;
const dataDir = new URL('../data/fingerprint/', import.meta.url);
const detectorBytes = readFileSync(new URL('shared_detector.bin', dataDir));
const modelsBytes = readFileSync(new URL('models.json', dataDir));
const suiteBytes = readFileSync(new URL('enrollment-suite.json', dataDir));

const toFloats = (numbers) => numbers.map(Number);
const sum = (values) => values.reduce((total, value) => total + value, 0);
const dot = (a, b) => {
  let total = 0;
  for (let i = 0; i < a.length; i++) total += a[i] * b[i];
  return total;
};
const mean = (values) => sum(values) / values.length;
const meanVariance = (values) => {
  const m = mean(values);
  let variance = 0;
  for (const value of values) variance += (value - m) * (value - m);
  return [m, variance / values.length];
};
const zscores = (values) => {
  const [m, variance] = meanVariance(values);
  const scale = Math.max(Math.sqrt(variance), 1e-12);
  return values.map((value) => (value - m) / scale);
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
  const [m, variance] = meanVariance(x);
  const sd = Math.max(Math.sqrt(variance), 1);
  const s = x.map((value) => (value - m) / sd);
  const fraction = (count, test) => {
    if (count <= 0) return 0;
    let hits = 0;
    for (let i = 0; i < count; i++) if (test(i)) hits++;
    return hits / count;
  };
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
  const bins = numbers.map((v) => Math.floor((v - 1) * 8 / maxValue));
  const digits = numbers.map((v) => v % 10);
  out.push(...centredTransitions(bins, 8));
  out.push(...centredTransitions(digits, 10));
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
      for (const v of numbers.slice(i, i + width)) seen.add(Math.floor((v - 1) * 16 / maxValue));
      coverage += seen.size / width;
    }
    out.push(n >= width ? coverage / (n - width + 1) : 0);
  }
  return out;
}

function decodeDetector(file, modelsJSON) {
  if (file.length < 4) throw new Error('lm-detector: missing detector header');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const headerSize = view.getUint32(0, true);
  const start = Math.floor((4 + headerSize + 3) / 4) * 4;
  if (start > file.length || (file.length - start) % 4 !== 0) throw new Error('lm-detector: truncated detector');
  const count = (file.length - start) / 4;
  const d = JSON.parse(file.subarray(4, 4 + headerSize).toString('utf8'));
  d.floats = new Float64Array(count);
  const floatView = new DataView(new ArrayBuffer(4));
  for (let i = 0; i < count; i++) {
    const bits = (file[start + i] | (file[start + count + i] << 8) | (file[start + 2 * count + i] << 16) | (file[start + 3 * count + i] << 24)) >>> 0;
    floatView.setUint32(0, bits, true);
    d.floats[i] = floatView.getFloat32(0, true);
  }
  const bank = JSON.parse(modelsJSON.toString('utf8'));
  d.vector = (ref) => d.floats.subarray(ref.$f32, ref.$f32 + ref.n);
  const counts = d.vector(d.response_counts);
  if (d.schema !== 'shared-detector-v2' || bank.built_at !== d.bank_built_at || bank.models.length !== d.model_ids.length ||
      bank.models.length !== counts.length) {
    throw new Error('lm-detector: reference bank does not match the detector');
  }
  bank.models.forEach((model, i) => {
    if (model.id !== d.model_ids[i] || model.response_count !== counts[i]) {
      throw new Error('lm-detector: reference bank does not match the detector');
    }
  });
  const c = d.calibration;
  if (c.schema !== 'shared-confidence-v2' || c.method !== 'ranking-temperature' || !(c.tau >= 0.001 && c.tau <= 1000) ||
      c.binding.base_sha256 !== d.base_sha256 || c.binding.reference_sha256 !== d.source_reference_sha256 ||
      JSON.stringify(c.binding.model_ids) !== JSON.stringify(d.model_ids)) {
    throw new Error('lm-detector: calibration does not match the detector');
  }
  d.models = bank.models;
  d.referenceNorms = d.ranker.references.map((references) => references.map((ref) => {
    const row = d.vector(ref);
    return dot(row, row);
  }));
  return d;
}

function makeDetector(d) {
  d.vector = (ref) => d.floats.subarray(ref.$f32, ref.$f32 + ref.n);
  d.joinBlocks = (blocks, params, shares) => {
    const out = [];
    for (let j = 0; j < blocks.length; j++) {
      const weight = Math.sqrt(shares[j]);
      const standardized = standardize(blocks[j], d.vector(params[j].mean), d.vector(params[j].scale));
      for (const value of unitVector(standardized)) out.push(value * weight);
    }
    return out;
  };
  d.subtractBasis = (values, basis) => {
    const out = new Array(values.length).fill(0);
    for (const ref of basis) {
      const row = d.vector(ref);
      const coefficient = dot(values, row);
      for (let i = 0; i < row.length; i++) out[i] += coefficient * row[i];
    }
    for (let i = 0; i < values.length; i++) out[i] = values[i] - out[i];
    return out;
  };
  d.nearestDistance = (x, references, norms) => {
    const xx = dot(x, x);
    const distances = references.map((ref, i) => Math.max(0, xx + norms[i] - 2 * dot(x, d.vector(ref))));
    distances.sort((a, b) => a - b);
    return mean(distances.slice(0, Math.min(7, distances.length)));
  };
  d.baseline = (hellinger, orderedBlocks) => {
    const h = d.ranker.bank.hellinger;
    const o = d.ranker.bank.ordered_blocks;
    const hUnit = unitVector(d.subtractBasis(standardize(hellinger, d.vector(h.feature_mean), d.vector(h.feature_scale)), h.nuisance_basis));
    const marginal = h.centroids.map((row) => dot(hUnit, d.vector(row)));
    const centered = standardize(orderedBlocks, d.vector(o.feature_mean), d.vector(o.feature_scale));
    const raw = unitVector(centered);
    const projected = unitVector(d.subtractBasis(centered, o.nuisance_basis));
    const templates = new Array(o.centroids.length).fill(-Infinity);
    const nuisance = new Array(o.centroids.length).fill(0);
    for (let i = 0; i < o.centroids.length; i++) {
      for (const environment of o.environment_centroids) {
        templates[i] = Math.max(templates[i], dot(raw, d.vector(environment[i])));
      }
      nuisance[i] = dot(projected, d.vector(o.centroids[i]));
    }
    const tz = zscores(templates);
    const nz = zscores(nuisance);
    for (let i = 0; i < tz.length; i++) tz[i] = 0.5 * tz[i] + 0.5 * nz[i];
    const ordered = zscores(tz);
    const mz = zscores(marginal);
    for (let i = 0; i < mz.length; i++) mz[i] = 0.5 * mz[i] + 0.5 * ordered[i];
    return mz;
  };
  d.positional = (numbers, hellinger, ordered) => {
    const p = d.ranker.positional;
    const bias = d.vector(p.bias);
    const x = d.joinBlocks([hellinger, ordered, positionKernel(numbers), sequenceFeatures(numbers)], p.params, [0.6, 0.15, 0.125, 0.125]);
    return p.weights.map((row, k) => bias[k] + dot(d.vector(row), x));
  };
  d.rank = (answers) => {
    const a = d.ranker;
    const bias = d.vector(a.lda_bias);
    const lda = [];
    const base = [];
    const positional = [];
    const full = [];
    for (const numbers of answers) {
      const hellinger = hellingerFeature(numbers);
      const ordered = orderedBlockFeature(numbers);
      full.push(d.joinBlocks([hellinger, ordered], a.full_params, [0.75, 0.25]));
      const head = numbers.slice(0, Math.min(128, numbers.length));
      const x = d.joinBlocks([hellingerFeature(head), orderedBlockFeature(head)], a.head_params, [0.75, 0.25]);
      const scores = a.lda_weights.map((row, i) => dot(d.vector(row), x) + bias[i]);
      lda.push(zscores(scores));
      base.push(d.baseline(hellinger, ordered));
      positional.push(zscores(d.positional(numbers, hellinger, ordered)));
    }
    const near = a.references.map((references, m) => {
      const distances = full.map((x) => -d.nearestDistance(x, references, d.referenceNorms[m]));
      return median(distances);
    });
    const ldaScores = zscores(columnMean(lda));
    const nearestScores = zscores(near);
    const baselineScores = zscores(columnMean(base));
    let frequency = ldaScores.map((value, i) => 0.5 * value + 0.25 * nearestScores[i] + 0.25 * baselineScores[i]);
    frequency = zscores(frequency);
    const sequential = zscores(columnMean(positional));
    return frequency.map((value, i) => a.blend.frequency * value + a.blend.positional * sequential[i]);
  };
  return d;
}

const sharedDetector = makeDetector(decodeDetector(detectorBytes, modelsBytes));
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

function sequenceShape(answers) {
  const autocorrelations = [];
  const smallSteps = [];
  const nearbyPairs = [];
  for (const numbers of answers) {
    const x = toFloats(numbers);
    const [m, variance] = meanVariance(x);
    let lagged = 0;
    for (let i = 1; i < x.length; i++) lagged += (x[i] - m) * (x[i - 1] - m);
    autocorrelations.push(variance === 0 ? 1 : lagged / (x.length - 1) / variance);
    let closePairs = 0;
    let pairs = 0;
    for (let lag = 1; lag <= 3; lag++) {
      pairs += numbers.length - lag;
      for (let i = lag; i < numbers.length; i++) if (Math.abs(numbers[i] - numbers[i - lag]) <= 20) closePairs++;
      if (lag === 1) smallSteps.push(pairs > 0 ? closePairs / pairs : 0);
    }
    nearbyPairs.push(pairs > 0 ? closePairs / pairs : 0);
  }
  const sequence = { autocorrelation: median(autocorrelations), small_step_share: median(smallSteps) };
  sequence.model_like = sequence.autocorrelation <= -0.23 || sequence.small_step_share <= 0.05 || median(nearbyPairs) <= 0.07;
  return sequence;
}

function softmax(ranking, tau) {
  const maximum = tau * Math.max(...ranking);
  const weights = ranking.map((score) => Math.exp(tau * score - maximum));
  const total = sum(weights);
  return weights.map((weight) => weight / total);
}

export function analyze(replies) {
  const d = sharedDetector;
  const diagnostics = [];
  const accepted = [];
  replies.forEach((reply, index) => {
    const valid = reply.valid();
    diagnostics.push({ index, parsed_numbers: reply.count, minimum_numbers: reply.minimum, accepted: valid });
    if (valid) accepted.push(reply.numbers);
  });
  const used = accepted.length;
  if (used === 0) return null;
  const sequence = sequenceShape(accepted);
  const base = { used_outputs: used, diagnostics };
  if (!sequence.model_like) return { ...base, decision: 'not_model', prediction: '', family_prediction_name: '', probability: null, sequence, results: [] };
  const ranking = d.rank(accepted);
  const probabilities = used === ChallengeCount ? softmax(ranking, d.calibration.tau) : null;
  const results = d.models.map((model, i) => ({
    model: model.id,
    display_name: model.display_name,
    family: model.family,
    family_name: model.family_name,
    score: ranking[i],
    probability: probabilities ? probabilities[i] : null,
  }));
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
