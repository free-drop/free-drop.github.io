import { expandClimate } from '../js/data/climateFormat.js';

const OPEN_DATA_API = 'https://api.dataplatform.knmi.nl/open-data/v1';
const PAGE_SIZE = 500;
const CACHE_SECONDS = 86_400;
const KDP_CONFIG = {
  datasetName: 'TODO(team): confirm the KNMI Data Platform dataset name',
  datasetVersion: 'TODO(team): confirm the dataset version',
  filePattern: 'TODO(team): confirm the station/year filename pattern'
};

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    if (url.pathname !== '/season') return jsonResponse({ error: 'Not found.' }, 404);
    if (request.method !== 'GET') return jsonResponse({ error: 'Use GET.' }, 405);

    const station = url.searchParams.get('station');
    if (!station || !/^\d+$/.test(station)) {
      return jsonResponse({ error: 'A numeric station query parameter is required.' }, 400);
    }

    const configurationIssue = Object.values(KDP_CONFIG).find(value => value.startsWith('TODO(team):'));
    if (configurationIssue) return jsonResponse({ error: configurationIssue }, 503);
    if (!env.KNMI_KDP_API_KEY) {
      return jsonResponse({ error: 'Set the KNMI_KDP_API_KEY Worker secret before deployment.' }, 503);
    }

    const cacheKey = new Request(`${url.origin}/__cache/season?station=${encodeURIComponent(station)}`);
    const cache = caches.default;
    const cached = await cache.match(cacheKey);
    if (cached) return cached;

    try {
      const { climate, asOf } = await fetchCurrentSeason(station, env.KNMI_KDP_API_KEY);
      const response = jsonResponse(climate, 200, {
        'X-Data-As-Of': asOf,
        'Cache-Control': `public, max-age=${CACHE_SECONDS}`
      });
      context.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    } catch (error) {
      console.error('KDP season request failed.', error);
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 502);
    }
  }
};

async function fetchCurrentSeason(station, apiKey) {
  const year = String(new Date().getUTCFullYear());
  const pattern = KDP_CONFIG.filePattern
    .replaceAll('{station}', station)
    .replaceAll('{year}', year);
  const files = await listFiles(apiKey);
  const file = files.find(item => matchesPattern(item.filename, pattern));
  if (!file) throw new Error(`No KDP file matches the configured pattern for station ${station}, season ${year}.`);

  const fileUrlEndpoint = `${OPEN_DATA_API}/datasets/${encodeURIComponent(KDP_CONFIG.datasetName)}`
    + `/versions/${encodeURIComponent(KDP_CONFIG.datasetVersion)}/files/${encodeURIComponent(file.filename)}/url`;
  const urlResponse = await fetch(fileUrlEndpoint, { headers: { Authorization: apiKey } });
  if (!urlResponse.ok) throw new Error(`KDP file URL request returned HTTP ${urlResponse.status}.`);
  const { temporaryDownloadUrl } = await urlResponse.json();
  if (typeof temporaryDownloadUrl !== 'string') throw new TypeError('KDP response did not contain a temporaryDownloadUrl.');

  const fileResponse = await fetch(temporaryDownloadUrl);
  if (!fileResponse.ok) throw new Error(`KDP file download returned HTTP ${fileResponse.status}.`);
  let climate;
  try {
    climate = await fileResponse.json();
  } catch (error) {
    throw new TypeError('The selected KDP file is not compact climate JSON; configure its verified parser before deployment.', { cause: error });
  }
  const expanded = expandClimate(climate, { station });
  const currentSeason = climate.seasons?.[year];
  if (!currentSeason) throw new Error(`KDP file does not contain current season ${year}.`);
  return {
    climate: { ...climate, seasons: { [year]: currentSeason } },
    asOf: file.lastModified ?? new Date().toISOString(),
    validatedDays: expanded.days.length
  };
}

async function listFiles(apiKey) {
  const files = [];
  let nextPageToken = null;
  do {
    const endpoint = new URL(
      `${OPEN_DATA_API}/datasets/${encodeURIComponent(KDP_CONFIG.datasetName)}`
        + `/versions/${encodeURIComponent(KDP_CONFIG.datasetVersion)}/files`
    );
    endpoint.searchParams.set('maxKeys', String(PAGE_SIZE));
    endpoint.searchParams.set('sorting', 'desc');
    endpoint.searchParams.set('orderBy', 'created');
    if (nextPageToken) endpoint.searchParams.set('nextPageToken', nextPageToken);
    const response = await fetch(endpoint, { headers: { Authorization: apiKey } });
    if (!response.ok) throw new Error(`KDP file listing returned HTTP ${response.status}.`);
    const listing = await response.json();
    if (!Array.isArray(listing.files)) throw new TypeError('KDP file listing response has no files array.');
    files.push(...listing.files);
    nextPageToken = listing.nextPageToken ?? null;
  } while (nextPageToken);
  return files;
}

function matchesPattern(filename, pattern) {
  const expression = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replaceAll('*', '.*')
    .replaceAll('?', '.');
  return new RegExp(`^${expression}$`).test(filename);
}

function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders }
  });
}
