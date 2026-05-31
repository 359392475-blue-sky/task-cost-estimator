#!/usr/bin/env node

import { estimate } from '../src/estimator.js';
import { appendRecord, loadHistory } from '../src/history.js';
import { calibrate } from '../src/calibrator.js';
import { runBenchmark } from '../src/benchmark.js';
import { loadConfig, updateConfig } from '../src/config.js';
import { listModels } from '../src/pricing.js';
import { formatEstimate, formatCompact, formatJSON } from '../src/formatter.js';

const args = process.argv.slice(2);
const command = args[0];

function parseFlags(args) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(args[i]);
    }
  }
  return { flags, positional };
}

async function main() {
  try {
    switch (command) {
      case 'estimate':
      case 'e':
      case undefined: {
        // tce estimate "task description" or tce "task description"
        const startIdx = (command === 'estimate' || command === 'e') ? 1 : 0;
        const { flags, positional } = parseFlags(args.slice(startIdx));
        const query = positional.join(' ') || flags.query;

        if (!query) {
          // Read from stdin if piped
          if (!process.stdin.isTTY) {
            const chunks = [];
            for await (const chunk of process.stdin) chunks.push(chunk);
            const stdinQuery = Buffer.concat(chunks).toString().trim();
            if (stdinQuery) {
              const result = await estimate(stdinQuery, {
                targetModel: flags.model || flags['target-model'],
                estimatorModel: flags['estimator-model'],
                apiKey: flags['api-key']
              });
              output(result, flags);
              break;
            }
          }
          console.log(USAGE);
          process.exit(1);
        }

        const result = await estimate(query, {
          targetModel: flags.model || flags['target-model'],
          estimatorModel: flags['estimator-model'],
          apiKey: flags['api-key']
        });
        output(result, flags);
        break;
      }

      case 'record': {
        // tce record --query "..." --input-tokens 50000 --output-tokens 12000 --time 120 --rounds 15
        const { flags } = parseFlags(args.slice(1));
        if (!flags.query) {
          console.error('Usage: tce record --query "task" --input-tokens N --output-tokens N --time SECONDS [--rounds N] [--model MODEL]');
          process.exit(1);
        }
        const record = await appendRecord({
          query: flags.query,
          model: flags.model,
          actual_input_tokens: parseInt(flags['input-tokens']) || 0,
          actual_output_tokens: parseInt(flags['output-tokens']) || 0,
          actual_time_s: parseFloat(flags.time) || 0,
          actual_rounds: parseInt(flags.rounds) || null,
          actual_cost: parseFloat(flags.cost) || null,
          // If we have estimated values from a prior estimate, include them
          estimated_input_tokens: parseInt(flags['est-input']) || null,
          estimated_output_tokens: parseInt(flags['est-output']) || null,
          estimated_cost: parseFloat(flags['est-cost']) || null,
          estimated_time_s: parseFloat(flags['est-time']) || null
        });
        console.log(`Recorded: ${record.query.slice(0, 60)}... at ${record.timestamp}`);
        break;
      }

      case 'calibrate': {
        const result = await calibrate();
        if (result.message) {
          console.log(result.message);
        } else {
          console.log('Calibration complete:');
          console.log(`  Input tokens factor:  ${result.factor_input_tokens}x`);
          console.log(`  Output tokens factor: ${result.factor_output_tokens}x`);
          console.log(`  Cost factor:          ${result.factor_cost}x`);
          console.log(`  Time factor:          ${result.factor_time}x`);
          console.log(`  Based on ${result.sample_count} tasks`);
        }
        break;
      }

      case 'benchmark': {
        const { flags } = parseFlags(args.slice(1));
        console.log('Running network benchmark...');
        const result = await runBenchmark({
          apiKey: flags['api-key'],
          provider: flags.provider
        });
        console.log(`  Output speed: ${result.output_tps} tokens/s`);
        console.log(`  Input speed:  ${result.input_tps} tokens/s`);
        console.log(`  Latency:      ${result.latency_ms}ms`);
        console.log(`  Provider:     ${result.provider}`);
        console.log('Saved to config.');
        break;
      }

      case 'config': {
        const { flags } = parseFlags(args.slice(1));
        if (Object.keys(flags).length === 0) {
          const config = await loadConfig();
          console.log(JSON.stringify(config, null, 2));
        } else {
          // Set config values
          const update = {};
          if (flags.model) update.target_model = flags.model;
          if (flags['estimator-model']) update.estimator_model = flags['estimator-model'];
          if (flags.provider) update.estimator_provider = flags.provider;
          if (flags['openrouter-key']) update.openrouter_api_key = flags['openrouter-key'];
          if (flags['anthropic-key']) update.anthropic_api_key = flags['anthropic-key'];
          if (flags['cost-threshold']) update.threshold = { cost_usd: parseFloat(flags['cost-threshold']) };
          if (flags['time-threshold']) update.threshold = { ...update.threshold, time_minutes: parseFloat(flags['time-threshold']) };
          if (flags['token-threshold']) update.threshold = { ...update.threshold, tokens_k: parseFloat(flags['token-threshold']) };
          const result = await updateConfig(update);
          console.log('Config updated:', JSON.stringify(result, null, 2));
        }
        break;
      }

      case 'models': {
        const models = await listModels();
        console.log('Available models:');
        for (const m of models) {
          console.log(`  ${m.id.padEnd(30)} $${m.input}/MTok in, $${m.output}/MTok out  (${m.provider})`);
        }
        break;
      }

      case 'history': {
        const { flags } = parseFlags(args.slice(1));
        const n = parseInt(flags.n) || 20;
        const history = await loadHistory();
        const recent = history.slice(-n);
        if (recent.length === 0) {
          console.log('No history yet. Use "tce record" to log completed tasks.');
        } else {
          for (const r of recent) {
            const cost = r.actual_cost ? `$${r.actual_cost.toFixed(2)}` : '?';
            const tokens = r.actual_input_tokens
              ? `${Math.round(r.actual_input_tokens / 1000)}K/${Math.round(r.actual_output_tokens / 1000)}K`
              : '?';
            console.log(`  ${r.timestamp?.slice(0, 16)} | ${cost.padEnd(7)} | ${tokens.padEnd(10)} | ${(r.query || '').slice(0, 50)}`);
          }
        }
        break;
      }

      case 'help':
      case '--help':
      case '-h':
        console.log(USAGE);
        break;

      default:
        // Treat as estimate query directly: tce "do something"
        const { flags: f, positional: p } = parseFlags(args);
        const q = p.join(' ');
        if (q) {
          const result = await estimate(q, {
            targetModel: f.model || f['target-model'],
            estimatorModel: f['estimator-model'],
            apiKey: f['api-key']
          });
          output(result, f);
        } else {
          console.log(USAGE);
        }
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

function output(result, flags) {
  if (flags.json) {
    console.log(formatJSON(result));
  } else if (flags.compact) {
    console.log(formatCompact(result));
  } else {
    console.log(formatEstimate(result));
  }
  // Exit with code 1 if warnings present (useful for hooks)
  if (result.warnings.length > 0 && flags.strict) {
    process.exit(1);
  }
}

const USAGE = `
Task Cost Estimator (tce) - AI-powered task cost prediction

Usage:
  tce "task description"                 Estimate cost for a task
  tce estimate "task" [options]          Same as above, explicit
  tce record --query "task" [options]    Log actual task data for calibration
  tce calibrate                          Run calibration from history
  tce benchmark                          Measure network speed
  tce config                             View current config
  tce config --cost-threshold 1.0        Set cost warning threshold
  tce models                             List supported models & pricing
  tce history                            View task history

Options:
  --model MODEL            Target model (default: claude-opus-4-6)
  --estimator-model MODEL  Model used for estimation (default: haiku)
  --api-key KEY            Anthropic API key (or set ANTHROPIC_API_KEY)
  --json                   Output as JSON
  --compact                One-line output (for hooks)
  --strict                 Exit code 1 if over threshold

Examples:
  tce "refactor the auth module to use JWT"
  tce "fix the login bug on mobile" --model claude-sonnet-4-6
  echo "add dark mode" | tce estimate
  tce config --cost-threshold 2.0 --time-threshold 10
`;

main();
