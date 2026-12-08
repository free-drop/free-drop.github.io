import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { loadData } from '../js/data/loadData.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('the shipped data files pass the same validation the site runs on load', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    const text = await readFile(join(ROOT, String(url)), 'utf8');
    return { ok: true, json: async () => JSON.parse(text) };
  };
  try {
    const { data } = await loadData();
    assert.ok(data.solutions.solutions.length > 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
