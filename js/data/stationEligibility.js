/**
 * Apply the station's 95% season, minimum-record, and recency rules.
 * @param {Record<string, {complete: boolean}>} seasons Season years and their 95% completeness result
 * @param {number|null} latestDataSeason Latest season year present in the selected dataset
 * @param {number} minimumSeasons Minimum count of complete seasons
 * @param {number} maximumGapSeasons Maximum allowed year gap from the latest dataset season
 * @returns {{eligible: boolean, reasons: string[], completeSeasons: number, latestCompleteSeason: number|null, gapSeasons: number|null}}
 * @see data/parameters.json#stationMinSeasons
 * @see data/parameters.json#stationMaxGapSeasons
 */
export function evaluateStationEligibility(
  seasons,
  latestDataSeason,
  minimumSeasons,
  maximumGapSeasons
) {
  if (!seasons || typeof seasons !== 'object' || Array.isArray(seasons)) {
    throw new TypeError('Station seasons must be an object keyed by year.');
  }
  if (!Number.isInteger(minimumSeasons) || minimumSeasons < 1) {
    throw new RangeError('Minimum complete seasons must be a positive integer.');
  }
  if (!Number.isInteger(maximumGapSeasons) || maximumGapSeasons < 0) {
    throw new RangeError('Maximum season gap must be a non-negative integer.');
  }

  const completeYears = Object.entries(seasons)
    .filter(([year, season]) => /^\d{4}$/.test(year) && season?.complete === true)
    .map(([year]) => Number(year));
  const latestCompleteSeason = completeYears.length ? Math.max(...completeYears) : null;
  const gapSeasons = latestCompleteSeason === null || !Number.isInteger(latestDataSeason)
    ? null
    : latestDataSeason - latestCompleteSeason;
  const reasons = [];

  if (completeYears.length === 0) reasons.push('incomplete');
  if (completeYears.length < minimumSeasons) reasons.push('too few seasons');
  if (gapSeasons === null || gapSeasons > maximumGapSeasons) reasons.push('closed');

  return {
    eligible: reasons.length === 0,
    reasons,
    completeSeasons: completeYears.length,
    latestCompleteSeason,
    gapSeasons
  };
}

/**
 * First and last climate season available for a station, used to bound the consumption-year question.
 * Falls back to the range over all stations when the station is unknown, and never runs past the current year.
 * @param {{stations: Record<string, {years: number[]}>}} stationData Parsed data/stations.json
 * @param {number|string|null} stationId KNMI station number of the course
 * @param {number} currentYear Calendar year of today
 * @returns {{firstYear: number, lastYear: number, stationSpecific: boolean}|null}
 * @see data/stations.json
 */
export function stationYearRange(stationData, stationId, currentYear) {
  const stations = stationData?.stations || {};
  const own = stations[String(stationId)]?.years;
  const years = Array.isArray(own) && own.length
    ? own
    : Object.values(stations).flatMap(station => station.years || []);
  const valid = years.filter(Number.isInteger);
  if (!valid.length) return null;
  return {
    firstYear: Math.min(...valid),
    lastYear: Math.min(Math.max(...valid), currentYear),
    stationSpecific: Array.isArray(own) && own.length > 0
  };
}
