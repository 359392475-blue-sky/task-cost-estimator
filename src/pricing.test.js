import test from 'node:test';
import assert from 'node:assert/strict';

import { calculateCost, listModels, loadPricing } from './pricing.js';

test('calculateCost uses USD per million tokens', () => {
  const result = calculateCost({ input: 3, output: 15 }, 1_000_000, 500_000);

  assert.equal(result.inputCost, 3);
  assert.equal(result.outputCost, 7.5);
  assert.equal(result.totalCost, 10.5);
});

test('loadPricing applies overrides without mutating base models', async () => {
  const pricing = await loadPricing({
    'custom-model': {
      provider: 'test',
      input: 1,
      output: 2,
      label: 'Custom Model'
    }
  });

  assert.equal(pricing['custom-model'].input, 1);
  assert.ok(pricing['claude-opus-4-6']);
});

test('listModels exposes model ids and prices', async () => {
  const models = await listModels();
  const opus = models.find((model) => model.id === 'claude-opus-4-6');

  assert.ok(opus);
  assert.equal(typeof opus.input, 'number');
  assert.equal(typeof opus.output, 'number');
});
