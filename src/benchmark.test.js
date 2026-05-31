import test from 'node:test';
import assert from 'node:assert/strict';

import { estimateTime } from './benchmark.js';

test('estimateTime falls back to defaults', () => {
  const result = estimateTime(10_000, 1_200, 3, null);

  assert.equal(result.seconds, 27);
  assert.deepEqual(result.breakdown, {
    network_s: 1.5,
    generation_s: 20,
    processing_s: 5
  });
});

test('estimateTime uses benchmark data when available', () => {
  const result = estimateTime(20_000, 4_000, 2, {
    input_tps: 4_000,
    output_tps: 100,
    latency_ms: 250
  });

  assert.equal(result.seconds, 46);
  assert.deepEqual(result.breakdown, {
    network_s: 0.5,
    generation_s: 40,
    processing_s: 5
  });
});
