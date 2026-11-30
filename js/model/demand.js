import { percentile } from './units.js';
import { runSurfaceYear } from './waterBalance.js';

const SURFACES = ['greens', 'tees', 'fairways', 'other'];
const UNCERTAIN_PARAMETERS = ['DU', 'Zr', 'p', 'MAD', 'Kc'];

/**
 * Run all configured surfaces for each calendar year in the daily climate series.
 * The annual output contains gross depth and volume; volume = gross depth × area / 1000.
 * @param {{date: string, P_mm: number, ETref_mm?: number, etRefMm?: number}[]} climate Daily climate rows
 * @param {{areasM2: Object<string, number>, soilUnit?: string, groundwaterClass?: string}} course Course areas and location
 * @param {object} params Parsed data/parameters.json
 * @param {object} soils Parsed data/soils.json
 * @returns {{years: object[]}} Per-year values for each surface and the course total
 * @see parameters.json#surfaces
 * @see parameters.json#season
 * @see soils.json#units
 */
export function runCourse(climate, course, params, soils) {
  if (!Array.isArray(climate) || climate.length === 0) throw new RangeError('climate must contain daily rows.');
  if (!course || typeof course !== 'object' || !course.areasM2) {
    throw new TypeError('course.areasM2 is required.');
  }
  const groupedDays = groupClimateByYear(climate);
  const years = [...groupedDays.keys()].sort((left, right) => left - right);
  return { years: years.map(year => runCourseYear(year, groupedDays.get(year), course, params, soils)) };
}

/**
 * Aggregate surface runs into an annual total with area-weighted gross depth.
 * @param {number} year Calendar year
 * @param {object[]} days Daily climate rows for this year
 * @param {object} course Course areas and soil assignment
 * @param {object} params Parsed model parameters
 * @param {object} soils Soil-unit data
 * @returns {object} Annual per-surface results and total demand
 * @see parameters.json#surfaces
 */
function runCourseYear(year, days, course, params, soils) {
  const surfaces = {};
  let totalAreaM2 = 0;
  let totalGrossVolumeM3 = 0;
  for (const surfaceName of SURFACES) {
    const record = runCourseSurface(days, surfaceName, course, params, soils);
    surfaces[surfaceName] = record;
    totalAreaM2 += record.areaM2;
    totalGrossVolumeM3 += record.grossVolumeM3;
  }
  return {
    year,
    surfaces,
    total: {
      areaM2: totalAreaM2,
      grossVolumeM3: totalGrossVolumeM3,
      grossMm: totalAreaM2 > 0 ? totalGrossVolumeM3 * 1000 / totalAreaM2 : null
    }
  };
}

/**
 * Simulate one course surface and convert gross irrigation depth to volume.
 * @param {object[]} days Daily climate rows for one year
 * @param {string} surfaceName Surface key
 * @param {object} course Course areas and soil assignment
 * @param {object} params Parsed model parameters
 * @param {object} soils Soil-unit data
 * @returns {object} Surface balance, area in m² and gross volume in m³
 * @see parameters.json#surfaces
 */
function runCourseSurface(days, surfaceName, course, params, soils) {
  const areaM2 = readArea(course.areasM2[surfaceName], surfaceName);
  const surfaceParams = params?.surfaces?.[surfaceName];
  const soil = resolveSoil(surfaceName, surfaceParams, course.soilUnit, params, soils);
  const soilPath = surfaceParams.soil === 'sandRootzone' ? 'sandRootzone' : `units.${course.soilUnit}`;
  const balance = runSurfaceYear(days, surfaceParams, soil, {
    seasonStart: params.season.startDate,
    seasonEnd: params.season.endDate,
    initialDepletionMm: params.season.initialDepletionMm,
    irrigationMonths: params.season.irrigationMonths,
    shallowGroundwaterClasses: params.shallowGroundwaterClasses,
    groundwaterClass: course.groundwaterClass ?? course.gt,
    capillaryRiseMmPerDay: params.capillaryRiseMmPerDay,
    surfaceName,
    soilPath
  });
  return { ...balance, areaM2, grossVolumeM3: balance.igrossMm * areaM2 / 1000 };
}

/**
 * Summarise annual gross demand at P50, P90 and 2018 using linear interpolation.
 * @param {{years: object[]}} results Output from runCourse
 * @returns {object} P50, P90 and 2018 depth and volume by surface and in total
 * @see parameters.json#season.percentileMethod
 */
export function summarise(results) {
  if (!results || !Array.isArray(results.years) || results.years.length === 0) {
    throw new RangeError('results.years must contain at least one year.');
  }
  const surfaces = Object.fromEntries(SURFACES.map(name => [
    name,
    summarizeSeries(
      results.years.map(year => ({ ...year.surfaces[name], year: year.year })),
      'grossVolumeM3',
      'igrossMm'
    )
  ]));
  surfaces.total = summarizeTotal(results.years);
  return { surfaces };
}

/**
 * Run one-at-a-time low/high parameter variations and return the demand envelope.
 * @param {object[]} climate Daily climate rows across years
 * @param {object} course Course areas and location
 * @param {object} params Parsed data/parameters.json with parameter bounds
 * @param {object} soils Parsed data/soils.json
 * @param {string} basis Summary basis: P50, P90 or y2018
 * @returns {object} Per-surface envelope and parameter with greatest absolute range
 * @see parameters.json#surfaces
 */
export function sensitivity(climate, course, params, soils, basis = 'P90') {
  if (!['P50', 'P90', 'y2018'].includes(basis)) {
    throw new RangeError('basis must be P50, P90 or y2018.');
  }
  const bySurface = {};
  for (const surfaceName of SURFACES) {
    const parameterRanges = {};
    const estimates = [];
    for (const parameterName of UNCERTAIN_PARAMETERS) {
      const entry = params.surfaces[surfaceName][parameterName];
      const low = boundedValue(entry, 'low', `${surfaceName}.${parameterName}`);
      const high = boundedValue(entry, 'high', `${surfaceName}.${parameterName}`);
      const lowMm = demandAtBasis(climate, course, withSurfaceParameter(params, surfaceName, parameterName, low), soils, surfaceName, basis);
      const highMm = demandAtBasis(climate, course, withSurfaceParameter(params, surfaceName, parameterName, high), soils, surfaceName, basis);
      parameterRanges[parameterName] = { lowMm, highMm, rangeMm: Math.abs(highMm - lowMm) };
      estimates.push({ parameter: parameterName, ...parameterRanges[parameterName] });
    }
    const baseMm = demandAtBasis(climate, course, params, soils, surfaceName, basis);
    const mostInfluential = estimates.reduce((best, item) => item.rangeMm > best.rangeMm ? item : best);
    bySurface[surfaceName] = {
      baseMm,
      rangeMm: {
        lowMm: Math.min(baseMm, ...estimates.flatMap(item => [item.lowMm, item.highMm])),
        highMm: Math.max(baseMm, ...estimates.flatMap(item => [item.lowMm, item.highMm]))
      },
      parameterRanges,
      mostInfluentialParameter: mostInfluential.parameter
    };
  }
  return { basis, surfaces: bySurface };
}

/**
 * Calculate annual April–September cumulative climate deficits and threshold counts.
 * Each day's cumulative ETref − precipitation is floored at zero before its seasonal maximum.
 * @param {object[]} climate Daily climate rows from one or more years
 * @param {number|object} thresholdMm Deficit threshold in mm, optionally a parameter object
 * @param {number} selectedYear Year whose percentile is requested
 * @param {{droughtStartDate: string, droughtEndDate: string}} season Deficit-season dates from parameters.json
 * @returns {object} Annual deficits, selected-year percentile, and threshold count
 * @see parameters.json#droughtThresholdMm
 * @see parameters.json#season
 */
export function droughtFrequency(climate, thresholdMm, selectedYear, season) {
  const threshold = readParameter(thresholdMm, 'thresholdMm');
  if (threshold < 0) throw new RangeError('thresholdMm must be non-negative.');
  if (!season || typeof season.droughtStartDate !== 'string' || typeof season.droughtEndDate !== 'string') {
    throw new TypeError('season.droughtStartDate and season.droughtEndDate are required.');
  }
  const start = monthDay(season.droughtStartDate);
  const end = monthDay(season.droughtEndDate);
  if (start > end) throw new RangeError('droughtStartDate must not follow droughtEndDate.');
  const groupedDays = groupClimateByYear(climate);
  const deficits = [...groupedDays.entries()].map(([year, days]) => ({
    year,
    deficitMm: seasonalDeficit(days, start, end)
  })).sort((left, right) => left.year - right.year);
  const selected = deficits.find(entry => entry.year === selectedYear);
  if (!selected) throw new RangeError(`No climate observations for selectedYear ${selectedYear}.`);
  const below = deficits.filter(entry => entry.deficitMm < selected.deficitMm).length;
  const tied = deficits.filter(entry => entry.deficitMm === selected.deficitMm).length;
  return {
    years: deficits,
    selectedYear,
    selectedDeficitMm: selected.deficitMm,
    selectedPercentile: ((below + tied / 2) / deficits.length) * 100,
    thresholdMm: threshold,
    yearsAtOrAboveThreshold: deficits.filter(entry => entry.deficitMm >= threshold).length,
    yearsAssessed: deficits.length
  };
}

/**
 * Reduce one surface's yearly depth and volume records to P50, P90 and 2018 values.
 * @param {object[]} records Annual surface outputs with year, depth and volume
 * @param {string} volumeKey Record key for gross volume in m³
 * @param {string} depthKey Record key for gross depth in mm
 * @returns {object} Percentile and 2018 summaries
 * @see parameters.json#season.percentileMethod
 */
function summarizeSeries(records, volumeKey, depthKey) {
  const values = records.map(record => ({
    volumeM3: record[volumeKey],
    depthMm: record[depthKey]
  }));
  return {
    P50: summarizeValues(values, 0.5),
    P90: summarizeValues(values, 0.9),
    y2018: summarizeValues(values.filter((_, index) => records[index].year === 2018), null)
  };
}

/**
 * Summarize total annual gross volume and its area-weighted depth.
 * @param {object[]} years Annual course results
 * @returns {object} P50, P90 and 2018 total demand
 * @see parameters.json#season.percentileMethod
 */
function summarizeTotal(years) {
  const annual = years.map(year => ({
    year: year.year,
    volumeM3: year.total.grossVolumeM3,
    depthMm: year.total.grossMm
  }));
  return {
    P50: summarizeValues(annual, 0.5),
    P90: summarizeValues(annual, 0.9),
    y2018: summarizeValues(annual.filter(record => record.year === 2018), null)
  };
}

/**
 * Interpolate volume and depth percentiles, or select the only 2018 record.
 * @param {object[]} values Records containing gross volume in m³ and depth in mm
 * @param {number|null} fraction Percentile fraction, or null to select the supplied year record
 * @returns {object|null} Summary in m³ and mm
 * @see parameters.json#season.percentileMethod
 */
function summarizeValues(values, fraction) {
  if (values.length === 0) return null;
  const volumeM3 = fraction === null
    ? values[0].volumeM3
    : percentile(values.map(value => value.volumeM3), fraction);
  const depthMm = fraction === null
    ? values[0].depthMm
    : percentile(values.map(value => value.depthMm), fraction);
  return { grossMm: depthMm, grossM3: volumeM3 };
}

/**
 * Validate and partition climate rows by year while rejecting duplicate or invalid dates.
 * @param {object[]} climate Daily climate rows
 * @returns {Map<number, object[]>} Calendar year to rows
 * @see parameters.json#season
 */
const groupedClimateCache = new WeakMap();

function groupClimateByYear(climate) {
  if (!Array.isArray(climate) || climate.length === 0) {
    throw new RangeError('climate must contain daily rows.');
  }
  // Climate arrays are loaded once and never mutated, so validation and grouping are reused
  // across the many sensitivity runs. A changed length invalidates the cached entry.
  const cached = groupedClimateCache.get(climate);
  if (cached && cached.length === climate.length) return cached.grouped;
  const grouped = new Map();
  const seenDates = new Set();
  for (const day of climate) {
    if (!day || typeof day.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) {
      throw new TypeError('Each climate observation must have a date in YYYY-MM-DD format.');
    }
    const parsedDate = new Date(`${day.date}T00:00:00Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== day.date) {
      throw new RangeError(`Invalid climate date: ${day.date}.`);
    }
    if (seenDates.has(day.date)) throw new RangeError(`Duplicate climate date: ${day.date}.`);
    seenDates.add(day.date);
    const year = Number(day.date.slice(0, 4));
    if (!grouped.has(year)) grouped.set(year, []);
    grouped.get(year).push(day);
  }
  groupedClimateCache.set(climate, { length: climate.length, grouped });
  return grouped;
}

/**
 * Select the configured sand root zone or site soil data for a surface.
 * @param {string} surfaceName Surface key
 * @param {object} surfaceParams Surface data containing its soil selector
 * @param {string} soilUnit BOFEK soil-unit key for the course
 * @param {object} params Parsed model parameters
 * @param {object} soils Parsed soil-unit data
 * @returns {object} Soil water contents in m³/m³
 * @see parameters.json#surfaces
 * @see soils.json#units
 */
function resolveSoil(surfaceName, surfaceParams, soilUnit, params, soils) {
  if (!surfaceParams || typeof surfaceParams.soil !== 'string') {
    throw new TypeError(`parameters.surfaces.${surfaceName}.soil is required.`);
  }
  if (surfaceParams.soil === 'sandRootzone') return params.sandRootzone;
  if (!soilUnit) throw new TypeError(`course.soilUnit is required for ${surfaceName}.`);
  const soil = soils?.units?.[soilUnit];
  if (!soil) throw new RangeError(`No soil unit "${soilUnit}" is available.`);
  return soil;
}

function readArea(value, surfaceName) {
  if (value === undefined || value === null) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`course.areasM2.${surfaceName} must be a non-negative number.`);
  }
  return value;
}

function readParameter(value, label) {
  const resolved = value && typeof value === 'object' ? value.value : value;
  if (typeof resolved !== 'number' || !Number.isFinite(resolved)) {
    throw new TypeError(`${label} must be a finite number or parameter object.`);
  }
  return resolved;
}

function boundedValue(entry, bound, label) {
  if (!entry || typeof entry !== 'object') throw new TypeError(`${label} must include ${bound}.`);
  const value = readParameter(entry[bound], `${label}.${bound}`);
  if (bound === 'low' && value > readParameter(entry.high, `${label}.high`)) {
    throw new RangeError(`${label}.low must not exceed its high bound.`);
  }
  return value;
}

function withSurfaceParameter(params, surfaceName, parameterName, value) {
  return {
    ...params,
    surfaces: {
      ...params.surfaces,
      [surfaceName]: {
        ...params.surfaces[surfaceName],
        [parameterName]: { ...params.surfaces[surfaceName][parameterName], value }
      }
    }
  };
}

function demandAtBasis(climate, course, params, soils, surfaceName, basis) {
  // A surface's P50/P90/2018 summary depends only on that surface's own annual series,
  // so only the varied surface is simulated (same result as summarise(runCourse(...)), ~4x faster).
  const groupedDays = groupClimateByYear(climate);
  const records = [...groupedDays.keys()].sort((left, right) => left - right).map(year => ({
    ...runCourseSurface(groupedDays.get(year), surfaceName, course, params, soils),
    year
  }));
  const value = summarizeSeries(records, 'grossVolumeM3', 'igrossMm')[basis];
  if (!value) throw new RangeError(`No demand result is available for ${basis}.`);
  return value.grossMm;
}

/**
 * Compute the peak running precipitation deficit for one year in mm.
 * @param {object[]} days Ordered daily climate observations
 * @param {number} seasonStart Inclusive season start in MMDD
 * @param {number} seasonEnd Inclusive season end in MMDD
 * @returns {number} Maximum floored cumulative ETref minus precipitation in mm
 * @see parameters.json#season.droughtStartDate
 */
function seasonalDeficit(days, seasonStart, seasonEnd) {
  let cumulativeMm = 0;
  let maximumMm = 0;
  for (const day of days) {
    const date = Number(day.date.slice(5, 10).replace('-', ''));
    if (date < seasonStart || date > seasonEnd) continue;
    const precipitationMm = readParameter(day.P_mm, 'P_mm');
    const etRefMm = readParameter(day.ETref_mm ?? day.etRefMm, 'ETref_mm');
    cumulativeMm = Math.max(0, cumulativeMm + etRefMm - precipitationMm);
    maximumMm = Math.max(maximumMm, cumulativeMm);
  }
  return maximumMm;
}

/**
 * Convert a validated MM-DD date into a comparable MMDD integer.
 * @param {string} value Calendar date in MM-DD format
 * @returns {number} Calendar date in MMDD form
 * @see parameters.json#season
 */
function monthDay(value) {
  if (!/^\d{2}-\d{2}$/.test(value)) throw new TypeError('Drought season dates must use MM-DD format.');
  const [month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(2000, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new RangeError(`Invalid drought season date: ${value}.`);
  }
  return month * 100 + day;
}