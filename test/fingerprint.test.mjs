import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { analyze, fingerprintInfo, parseNumbers, prepare } from '../lib/fingerprint.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/analyze.json', import.meta.url), 'utf8'));

test('number parsing and reply preparation match the Go core', () => {
  assert.deepEqual(parseNumbers('生成 300 个：1, 22, 355, 0, 356, 99。完成 4'), [1, 22, 355, 99]);
  assert.equal(prepare('42,'.repeat(164), 300).valid(), false);
  assert.equal(prepare('42,'.repeat(165), 300).valid(), true);
  const prepared = prepare('1, 2, 3', 2);
  assert.equal(prepared.text, '1, 2');
  assert.equal(prepared.count, 2);
});

test('embedded fingerprint bank exposes its data build', () => {
  const info = fingerprintInfo();
  assert.equal(info.built_at, '2026-12-18T17:45:14.810Z');
  assert.equal(info.model_count, 84);
  assert.equal(info.revision, 'sha256:fcb574e118f6ed1a5d60594284125d9fa9c69ff1dc286b7b94fd7bf162646fd2');
  assert.match(info.source, /^(bundled|cache)$/);
});

test('fingerprint attribution matches the Go fixture within floating point tolerance', () => {
  for (const fixtureCase of fixture) {
    const replies = fixtureCase.outputs.map((output) => prepare(output.text, output.expected_count));
    const actual = analyze(replies);
    const expected = fixtureCase.expected;
    assert.ok(actual, fixtureCase.name);
    assert.equal(actual.used_outputs, expected.used_outputs, fixtureCase.name);
    assert.equal(actual.prediction, expected.prediction, fixtureCase.name);
    assert.equal(actual.decision ?? 'scored', expected.decision ?? 'scored', fixtureCase.name);
    assert.equal(actual.family_prediction_name, expected.family_prediction_name, fixtureCase.name);
    if (expected.probability == null) assert.equal(actual.probability, null, fixtureCase.name);
    else assert.ok(Math.abs(actual.probability - expected.probability) < 1e-9, fixtureCase.name);
    assert.equal(actual.sequence.model_like, expected.sequence.model_like, fixtureCase.name);
    assert.ok(Math.abs(actual.sequence.autocorrelation - expected.sequence.autocorrelation) < 1e-9, fixtureCase.name);
    assert.ok(Math.abs(actual.sequence.small_step_share - expected.sequence.small_step_share) < 1e-9, fixtureCase.name);
    assert.equal(actual.results.length, expected.results.length, fixtureCase.name);
    for (let i = 0; i < expected.results.length; i++) {
      const got = actual.results[i];
      const want = expected.results[i];
      assert.equal(got.model, want.model, `${fixtureCase.name} rank ${i + 1}`);
      assert.ok(Math.abs(got.score - want.score) < 1e-9, `${fixtureCase.name} ${got.model} score`);
      if (want.probability == null) assert.equal(got.probability, null, `${fixtureCase.name} ${got.model} probability`);
      else assert.ok(Math.abs(got.probability - want.probability) < 1e-9, `${fixtureCase.name} ${got.model} probability`);
    }
  }
});
