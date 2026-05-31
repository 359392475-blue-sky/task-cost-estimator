import test from 'node:test';
import assert from 'node:assert/strict';

import { formatCompact, formatJSON } from './formatter.js';

const sample = {
  category: 'bug_fix',
  estimated_cost: { totalCost: 0.42 },
  estimated_time: { seconds: 125 },
  estimated_input_tokens: 24_000,
  estimated_output_tokens: 6_000,
  warnings: []
};

test('formatCompact returns one-line hook output', () => {
  assert.equal(
    formatCompact(sample),
    '[TCE] $0.42 | ~3min | 30K tokens | bug_fix'
  );
});

test('formatJSON serializes the result', () => {
  const parsed = JSON.parse(formatJSON(sample));

  assert.equal(parsed.category, 'bug_fix');
  assert.equal(parsed.estimated_cost.totalCost, 0.42);
});
