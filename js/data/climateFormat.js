function assertObject(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${label} must be a JSON object.`);
  }
}

/**
 * Validate a station climate file and expand compact seasonal arrays into dated daily rows.
 * Legacy files with `days` are validated and returned in the same expanded shape.
 * @param {object} climate Parsed station climate JSON
 * @param {{station?: string|number|null, season?: object|null}} options Expected station and configured season
 * @returns {object} Climate file with validated `days`
 * @see parameters.json#season
 */
export function expandClimate(climate, { station = null, season = null } = {}) {
  const stationId = station === null ? String(climate?.station ?? 'unknown') : String(station);
  const label = `data/climate/${stationId}.json`;
  assertObject(climate, label);
  if (station !== null && String(climate.station) !== stationId) {
    throw new TypeError(`Invalid climate file ${label}: station does not match the requested station.`);
  }
  const days = Array.isArray(climate.days)
    ? validateClimateDays(climate.days, label)
    : expandCompactClimate(climate, stationId, label, season);
  return { ...climate, days };
}

function validateClimateDays(days, label) {
  days.forEach((day, index) => {
    const dayLabel = `${label} days[${index}]`;
    assertObject(day, dayLabel);
    if (
      typeof day.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day.date) ||
      !Object.hasOwn(day, 'P_mm') ||
      !Object.hasOwn(day, 'ETref_mm') ||
      ![day.P_mm, day.ETref_mm].every(isClimateValue)
    ) {
      throw new TypeError(`${dayLabel} must include date, P_mm, and ETref_mm (numeric values or null).`);
    }
  });
  return days;
}

function expandCompactClimate(climate, station, label, season) {
  assertObject(climate.seasons, `${label} seasons`);
  if (typeof climate.start !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(climate.start)) {
    throw new TypeError(`Invalid climate file ${label}: compact format requires start.`);
  }
  const startMonthDay = climate.start.slice(5);
  if (season?.startDate && startMonthDay !== season.startDate) {
    throw new TypeError(`Climate start for station ${station} does not match the configured season.`);
  }
  const days = [];
  for (const [year, seasonData] of Object.entries(climate.seasons).sort(
    ([left], [right]) => Number(left) - Number(right)
  )) {
    assertObject(seasonData, `${label} seasons.${year}`);
    if (
      !/^\d{4}$/.test(year) ||
      !Array.isArray(seasonData.P_mm) ||
      !Array.isArray(seasonData.ETref_mm) ||
      seasonData.P_mm.length !== seasonData.ETref_mm.length
    ) {
      throw new TypeError(`Invalid climate season ${label} seasons.${year}.`);
    }
    if (season?.endDate) {
      const expectedDates = climateSeasonDates(year, climate.start, season.endDate);
      if (seasonData.P_mm.length !== expectedDates.length) {
        throw new TypeError(`Climate season ${year} at station ${station} does not match the configured season length.`);
      }
    }
    const start = new Date(`${year}-${startMonthDay}T00:00:00Z`);
    if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== `${year}-${startMonthDay}`) {
      throw new TypeError(`Invalid start date for climate season ${year} at station ${station}.`);
    }
    for (let index = 0; index < seasonData.P_mm.length; index += 1) {
      const P_mm = seasonData.P_mm[index];
      const ETref_mm = seasonData.ETref_mm[index];
      if (![P_mm, ETref_mm].every(isClimateValue)) {
        throw new TypeError(`Invalid climate values in ${label} seasons.${year} at index ${index}.`);
      }
      const date = new Date(start.getTime() + index * 86_400_000).toISOString().slice(0, 10);
      days.push({ date, P_mm, ETref_mm });
    }
  }
  if (days.length === 0) throw new TypeError(`Climate file ${label} has no seasons.`);
  return days;
}

function climateSeasonDates(year, start, endMonthDay) {
  const firstDay = new Date(`${year}-${start.slice(5)}T00:00:00Z`);
  const lastDay = new Date(`${year}-${endMonthDay}T00:00:00Z`);
  if (
    !Number.isFinite(firstDay.getTime()) ||
    !Number.isFinite(lastDay.getTime()) ||
    firstDay > lastDay
  ) {
    throw new TypeError(`Invalid configured climate season for ${year}.`);
  }
  const dates = [];
  for (let timestamp = firstDay.getTime(); timestamp <= lastDay.getTime(); timestamp += 86_400_000) {
    dates.push(new Date(timestamp).toISOString().slice(0, 10));
  }
  return dates;
}

function isClimateValue(value) {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}
