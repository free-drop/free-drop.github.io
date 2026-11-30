import { getSeason } from '../../data/live.js';
import { loadClimate } from '../../data/loadData.js';
import { LIVE_DATA_ENABLED } from '../../config.js';

/** Shorthand for document.getElementById, as used throughout the page modules. */
export const $ = id => document.getElementById(id);

const numberFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
/** Format a number for display (en-GB, at most one decimal), or 'not available'. */
export const formatNumber = value => Number.isFinite(value) ? numberFormat.format(value) : 'not available';

const volumeFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
/** Format a volume in m³ (whole cubic metres), or 'not available'. */
export const formatVolume = value => Number.isFinite(value) ? volumeFormat.format(value) : 'not available';

/** Escape text for safe interpolation into HTML strings. */
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]);

/** True when a check result is above or well above its selected-need band. */
export const flagged = item => item.status === 'above' || item.status === 'wellAbove';

/**
 * Create the shared climate loader used by the report and suggestions pages.
 * Requests are cached per station so both pages reuse one download.
 * @param {object} data Validated datasets from loadData()
 * @returns {{loadWeatherSnapshot: Function, weatherProvenance: Function}}
 */
export function createWeather(data) {
const { parameters } = data;
const weatherRequests = new Map();

function loadWeatherSnapshot(station) {
  const stationId = String(station);
  if (!weatherRequests.has(stationId)) {
    const request = LIVE_DATA_ENABLED
      ? getSeason(stationId, { season: parameters.season })
      : loadClimate(stationId, parameters.season).then(data => ({
        data,
        provenance: 'baked',
        asOf: data._meta?.built ?? data.stations?._meta?.built ?? null,
        note: null
      }));
    weatherRequests.set(stationId, request.catch(error => {
      weatherRequests.delete(stationId);
      // fetch() rejects with a TypeError when the network is unavailable; say so in plain words.
      if (error instanceof TypeError && /fetch|network/i.test(error.message)) {
        throw new Error('the climate file could not be downloaded. Check your internet connection and reload this page', { cause: error });
      }
      throw error;
    }));
  }
  return weatherRequests.get(stationId);
}

function weatherProvenance(stationId, snapshot) {
  const station = data.stations.stations[String(stationId)];
  const years = [...new Set([
    ...(station?.years ?? []),
    ...(snapshot?.data?.days ?? []).map(day => Number(day.date.slice(0, 4)))
  ])].filter(Number.isInteger).sort((left, right) => left - right);
  if (!years.length) {
    return {
      text: 'Weather data: KNMI climate history is not available for this station.',
      note: snapshot?.note ?? null
    };
  }
  const firstYear = years[0];
  const latestYear = years.at(-1);
  const seasonRange = firstYear === latestYear ? String(latestYear) : `${firstYear}–${latestYear}`;
  const date = snapshot?.asOf ?? data.stations._meta?.built ?? 'date not recorded';
  const detail = snapshot?.provenance === 'baked'
    ? `baked into this version on ${date}`
    : `${snapshot?.provenance ?? 'baked'} copy as of ${date}`;
  return {
    text: `Weather data: KNMI, seasons ${seasonRange}; newest season used: ${latestYear}; ${detail}.`,
    note: snapshot?.note ?? null
  };
}

return { loadWeatherSnapshot, weatherProvenance };
}
