import { loadConfig, updateConfig } from './config.js';
import { callBenchmarkStream, resolveProvider, resolveApiKey } from './ai-client.js';

// Measure actual network speed to the AI API
export async function runBenchmark(options = {}) {
  const config = await loadConfig();
  const provider = options.provider || resolveProvider(config);
  const apiKey = options.apiKey || resolveApiKey(provider, config);

  if (!apiKey) {
    throw new Error('No API key available for benchmark. Set ANTHROPIC_API_KEY or OPENROUTER_API_KEY.');
  }

  const model = options.model || config.estimator_model;

  const raw = await callBenchmarkStream({ provider, apiKey, model });

  const ttft = raw.firstTokenTime ? raw.firstTokenTime - raw.start : raw.totalTime;
  const generationTime = raw.totalTime - ttft;

  const output_tps = raw.outputTokens > 0 && generationTime > 0
    ? Math.round(raw.outputTokens / (generationTime / 1000))
    : 50;

  const result = {
    input_tps: raw.inputTokens > 0 && ttft > 0
      ? Math.round(raw.inputTokens / (ttft / 1000))
      : 2000,
    output_tps,
    latency_ms: ttft,
    measured_at: new Date().toISOString(),
    provider,
    model
  };

  await updateConfig({ benchmark: result });
  return result;
}

// Estimate time based on tokens and benchmark data
export function estimateTime(inputTokens, outputTokens, rounds, benchmark) {
  const defaults = {
    input_tps: 2000,
    output_tps: 60,
    latency_ms: 500
  };

  const b = benchmark?.output_tps ? benchmark : defaults;

  const totalLatency = rounds * (b.latency_ms / 1000);
  const totalGeneration = outputTokens / b.output_tps;
  const totalInput = inputTokens / b.input_tps;

  return {
    seconds: Math.round(totalLatency + totalGeneration + totalInput),
    breakdown: {
      network_s: Math.round(totalLatency * 10) / 10,
      generation_s: Math.round(totalGeneration * 10) / 10,
      processing_s: Math.round(totalInput * 10) / 10
    }
  };
}
