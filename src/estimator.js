import { loadConfig } from './config.js';
import { loadPricing, calculateCost } from './pricing.js';
import { loadCalibration, applyCalibration } from './calibrator.js';
import { estimateTime } from './benchmark.js';
import { findSimilar } from './history.js';
import { callEstimator, resolveProvider, resolveApiKey } from './ai-client.js';

const ESTIMATION_PROMPT = `You are a task cost estimator for AI coding assistants (like Claude Code, Cursor, Copilot, etc).

Given a user's task description, estimate the computational resources the AI agent will consume to complete it.

Think step by step about:
1. **Task understanding**: What exactly needs to be done?
2. **File operations**: How many files need to be read? How many edits/creates?
3. **Search operations**: How many grep/glob searches to understand the codebase?
4. **Shell commands**: Tests, builds, installs, git operations?
5. **Reasoning complexity**: Does this need deep analysis, or is it straightforward?
6. **Iteration rounds**: How many back-and-forth rounds with the user or tool calls?
7. **Context accumulation**: Each round carries growing conversation history.

CRITICAL: In multi-round agentic sessions, context GROWS. Round 1 might use 2K input tokens, but round 10 could use 40K+ because it includes all prior conversation. Account for this cumulative growth.

Typical patterns:
- Simple question/explain: 1-2 rounds, ~5K total tokens
- Small bug fix: 3-8 rounds, ~30K-80K total tokens
- Medium feature: 10-25 rounds, ~100K-300K total tokens
- Large refactor: 20-50 rounds, ~200K-800K total tokens
- Complex new system: 40-100+ rounds, ~500K-2M+ total tokens

Return ONLY valid JSON (no markdown, no code fences):
{
  "category": "question|bug_fix|small_feature|medium_feature|large_feature|refactor|config|devops|research|other",
  "complexity": <1-10>,
  "estimated_rounds": <number>,
  "estimated_input_tokens": <total across all rounds>,
  "estimated_output_tokens": <total across all rounds>,
  "confidence": <0.0-1.0>,
  "reasoning": "<1-2 sentence explanation>"
}`;

export async function estimate(query, options = {}) {
  const config = await loadConfig();

  // Resolve AI provider and key
  const provider = options.provider || resolveProvider(config);
  if (!provider) {
    throw new Error('No AI provider configured. Set ANTHROPIC_API_KEY, OPENROUTER_API_KEY, or configure in tce config.');
  }
  const apiKey = options.apiKey || resolveApiKey(provider, config);
  if (!apiKey) {
    throw new Error(`No API key for provider "${provider}". Set the env var or run: tce config --${provider}-key YOUR_KEY`);
  }

  const targetModel = options.targetModel || config.target_model;
  const estimatorModel = options.estimatorModel || config.estimator_model;

  // Load pricing and calibration in parallel
  const [pricing, calibration, similar] = await Promise.all([
    loadPricing(config.pricing_override),
    loadCalibration(),
    findSimilar(query, 3)
  ]);

  const modelPricing = pricing[targetModel];
  if (!modelPricing) {
    throw new Error(`Unknown model: ${targetModel}. Run "tce models" to list available models.`);
  }

  // Build context for the estimator
  let contextHint = '';
  if (similar.length > 0) {
    contextHint = '\n\nHistorical similar tasks for reference:\n' +
      similar.map(s =>
        `- "${s.query?.slice(0, 80)}..." → actual: ${s.actual_input_tokens}in/${s.actual_output_tokens}out, ${s.actual_rounds || '?'} rounds`
      ).join('\n');
  }

  // Call the estimator AI
  const userMessage = `Task to estimate:\n"${query}"${contextHint}\n\nThe task will run on model: ${targetModel} (context window: ${modelPricing.context_window} tokens)`;

  const response = await callEstimator({
    provider,
    apiKey,
    model: estimatorModel,
    systemPrompt: ESTIMATION_PROMPT,
    userMessage
  });

  // Parse AI response
  const text = response.text;
  let aiEstimate;
  try {
    aiEstimate = JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      aiEstimate = JSON.parse(match[0]);
    } else {
      throw new Error(`Estimator returned invalid JSON: ${text.slice(0, 200)}`);
    }
  }

  // Apply calibration
  const calibrated = applyCalibration({
    input_tokens: aiEstimate.estimated_input_tokens,
    output_tokens: aiEstimate.estimated_output_tokens
  }, calibration);

  const inputTokens = calibrated.input_tokens;
  const outputTokens = calibrated.output_tokens;

  // Calculate cost
  const cost = calculateCost(modelPricing, inputTokens, outputTokens);

  // Estimate time
  const time = estimateTime(inputTokens, outputTokens, aiEstimate.estimated_rounds, config.benchmark);

  // Check thresholds
  const threshold = config.threshold;
  const warnings = [];
  if (threshold.enabled) {
    if (cost.totalCost > threshold.cost_usd) {
      warnings.push(`Cost $${cost.totalCost.toFixed(2)} exceeds threshold $${threshold.cost_usd.toFixed(2)}`);
    }
    if (time.seconds / 60 > threshold.time_minutes) {
      warnings.push(`Time ~${Math.ceil(time.seconds / 60)}min exceeds threshold ${threshold.time_minutes}min`);
    }
    if ((inputTokens + outputTokens) / 1000 > threshold.tokens_k) {
      warnings.push(`Tokens ~${Math.round((inputTokens + outputTokens) / 1000)}K exceeds threshold ${threshold.tokens_k}K`);
    }
  }

  // Cost of the estimation call itself
  const estimatorPricing = pricing[estimatorModel] || { input: 0.8, output: 4.0 };
  const estimationCost = calculateCost(
    estimatorPricing,
    response.usage.input_tokens,
    response.usage.output_tokens
  );

  return {
    query,
    target_model: targetModel,
    estimator_model: estimatorModel,
    provider,
    category: aiEstimate.category,
    complexity: aiEstimate.complexity,
    confidence: aiEstimate.confidence,
    reasoning: aiEstimate.reasoning,
    estimated_rounds: aiEstimate.estimated_rounds,
    estimated_input_tokens: inputTokens,
    estimated_output_tokens: outputTokens,
    estimated_cost: cost,
    estimated_time: time,
    calibration_applied: calibration.sample_count > 0,
    calibration_samples: calibration.sample_count,
    estimation_meta_cost: estimationCost.totalCost,
    warnings,
    threshold: config.threshold
  };
}
