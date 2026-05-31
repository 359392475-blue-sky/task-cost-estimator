import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PRICING_PATH = join(__dirname, '..', 'data', 'pricing.json');

let _cache = null;

export async function loadPricing(overrides = {}) {
  if (!_cache) {
    const raw = await readFile(PRICING_PATH, 'utf-8');
    _cache = JSON.parse(raw);
  }
  const models = { ..._cache.models };
  // Apply user overrides
  for (const [model, override] of Object.entries(overrides)) {
    if (models[model]) {
      models[model] = { ...models[model], ...override };
    } else {
      models[model] = override;
    }
  }
  return models;
}

export function calculateCost(modelPricing, inputTokens, outputTokens) {
  const inputCost = (inputTokens / 1_000_000) * modelPricing.input;
  const outputCost = (outputTokens / 1_000_000) * modelPricing.output;
  return { inputCost, outputCost, totalCost: inputCost + outputCost };
}

export async function listModels(overrides = {}) {
  const models = await loadPricing(overrides);
  return Object.entries(models).map(([id, m]) => ({
    id,
    label: m.label || id,
    input: m.input,
    output: m.output,
    provider: m.provider
  }));
}
