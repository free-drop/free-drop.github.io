import assert from 'node:assert/strict';
import test from 'node:test';
import { getSeason } from '../js/data/live.js';
import { LIVE_DATA_ENABLED } from '../js/config.js';

class MemoryStorage {
  values = new Map();

  getItem(key) {
    return this.values.get(key) ?? null;
  }

  setItem(key, value) {
    this.values.set(key, value);
  }

  removeItem(key) {
    this.values.delete(key);
  }
}

const compactSeason = {
  _meta: { stationName: 'Synthetic station', built: '2026-11-26' },
  station: '290',
  start: '2020-04-01',
  seasons: {
    2020: { P_mm: [1.2, null], ETref_mm: [0.8, 0.9] }
  }
};

const response = climate => ({
  ok: true,
  headers: { get: () => '2026-11-26T00:00:00.000Z' },
  json: async () => climate
});

test('live climate success validates, expands, and caches the compact data', async () => {
  const storage = new MemoryStorage();
  let requestUrl = '';
  const result = await getSeason('290', {
    enabled: true,
    endpoint: 'https://worker.example/',
    storage,
    season: { startDate: '04-01', endDate: '04-02' },
    fetchImpl: async url => {
      requestUrl = url;
      return response(compactSeason);
    }
  });

  assert.equal(requestUrl, 'https://worker.example/season?station=290');
  assert.equal(result.provenance, 'live');
  assert.equal(result.asOf, '2026-11-26T00:00:00.000Z');
  assert.deepEqual(result.data.days, [
    { date: '2020-04-01', P_mm: 1.2, ETref_mm: 0.8 },
    { date: '2020-04-02', P_mm: null, ETref_mm: 0.9 }
  ]);
  assert.ok(storage.getItem('freedrop.climate.v1.290'));
});

test('live timeout falls back to the last validated cache with an explanatory note', async () => {
  const storage = new MemoryStorage();
  storage.setItem('freedrop.climate.v1.290', JSON.stringify({
    data: compactSeason,
    asOf: '2026-11-25'
  }));
  const result = await getSeason('290', {
    enabled: true,
    endpoint: 'https://worker.example',
    storage,
    timeoutMs: 5,
    fetchImpl: (_url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })
  });

  assert.equal(result.provenance, 'cached');
  assert.equal(result.asOf, '2026-11-25');
  assert.match(result.note, /timed out/);
});

test('missing cache falls back to the baked climate snapshot', async () => {
  const result = await getSeason('290', {
    enabled: true,
    endpoint: 'https://worker.example',
    storage: new MemoryStorage(),
    fetchImpl: async () => ({ ok: false, status: 503 }),
    bakedLoader: async () => compactSeason
  });

  assert.equal(result.provenance, 'baked');
  assert.equal(result.asOf, '2026-11-26');
  assert.match(result.note, /HTTP 503/);
});

test('malformed live climate falls back to baked data and exposes the validation error', async () => {
  const malformed = {
    ...compactSeason,
    seasons: { 2020: { P_mm: [1], ETref_mm: [] } }
  };
  const result = await getSeason('290', {
    enabled: true,
    endpoint: 'https://worker.example',
    storage: new MemoryStorage(),
    fetchImpl: async () => response(malformed),
    bakedLoader: async () => compactSeason
  });

  assert.equal(result.provenance, 'baked');
  assert.match(result.note, /Invalid climate season/);
});

test('disabled live mode never calls fetch and returns the baked version', async () => {
  let fetchCalls = 0;
  const result = await getSeason('290', {
    enabled: LIVE_DATA_ENABLED,
    endpoint: 'https://worker.example',
    fetchImpl: async () => {
      fetchCalls += 1;
      return response(compactSeason);
    },
    bakedLoader: async () => compactSeason
  });

  assert.equal(LIVE_DATA_ENABLED, false);
  assert.equal(fetchCalls, 0);
  assert.equal(result.provenance, 'baked');
  assert.equal(result.note, null);
});

test('live and baked paths expand an overlapping synthetic season identically', async () => {
  const live = await getSeason('290', {
    enabled: true,
    endpoint: 'https://worker.example',
    storage: new MemoryStorage(),
    fetchImpl: async () => response(compactSeason),
    bakedLoader: async () => compactSeason
  });
  const baked = await getSeason('290', {
    enabled: false,
    bakedLoader: async () => compactSeason
  });

  assert.deepEqual(live.data.days, baked.data.days);
});
