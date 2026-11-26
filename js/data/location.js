import { evaluateStationEligibility } from './stationEligibility.js';

const PDOK_SEARCH_URL = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free';
const ADDRESS_SEARCH_TIMEOUT_MS = 4000;
const ADDRESS_SEARCH_ROWS = 5;
const EARTH_MEAN_RADIUS_KM = 6371.0088;

/**
 * Search Dutch addresses and return up to five postcode/coordinate matches.
 * The request is optional; callers can keep the postcode location when this rejects or returns no matches.
 * @param {string} query Address text entered by the user
 * @param {typeof fetch} fetchImpl Fetch implementation, injectable for tests
 * @param {number} timeoutMs Maximum request duration in milliseconds
 * @returns {Promise<Array<{label: string, postcode: string, pc4: string, lat: number, lon: number}>>}
 * @see data/meta.json#sources.pdok-locatieserver
 */
export async function searchAddresses(query, fetchImpl = fetch, timeoutMs = ADDRESS_SEARCH_TIMEOUT_MS) {
  const searchText = String(query ?? '').trim();
  if (!searchText) return [];
  const url = new URL(PDOK_SEARCH_URL);
  url.searchParams.set('q', searchText);
  url.searchParams.set('fq', 'type:adres');
  url.searchParams.set('rows', String(ADDRESS_SEARCH_ROWS));
  const controller = new AbortController();
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error('Address search timed out.'));
      controller.abort();
    }, timeoutMs);
  });
  const request = (async () => {
    const response = await fetchImpl(url.toString(), { signal: controller.signal });
    if (!response.ok) throw new Error(`Address search failed: HTTP ${response.status}.`);
    const payload = await response.json();
    const documents = payload.response?.docs
      ?? payload.features?.map(feature => feature.properties)
      ?? [];
    if (!Array.isArray(documents)) throw new TypeError('Address search returned an invalid result list.');
    return documents.slice(0, 5).flatMap(document => {
      const postcode = String(document.postcode ?? '').trim();
      const coordinate = parseCoordinate(document.centroide_ll);
      const pc4 = /^([1-9]\d{3})/.exec(postcode)?.[1];
      if (!pc4 || !coordinate) return [];
      return [{
        label: String(document.weergavenaam ?? document.label ?? postcode),
        postcode,
        pc4,
        lat: coordinate.lat,
        lon: coordinate.lon
      }];
    });
  })();
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Keep the current postcode location when optional address lookup fails or finds no address.
 * @param {string} query Address text entered by the user
 * @param {object|null} postcodeLocation Previously resolved postcode location
 * @param {typeof fetch} fetchImpl Fetch implementation, injectable for tests
 * @param {number} timeoutMs Maximum request duration in milliseconds
 * @returns {Promise<{suggestions: Array<object>, postcodeLocation: object|null, fallback: boolean, error?: Error}>}
 * @see data/meta.json#sources.pdok-locatieserver
 */
export async function searchAddressesOrKeepPostcode(
  query,
  postcodeLocation,
  fetchImpl = fetch,
  timeoutMs = ADDRESS_SEARCH_TIMEOUT_MS
) {
  try {
    const suggestions = await searchAddresses(query, fetchImpl, timeoutMs);
    return { suggestions, postcodeLocation, fallback: suggestions.length === 0 };
  } catch (error) {
    return {
      suggestions: [],
      postcodeLocation,
      fallback: true,
      error: error instanceof Error ? error : new Error(String(error))
    };
  }
}

/**
 * Select the nearest eligible station by haversine distance.
 * @param {number} lat Latitude in decimal degrees
 * @param {number} lon Longitude in decimal degrees
 * @param {object} stationData Full station registry from data/stations.json
 * @param {object} parameters Parameter registry from data/parameters.json
 * @returns {{station: string, name: string, distanceKm: number}|null}
 * @see data/stations.json#stations
 * @see data/parameters.json#stationMinSeasons
 * @see data/parameters.json#stationMaxGapSeasons
 */
export function nearestStation(lat, lon, stationData, parameters) {
  const stations = stationData?.stations;
  const latestDataSeason = stationData?._meta?.latestDataSeason
    ?? Math.max(...Object.values(stations ?? {}).flatMap(details => details?.years ?? []));
  const minimumSeasons = parameters?.stationMinSeasons?.value;
  const maximumGapSeasons = parameters?.stationMaxGapSeasons?.value;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    !stations ||
    !Number.isInteger(minimumSeasons) ||
    !Number.isInteger(maximumGapSeasons) ||
    !Number.isFinite(latestDataSeason)
  ) return null;
  let nearest = null;
  for (const [station, details] of Object.entries(stations)) {
    if (!Number.isFinite(details?.lat) || !Number.isFinite(details?.lon)) continue;
    const seasons = Object.fromEntries(
      (Array.isArray(details.years) ? details.years : [])
        .map(year => [String(year), { complete: true }])
    );
    if (!evaluateStationEligibility(
      seasons,
      latestDataSeason,
      minimumSeasons,
      maximumGapSeasons
    ).eligible) continue;
    const distanceKm = haversineKm(lat, lon, details.lat, details.lon);
    if (!nearest || distanceKm < nearest.distanceKm) {
      nearest = { station, name: details.name, distanceKm };
    }
  }
  return nearest;
}

function parseCoordinate(value) {
  if (typeof value !== 'string') return null;
  const point = /^POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)$/i.exec(value);
  if (!point) return null;
  const lon = Number(point[1]);
  const lat = Number(point[2]);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const radians = degrees => degrees * Math.PI / 180;
  const lat1Radians = radians(lat1);
  const lat2Radians = radians(lat2);
  const deltaLat = lat2Radians - lat1Radians;
  const deltaLon = radians(lon2 - lon1);
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1Radians) * Math.cos(lat2Radians) * Math.sin(deltaLon / 2) ** 2;
  return EARTH_MEAN_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
