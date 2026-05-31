import { readFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getDataDir, ensureDataDir } from './config.js';

function historyPath() {
  return join(getDataDir(), 'history.jsonl');
}

export async function appendRecord(record) {
  await ensureDataDir();
  const entry = {
    timestamp: new Date().toISOString(),
    ...record
  };
  await appendFile(historyPath(), JSON.stringify(entry) + '\n');
  return entry;
}

export async function loadHistory() {
  try {
    const raw = await readFile(historyPath(), 'utf-8');
    return raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  } catch {
    return [];
  }
}

export async function getRecentHistory(n = 50) {
  const all = await loadHistory();
  return all.slice(-n);
}

// Find similar historical tasks (simple keyword overlap for now, can upgrade later)
export async function findSimilar(query, limit = 5) {
  const all = await loadHistory();
  if (all.length === 0) return [];

  const queryWords = new Set(query.toLowerCase().split(/\s+/).filter(w => w.length > 2));

  const scored = all
    .filter(r => r.actual_input_tokens) // only completed records
    .map(r => {
      const taskWords = (r.query || '').toLowerCase().split(/\s+/).filter(w => w.length > 2);
      const overlap = taskWords.filter(w => queryWords.has(w)).length;
      const score = overlap / Math.max(queryWords.size, 1);
      return { ...r, similarity: score };
    })
    .filter(r => r.similarity > 0)
    .sort((a, b) => b.similarity - a.similarity);

  return scored.slice(0, limit);
}
