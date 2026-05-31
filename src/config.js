import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';

const DATA_DIR = join(homedir(), '.tce');

const DEFAULTS = {
  // AI provider for estimation calls: 'anthropic' | 'openrouter' | auto-detect
  estimator_provider: null,
  // API keys (env vars take priority)
  openrouter_api_key: null,
  anthropic_api_key: null,
  // Model used FOR estimation (cheap & fast)
  estimator_model: 'claude-haiku-4-5-20251001',
  // Model the user is RUNNING tasks on (what we estimate cost for)
  target_model: 'claude-opus-4-6',
  // Warning thresholds (sliding scale)
  threshold: {
    cost_usd: 0.50,
    time_minutes: 3,
    tokens_k: 200,
    enabled: true
  },
  // Per-model pricing overrides (merged on top of pricing.json)
  pricing_override: {},
  // Network benchmark cache
  benchmark: {
    input_tps: null,
    output_tps: null,
    latency_ms: null,
    measured_at: null
  }
};

export async function ensureDataDir() {
  await mkdir(DATA_DIR, { recursive: true });
}

export async function loadConfig() {
  await ensureDataDir();
  const configPath = join(DATA_DIR, 'config.json');
  try {
    const raw = await readFile(configPath, 'utf-8');
    const saved = JSON.parse(raw);
    return { ...DEFAULTS, ...saved, threshold: { ...DEFAULTS.threshold, ...saved.threshold } };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function saveConfig(config) {
  await ensureDataDir();
  const configPath = join(DATA_DIR, 'config.json');
  await writeFile(configPath, JSON.stringify(config, null, 2) + '\n');
}

export async function updateConfig(partial) {
  const config = await loadConfig();
  const merged = { ...config, ...partial };
  if (partial.threshold) {
    merged.threshold = { ...config.threshold, ...partial.threshold };
  }
  await saveConfig(merged);
  return merged;
}

export function getDataDir() {
  return DATA_DIR;
}
