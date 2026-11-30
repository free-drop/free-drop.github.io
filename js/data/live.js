import { LIVE_DATA_ENABLED, LIVE_ENDPOINT } from '../config.js';
import { expandClimate } from './climateFormat.js';
import { loadClimate } from './loadData.js';

const CACHE_PREFIX = 'freedrop.climate.v1.';
const DEFAULT_TIMEOUT_MS = 4000;

/**
 * Load one station season from live data, the last valid browser cache, or the baked snapshot.
 * @param {string|number} station KNMI station identifier
 * @param {object} options Injectable adapters for tests and alternate deployments
 * @returns {Promise<{data: object, provenance: 'live'|'cached'|'baked', asOf: string|null, note: string|null}>}
 */
export async function getSeason(station, options = {}) {
  const stationId = String(station);
  if (!/^\d+$/.test(stationId)) {
    throw new TypeError('A numeric KNMI station is required to load climate data.');
  }

  const enabled = options.enabled ?? LIVE_DATA_ENABLED;
  const endpoint = options.endpoint ?? LIVE_ENDPOINT;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const storage = options.storage ?? availableStorage();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const season = options.season ?? null;
  const bakedLoader = options.bakedLoader ?? (id => loadClimate(id, season));
  const issues = [];

  if (enabled && endpoint) {
    try {
      if (typeof fetchImpl !== 'function') throw new TypeError('Fetch is unavailable for live climate data.');
      const live = await requestLive(stationId, endpoint, fetchImpl, timeoutMs);
      const data = expandClimate(live.climate, { station: stationId, season });
      const note = cacheClimate(storage, stationId, live.climate, live.asOf);
      return { data, provenance: 'live', asOf: live.asOf, note };
    } catch (error) {
      issues.push(`Live climate data was unavailable or invalid: ${errorMessage(error)}`);
    }
  } else if (enabled) {
    issues.push('Live climate data is enabled, but LIVE_ENDPOINT is not configured.');
  }

  const cached = readCachedClimate(storage, stationId);
  if (cached.data) {
    try {
      const data = expandClimate(cached.data, { station: stationId, season });
      return {
        data,
        provenance: 'cached',
        asOf: cached.asOf,
        note: issues.length ? issues.join(' ') : null
      };
    } catch (error) {
      issues.push(`The saved climate copy was invalid: ${errorMessage(error)}`);
      const clearNote = removeCachedClimate(storage, stationId);
      if (clearNote) issues.push(clearNote);
    }
  } else if (cached.note) {
    issues.push(cached.note);
  }

  try {
    const climate = await bakedLoader(stationId);
    const data = expandClimate(climate, { station: stationId, season });
    return {
      data,
      provenance: 'baked',
      asOf: climate?._meta?.built ?? null,
      note: issues.length ? issues.join(' ') : null
    };
  } catch (error) {
    const details = [...issues, `Baked climate data was unavailable or invalid: ${errorMessage(error)}`];
    throw new Error(details.join(' '), { cause: error });
  }
}

function availableStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

async function requestLive(station, endpoint, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error(`Live climate request timed out after ${timeoutMs} ms.`));
    }, timeoutMs);
  });
  const request = (async () => {
    const base = endpoint.replace(/\/+$/, '');
    const url = `${base}/season?station=${encodeURIComponent(station)}`;
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Live climate endpoint returned HTTP ${response.status}.`);
    const payload = await response.json();
    const climate = payload?.data ?? payload;
    const asOf = response.headers?.get?.('X-Data-As-Of')
      ?? payload?.asOf
      ?? new Date().toISOString();
    return { climate, asOf };
  })();
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}

function cacheClimate(storage, station, climate, asOf) {
  if (!storage) return 'Live data was used, but browser storage is unavailable for caching.';
  try {
    storage.setItem(`${CACHE_PREFIX}${station}`, JSON.stringify({ data: climate, asOf }));
    return null;
  } catch (error) {
    return `Live data was used, but the browser could not save a cache copy: ${errorMessage(error)}`;
  }
}

function readCachedClimate(storage, station) {
  if (!storage) return { data: null, asOf: null, note: null };
  let saved;
  try {
    saved = storage.getItem(`${CACHE_PREFIX}${station}`);
  } catch (error) {
    return { data: null, asOf: null, note: `The browser climate cache could not be read: ${errorMessage(error)}` };
  }
  if (saved === null) return { data: null, asOf: null, note: null };
  try {
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.asOf !== 'string' || !parsed.data) {
      throw new TypeError('Saved climate cache entry has an invalid shape.');
    }
    return { data: parsed.data, asOf: parsed.asOf, note: null };
  } catch (error) {
    const clearNote = removeCachedClimate(storage, station);
    return {
      data: null,
      asOf: null,
      note: `The saved climate cache was invalid${clearNote ? ` and could not be cleared: ${clearNote}` : ' and has been cleared'}: ${errorMessage(error)}`
    };
  }
}

function removeCachedClimate(storage, station) {
  try {
    storage?.removeItem(`${CACHE_PREFIX}${station}`);
    return null;
  } catch (error) {
    return `Could not clear the invalid climate cache: ${errorMessage(error)}`;
  }
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}