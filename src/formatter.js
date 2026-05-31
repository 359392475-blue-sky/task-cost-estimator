// Terminal output formatting with ANSI colors

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  bgRed: '\x1b[41m',
  bgYellow: '\x1b[43m',
  bgGreen: '\x1b[42m'
};

export function formatEstimate(result) {
  const lines = [];
  const w = 48; // box width

  const costStr = `$${result.estimated_cost.totalCost.toFixed(2)}`;
  const timeMin = result.estimated_time.seconds / 60;
  const timeStr = timeMin < 1
    ? `~${result.estimated_time.seconds}s`
    : `~${Math.ceil(timeMin)} min`;
  const tokensIn = formatTokens(result.estimated_input_tokens);
  const tokensOut = formatTokens(result.estimated_output_tokens);

  // Severity color
  const severity = result.warnings.length > 0 ? 'warn' : 'ok';
  const borderColor = severity === 'warn' ? C.yellow : C.green;

  lines.push('');
  lines.push(`${borderColor}${'─'.repeat(w)}${C.reset}`);
  lines.push(`${borderColor}${C.bold}  Task Cost Estimate${C.reset}`);
  lines.push(`${borderColor}${'─'.repeat(w)}${C.reset}`);
  lines.push(`  ${C.dim}Model:${C.reset}      ${result.target_model}`);
  lines.push(`  ${C.dim}Category:${C.reset}   ${result.category} (complexity ${result.complexity}/10)`);
  lines.push(`  ${C.dim}Confidence:${C.reset} ${formatConfidence(result.confidence)}`);
  lines.push(`${borderColor}${'─'.repeat(w)}${C.reset}`);
  lines.push(`  ${C.bold}Cost:${C.reset}       ${colorCost(costStr, result.estimated_cost.totalCost, result.threshold.cost_usd)}`);
  lines.push(`  ${C.bold}Time:${C.reset}       ${colorTime(timeStr, timeMin, result.threshold.time_minutes)}`);
  lines.push(`  ${C.bold}Tokens:${C.reset}     ${tokensIn} in / ${tokensOut} out`);
  lines.push(`  ${C.dim}Rounds:${C.reset}     ~${result.estimated_rounds}`);

  // Cost breakdown
  lines.push(`${borderColor}${'─'.repeat(w)}${C.reset}`);
  lines.push(`  ${C.dim}Input cost:  $${result.estimated_cost.inputCost.toFixed(3)}${C.reset}`);
  lines.push(`  ${C.dim}Output cost: $${result.estimated_cost.outputCost.toFixed(3)}${C.reset}`);
  if (result.estimated_time.breakdown) {
    const b = result.estimated_time.breakdown;
    lines.push(`  ${C.dim}Time split:  network ${b.network_s}s + gen ${b.generation_s}s + proc ${b.processing_s}s${C.reset}`);
  }

  // Calibration info
  if (result.calibration_applied) {
    lines.push(`  ${C.dim}Calibrated from ${result.calibration_samples} historical tasks${C.reset}`);
  }

  // Warnings
  if (result.warnings.length > 0) {
    lines.push(`${borderColor}${'─'.repeat(w)}${C.reset}`);
    for (const w of result.warnings) {
      lines.push(`  ${C.yellow}${C.bold}!! ${w}${C.reset}`);
    }
  }

  // Meta cost
  lines.push(`${borderColor}${'─'.repeat(w)}${C.reset}`);
  lines.push(`  ${C.dim}Estimation cost: $${result.estimation_meta_cost.toFixed(4)}${C.reset}`);
  lines.push(`  ${C.dim}${result.reasoning}${C.reset}`);
  lines.push(`${borderColor}${'─'.repeat(w)}${C.reset}`);
  lines.push('');

  return lines.join('\n');
}

function formatTokens(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return `${n}`;
}

function formatConfidence(c) {
  const pct = Math.round(c * 100);
  if (c >= 0.8) return `${C.green}${pct}%${C.reset}`;
  if (c >= 0.5) return `${C.yellow}${pct}%${C.reset}`;
  return `${C.red}${pct}%${C.reset}`;
}

function colorCost(str, value, threshold) {
  if (value > threshold * 2) return `${C.red}${C.bold}${str}${C.reset}`;
  if (value > threshold) return `${C.yellow}${C.bold}${str}${C.reset}`;
  return `${C.green}${str}${C.reset}`;
}

function colorTime(str, minutes, threshold) {
  if (minutes > threshold * 2) return `${C.red}${C.bold}${str}${C.reset}`;
  if (minutes > threshold) return `${C.yellow}${C.bold}${str}${C.reset}`;
  return `${C.green}${str}${C.reset}`;
}

// Compact one-line format for hook integration
export function formatCompact(result) {
  const cost = `$${result.estimated_cost.totalCost.toFixed(2)}`;
  const timeMin = Math.ceil(result.estimated_time.seconds / 60);
  const tokens = formatTokens(result.estimated_input_tokens + result.estimated_output_tokens);
  const warn = result.warnings.length > 0 ? ' !!' : '';
  return `[TCE] ${cost} | ~${timeMin}min | ${tokens} tokens | ${result.category}${warn}`;
}

// JSON output
export function formatJSON(result) {
  return JSON.stringify(result, null, 2);
}
