import { getSeason } from '../../data/live.js';
import { loadClimate } from '../../data/loadData.js';
import { LIVE_DATA_ENABLED } from '../../config.js';
import { t } from '../i18n.js';

/** Shorthand for document.getElementById, as used throughout the page modules. */
export const $ = id => document.getElementById(id);

export { formatArea, formatDepth, formatDistance, formatPercent, formatRate, formatRatio, formatValue, formatVolume } from '../format.js';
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
        throw new Error(t('the climate file could not be downloaded. Check your internet connection and reload this page'), { cause: error });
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
      text: t('Weather data: KNMI climate history is not available for this station.'),
      note: snapshot?.note ?? null
    };
  }
  const firstYear = years[0];
  const latestYear = years.at(-1);
  const seasonRange = firstYear === latestYear ? String(latestYear) : `${firstYear}–${latestYear}`;
  const date = snapshot?.asOf ?? data.stations._meta?.built ?? t('date not recorded');
  const detail = snapshot?.provenance === 'baked'
    ? t('baked into this version on {date}', { date })
    : t('{kind} copy as of {date}', { kind: snapshot?.provenance ?? 'baked', date });
  return {
    text: t('Weather data: KNMI, seasons {range}; newest season used: {latest}; {detail}.', { range: seasonRange, latest: latestYear, detail }),
    note: snapshot?.note ?? null
  };
}

return { loadWeatherSnapshot, weatherProvenance };
}
