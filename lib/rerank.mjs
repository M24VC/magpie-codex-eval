import wasm from './rerank-wasm.mjs';

let instance;

function kernel() {
  if (!instance) {
    const bytes = Buffer.from(wasm, 'base64');
    instance = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  }
  return instance;
}

export function packGroup(answers) {
  return answers.flatMap((values) => [values.length, ...values]);
}

export function rerank(scores, answers, references, version) {
  if (answers.length !== 3 || answers.some((answer) => answer.length < 80)) return scores;
  const top = scores.map((_, index) => index).sort((a, b) => scores[b] - scores[a]).slice(0, 4);
  const query = packGroup(answers);
  const size = 1 + top.reduce((total, index) => total + references[index].length, 0) + query.length;
  const api = kernel();
  const offset = api.allocate(size);
  const input = new Uint32Array(api.memory.buffer, offset, size);
  input[0] = top.length;
  let position = 1;
  for (const index of top) {
    input.set(references[index], position);
    position += references[index].length;
  }
  input.set(query, position);
  const output = version === 2 ? api.adjust_v2() : api.adjust();
  if (!output) throw new Error('Invalid reference groups for shortlist ranking.');
  const delta = new Float64Array(api.memory.buffer, output, top.length);
  const ranking = scores.slice();
  top.forEach((index, i) => { ranking[index] += delta[i]; });
  if (!ranking.every(Number.isFinite)) throw new Error('Invalid shortlist ranking.');
  return ranking;
}
