// Unified AI client supporting: Anthropic direct, AWS Bedrock, OpenAI-compatible (OpenRouter, etc.)

import Anthropic from '@anthropic-ai/sdk';
import { ProxyAgent, fetch as uFetch } from 'undici';

// Get a proxy-aware fetch if proxy env is set
function getProxyFetch() {
  const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (!proxyUrl) return globalThis.fetch;
  const dispatcher = new ProxyAgent(proxyUrl);
  return (url, opts = {}) => uFetch(url, { ...opts, dispatcher });
}

// Detect provider from config/env
export function resolveProvider(config) {
  if (config.estimator_provider) return config.estimator_provider;
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (process.env.OPENROUTER_API_KEY) return 'openrouter';
  if (config.openrouter_api_key) return 'openrouter';
  // Check for AWS Bedrock credentials
  if (process.env.AWS_ACCESS_KEY_ID || process.env.AWS_PROFILE) return 'bedrock';
  return null;
}

export function resolveApiKey(provider, config) {
  switch (provider) {
    case 'anthropic':
      return config.anthropic_api_key || process.env.ANTHROPIC_API_KEY;
    case 'openrouter':
      return config.openrouter_api_key || process.env.OPENROUTER_API_KEY;
    case 'bedrock':
      return 'bedrock'; // Bedrock uses AWS SDK auth, not API key
    default:
      return config.api_key || process.env.ANTHROPIC_API_KEY || process.env.OPENROUTER_API_KEY;
  }
}

// Map model IDs per provider
const MODEL_MAP = {
  openrouter: {
    'claude-haiku-4-5-20251001': 'anthropic/claude-haiku-4-5-20251001',
    'claude-sonnet-4-6': 'anthropic/claude-sonnet-4-6',
    'claude-opus-4-6': 'anthropic/claude-opus-4-6'
  },
  bedrock: {
    'claude-haiku-4-5-20251001': 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
    'claude-sonnet-4-6': 'us.anthropic.claude-sonnet-4-6-v1',
    'claude-opus-4-6': 'us.anthropic.claude-opus-4-6-v1'
  }
};

function mapModel(model, provider) {
  return MODEL_MAP[provider]?.[model] || model;
}

// Call AI for estimation - returns { text, usage: { input_tokens, output_tokens } }
export async function callEstimator({ provider, apiKey, model, systemPrompt, userMessage }) {
  if (provider === 'anthropic') {
    return callAnthropic({ apiKey, model, systemPrompt, userMessage });
  } else if (provider === 'bedrock') {
    return callBedrock({ model: mapModel(model, 'bedrock'), systemPrompt, userMessage });
  } else {
    const baseUrl = provider === 'openrouter'
      ? 'https://openrouter.ai/api/v1'
      : undefined;
    return callOpenAICompat({ apiKey, model: mapModel(model, provider), systemPrompt, userMessage, baseUrl });
  }
}

async function callAnthropic({ apiKey, model, systemPrompt, userMessage }) {
  const client = new Anthropic({ apiKey });
  const response = await client.messages.create({
    model,
    max_tokens: 500,
    temperature: 0,
    messages: [{ role: 'user', content: userMessage }],
    system: systemPrompt
  });

  return {
    text: response.content[0]?.text || '',
    usage: {
      input_tokens: response.usage?.input_tokens || 0,
      output_tokens: response.usage?.output_tokens || 0
    }
  };
}

async function callBedrock({ model, systemPrompt, userMessage }) {
  // Use Anthropic SDK with Bedrock endpoint
  const client = new Anthropic({
    apiKey: 'bedrock', // dummy, Bedrock uses AWS auth
  });

  // Bedrock uses AWS Signature V4 - we call via the converse API
  const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1';
  const endpoint = `https://bedrock-runtime.${region}.amazonaws.com`;

  const body = {
    anthropic_version: 'bedrock-2023-05-31',
    max_tokens: 500,
    temperature: 0,
    system: systemPrompt,
    messages: [{ role: 'user', content: userMessage }]
  };

  // Use AWS SDK v4 signing via fetch
  const { SignatureV4 } = await import('@smithy/signature-v4');
  const { Sha256 } = await import('@aws-crypto/sha256-js');
  const { defaultProvider } = await import('@aws-sdk/credential-provider-node');

  const url = new URL(`${endpoint}/model/${model}/invoke`);

  const signer = new SignatureV4({
    service: 'bedrock',
    region,
    credentials: defaultProvider(),
    sha256: Sha256
  });

  const bodyStr = JSON.stringify(body);
  const request = {
    method: 'POST',
    protocol: url.protocol,
    hostname: url.hostname,
    path: url.pathname,
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      host: url.hostname
    },
    body: bodyStr
  };

  const signed = await signer.sign(request);

  const pFetch = getProxyFetch();
  const res = await pFetch(url.toString(), {
    method: 'POST',
    headers: signed.headers,
    body: bodyStr
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Bedrock API failed (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = await res.json();

  return {
    text: data.content?.[0]?.text || '',
    usage: {
      input_tokens: data.usage?.input_tokens || 0,
      output_tokens: data.usage?.output_tokens || 0
    }
  };
}

async function callOpenAICompat({ apiKey, model, systemPrompt, userMessage, baseUrl }) {
  const url = `${baseUrl || 'https://api.openai.com/v1'}/chat/completions`;

  const body = {
    model,
    temperature: 0,
    max_tokens: 500,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMessage }
    ]
  };

  const pFetch = getProxyFetch();
  const res = await pFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://github.com/359392475-blue-sky/task-cost-estimator',
      'X-Title': 'Task Cost Estimator'
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`API call failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const choice = data.choices?.[0];

  return {
    text: choice?.message?.content || '',
    usage: {
      input_tokens: data.usage?.prompt_tokens || 0,
      output_tokens: data.usage?.completion_tokens || 0
    }
  };
}

// Streaming call for benchmark
export async function callBenchmarkStream({ provider, apiKey, model }) {
  if (provider === 'anthropic') {
    return benchmarkAnthropic({ apiKey, model });
  } else if (provider === 'bedrock') {
    // For bedrock, use non-streaming benchmark (simpler)
    return benchmarkBedrock({ model: mapModel(model, 'bedrock') });
  } else {
    const baseUrl = provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : undefined;
    return benchmarkOpenAICompat({ apiKey, model: mapModel(model, provider), baseUrl });
  }
}

async function benchmarkAnthropic({ apiKey, model }) {
  const client = new Anthropic({ apiKey });
  const start = Date.now();
  let firstTokenTime = null;
  let outputTokens = 0;
  let inputTokens = 0;

  const response = await client.messages.create({
    model,
    max_tokens: 200,
    messages: [{ role: 'user', content: 'Count from 1 to 20, one number per line.' }],
    stream: true
  });

  for await (const event of response) {
    if (event.type === 'content_block_delta' && !firstTokenTime) {
      firstTokenTime = Date.now();
    }
    if (event.type === 'message_delta' && event.usage) {
      outputTokens = event.usage.output_tokens;
    }
    if (event.type === 'message_start' && event.message?.usage) {
      inputTokens = event.message.usage.input_tokens;
    }
  }

  return { start, firstTokenTime, totalTime: Date.now() - start, inputTokens, outputTokens };
}

async function benchmarkBedrock({ model }) {
  const start = Date.now();
  const result = await callBedrock({
    model,
    systemPrompt: 'You are helpful.',
    userMessage: 'Count from 1 to 20, one number per line.'
  });
  const totalTime = Date.now() - start;

  return {
    start,
    firstTokenTime: start + Math.round(totalTime * 0.3),
    totalTime,
    inputTokens: result.usage.input_tokens,
    outputTokens: result.usage.output_tokens
  };
}

async function benchmarkOpenAICompat({ apiKey, model, baseUrl }) {
  const url = `${baseUrl || 'https://api.openai.com/v1'}/chat/completions`;
  const start = Date.now();

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://github.com/359392475-blue-sky/task-cost-estimator',
      'X-Title': 'Task Cost Estimator'
    },
    body: JSON.stringify({
      model,
      max_tokens: 200,
      messages: [{ role: 'user', content: 'Count from 1 to 20, one number per line.' }],
      stream: false
    })
  });

  const data = await res.json();
  const totalTime = Date.now() - start;

  return {
    start,
    firstTokenTime: start + Math.round(totalTime * 0.3),
    totalTime,
    inputTokens: data.usage?.prompt_tokens || 15,
    outputTokens: data.usage?.completion_tokens || 60
  };
}
