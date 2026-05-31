import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getDataDir, ensureDataDir } from './config.js';
import { loadHistory } from './history.js';

function calibrationPath() {
  return join(getDataDir(), 'calibration.json');
}

const DEFAULT_CALIBRATION = {
  factor_cost: 1.0,
  factor_time: 1.0,
  factor_input_tokens: 1.0,
  factor_output_tokens: 1.0,
  sample_count: 0,
  last_calibrated: null
};

export async function loadCalibration() {
  try {
    const raw = await readFile(calibrationPath(), 'utf-8');
    return { ...DEFAULT_CALIBRATION, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CALIBRATION };
  }
}

export async function saveCalibration(cal) {
  await ensureDataDir();
  await writeFile(calibrationPath(), JSON.stringify(cal, null, 2) + '\n');
}

// Run calibration: compute adjustment factors from history
export async function calibrate() {
  const history = await loadHistory();
  // Only use records that have both estimated and actual values
  const complete = history.filter(r =>
    r.estimated_input_tokens && r.actual_input_tokens &&
    r.estimated_output_tokens && r.actual_output_tokens
  );

  if (complete.length < 3) {
    return {
      ...DEFAULT_CALIBRATION,
      sample_count: complete.length,
      message: `Need at least 3 complete records to calibrate (have ${complete.length})`
    };
  }

  // Compute median ratio (more robust than mean against outliers)
  const ratios = {
    input_tokens: [],
    output_tokens: [],
    cost: [],
    time: []
  };

  for (const r of complete) {
    ratios.input_tokens.push(r.actual_input_tokens / r.estimated_input_tokens);
    ratios.output_tokens.push(r.actual_output_tokens / r.estimated_output_tokens);
    if (r.actual_cost && r.estimated_cost) {
      ratios.cost.push(r.actual_cost / r.estimated_cost);
    }
    if (r.actual_time_s && r.estimated_time_s) {
      ratios.time.push(r.actual_time_s / r.estimated_time_s);
    }
  }

  const median = arr => {
    if (arr.length === 0) return 1.0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };

  const cal = {
    factor_cost: round(median(ratios.cost), 3),
    factor_time: round(median(ratios.time), 3),
    factor_input_tokens: round(median(ratios.input_tokens), 3),
    factor_output_tokens: round(median(ratios.output_tokens), 3),
    sample_count: complete.length,
    last_calibrated: new Date().toISOString()
  };

  await saveCalibration(cal);
  return cal;
}

// Apply calibration factors to raw estimates
export function applyCalibration(estimate, calibration) {
  return {
    input_tokens: Math.round(estimate.input_tokens * calibration.factor_input_tokens),
    output_tokens: Math.round(estimate.output_tokens * calibration.factor_output_tokens),
    cost_factor: calibration.factor_cost,
    time_factor: calibration.factor_time
  };
}

function round(n, decimals) {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}
