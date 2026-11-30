/**
 * Simulate one surface for the supplied season using the FAO-56 root-zone balance.
 * ETc = Ks × Kc × ETref; TAW = 1000 × (thetaFC − thetaWP) × Zr;
 * irrigation refills to refillTarget × TAW after depletion exceeds MAD × TAW.
 * @param {{date: string, P_mm: number, ETref_mm?: number, etRefMm?: number}[]} days Daily climate observations
 * @param {object} surfaceParams Surface values or parameter objects (Kc, Zr, p, MAD, refillTarget, DU)
 * @param {object} soil Soil water contents thetaFC and thetaWP
 * @param {object} options Season dates, allowed irrigation months and optional groundwater class
 * @returns {object} Seasonal sums and the daily balance in mm
 * @see parameters.json#surfaces
 * @see parameters.json#season
 * @see parameters.json#soilWaterReference
 */
export function runSurfaceYear(days, surfaceParams, soil, options) {
  if (!Array.isArray(days) || days.length === 0) throw new RangeError('days must contain climate observations.');
  const config = readOptions(options);
  const parameters = readSurfaceParameters(surfaceParams);
  const thetaFC = parameterValue(soil?.thetaFC, 'soil.thetaFC');
  const thetaWP = parameterValue(soil?.thetaWP, 'soil.thetaWP');
  if (!soil || typeof soil !== 'object') throw new TypeError('soil is required.');
  if (thetaFC <= thetaWP) throw new RangeError('soil.thetaFC must be greater than soil.thetaWP.');

  const tawMm = 1000 * (thetaFC - thetaWP) * parameters.Zr;
  validateModelParameters(parameters, tawMm, config.initialDepletionMm);
  const parameterUsage = collectParameterPaths(surfaceParams, soil, config);
  const state = {
    depletionMm: config.initialDepletionMm,
    inetMm: 0,
    igrossMm: 0,
    dpMm: 0,
    etcMm: 0,
    events: 0
  };
  const daily = selectSeason(days, config)
    .map(day => simulateDay(day, parameters, tawMm, config, state));
  return createSurfaceResult(state, parameterUsage, tawMm, config, daily);
}

/**
 * Assemble seasonal totals and location/parameter flags from daily outputs.
 * @param {object} state Seasonal sums and final depletion in mm
 * @param {object} parameterUsage Parameter paths used in the run
 * @param {number} tawMm Total available water in mm
 * @param {object} config Season configuration
 * @param {object[]} daily Daily balance records
 * @returns {object} Complete surface-year result in mm
 * @see parameters.json#surfaces
 * @see parameters.json#season
 */
function createSurfaceResult(state, parameterUsage, tawMm, config, daily) {
  return {
    inetMm: state.inetMm,
    igrossMm: state.igrossMm,
    dpMm: state.dpMm,
    etcMm: state.etcMm,
    events: state.events,
    ...parameterUsage,
    tawMm,
    startDrMm: config.initialDepletionMm,
    endDrMm: state.depletionMm,
    capillaryRiseIgnored: Boolean(
      config.groundwaterClass &&
      config.shallowGroundwaterClasses.includes(config.groundwaterClass)
    ),
    daily
  };
}

function validateModelParameters(parameters, tawMm, initialDepletionMm) {
  if (!Number.isFinite(tawMm) || tawMm <= 0) throw new RangeError('Total available water must be greater than zero.');
  if (initialDepletionMm < 0 || initialDepletionMm > tawMm) {
    throw new RangeError('initialDepletionMm must be within [0, TAW].');
  }
  if (parameters.p >= 1) throw new RangeError('p must be less than one.');
  if (parameters.DU <= 0 || parameters.DU > 1) throw new RangeError('DU must be in (0, 1].');
  if (parameters.MAD < 1 - parameters.refillTarget) {
    throw new RangeError('MAD must be at least the depletion fraction implied by refillTarget.');
  }
}

function collectParameterPaths(surfaceParams, soil, config) {
  const entries = [
    ...Object.entries(surfaceParams).map(([name, value]) => [`surfaces.${config.surfaceName ?? 'surface'}.${name}`, value]),
    ...Object.entries(soil).map(([name, value]) => [`${config.soilPath ?? 'soil'}.${name}`, value]),
    ['capillaryRiseMmPerDay', config.capillaryRiseParameter]
  ];
  return {
    placeholdersUsed: entries.filter(([, value]) => value?.status === 'placeholder').map(([path]) => path),
    assumptionsUsed: entries.filter(([, value]) => value?.status === 'assumption').map(([path]) => path)
  };
}

function simulateDay(day, parameters, tawMm, config, state) {
  const P_mm = readClimateValue(day.P_mm, 'P_mm');
  const ETref_mm = readClimateValue(day.ETref_mm ?? day.etRefMm, 'ETref_mm');
  if (P_mm < 0 || ETref_mm < 0) throw new RangeError('P_mm and ETref_mm must be non-negative.');
  const drStartMm = state.depletionMm;
  const fluxes = calculateDailyFluxes(P_mm, ETref_mm, state.depletionMm, parameters, tawMm, config);
  const irrigation = applyIrrigation(fluxes.depletionMm, day.month, parameters, tawMm, config);
  state.depletionMm = irrigation.depletionMm;
  state.inetMm += irrigation.netIrrigationMm;
  state.igrossMm += irrigation.netIrrigationMm / parameters.DU;
  state.dpMm += fluxes.deepPercolationMm;
  state.etcMm += fluxes.ETc_mm;
  state.events += irrigation.event;
  return {
    date: day.date,
    month: day.month,
    P_mm,
    ETref_mm,
    Ks: fluxes.Ks,
    ETc_mm: fluxes.ETc_mm,
    DP_mm: fluxes.deepPercolationMm,
    Inet_mm: irrigation.netIrrigationMm,
    Igross_mm: irrigation.netIrrigationMm / parameters.DU,
    Dr_start_mm: drStartMm,
    Dr_mm: state.depletionMm
  };
}

/**
 * Apply the stress equation and root-zone water limit to a single day's fluxes in mm.
 * @param {number} P_mm Daily precipitation in mm
 * @param {number} ETref_mm Reference ET in mm/day
 * @param {number} depletionMm Previous depletion in mm
 * @param {object} parameters Resolved surface parameters
 * @param {number} tawMm Total available water in mm
 * @param {object} config Season configuration including capillary rise in mm/day
 * @returns {object} Actual ETc, deep percolation and updated depletion in mm
 * @see parameters.json#surfaces
 */
function calculateDailyFluxes(P_mm, ETref_mm, depletionMm, parameters, tawMm, config) {
  const rawDepletionMm = depletionMm - P_mm - config.capillaryRiseMmPerDay;
  const depletionAfterRainMm = Math.max(0, rawDepletionMm);
  const availableWaterMm = tawMm - depletionAfterRainMm;
  const rawFraction = parameters.p * tawMm;
  const stressFraction = depletionMm <= rawFraction
    ? 1
    : (tawMm - depletionMm) / ((1 - parameters.p) * tawMm);
  const Ks = Math.max(0, Math.min(1, stressFraction));
  const ETc_mm = Math.min(Ks * parameters.Kc * ETref_mm, availableWaterMm);
  const balanceDepletionMm = rawDepletionMm + ETc_mm;
  return {
    Ks,
    ETc_mm,
    deepPercolationMm: Math.max(0, -balanceDepletionMm),
    depletionMm: Math.min(tawMm, Math.max(0, balanceDepletionMm))
  };
}

/**
 * Apply a monthly irrigation trigger and refill rule to depletion in mm.
 * @param {number} depletionMm Depletion before irrigation in mm
 * @param {number} month Calendar month
 * @param {object} parameters Resolved surface parameters
 * @param {number} tawMm Total available water in mm
 * @param {object} config Season configuration with permitted irrigation months
 * @returns {object} Net irrigation in mm, end depletion in mm and event count
 * @see parameters.json#surfaces
 * @see parameters.json#season.irrigationMonths
 */
function applyIrrigation(depletionMm, month, parameters, tawMm, config) {
  const irrigationTriggerMm = parameters.MAD * tawMm;
  const triggered = config.irrigationMonths.includes(month) &&
    depletionMm - irrigationTriggerMm > Number.EPSILON * tawMm;
  if (!triggered) return { depletionMm, netIrrigationMm: 0, event: 0 };
  const netIrrigationMm = depletionMm - (1 - parameters.refillTarget) * tawMm;
  return { depletionMm: depletionMm - netIrrigationMm, netIrrigationMm, event: 1 };
}

function readOptions(options) {
  if (!options || typeof options !== 'object') throw new TypeError('options are required.');
  const seasonStart = readMonthDay(options.seasonStart, 'seasonStart');
  const seasonEnd = readMonthDay(options.seasonEnd, 'seasonEnd');
  if (seasonStart > seasonEnd) throw new RangeError('seasonStart must not follow seasonEnd.');
  if (!Array.isArray(options.irrigationMonths)) throw new TypeError('irrigationMonths must be an array.');
  const irrigationMonths = options.irrigationMonths.map(month => {
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new RangeError('irrigationMonths must contain calendar months from 1 to 12.');
    }
    return month;
  });
  if (new Set(irrigationMonths).size !== irrigationMonths.length) {
    throw new RangeError('irrigationMonths must not contain duplicates.');
  }
  if (!Array.isArray(options.shallowGroundwaterClasses)) {
    throw new TypeError('shallowGroundwaterClasses must be an array.');
  }
  return {
    seasonStart,
    seasonEnd,
    initialDepletionMm: parameterValue(options.initialDepletionMm, 'initialDepletionMm'),
    irrigationMonths,
    groundwaterClass: options.groundwaterClass,
    shallowGroundwaterClasses: options.shallowGroundwaterClasses,
    capillaryRiseMmPerDay: parameterValue(options.capillaryRiseMmPerDay, 'capillaryRiseMmPerDay'),
    capillaryRiseParameter: options.capillaryRiseMmPerDay,
    surfaceName: options.surfaceName,
    soilPath: options.soilPath
  };
}

function readSurfaceParameters(surfaceParams) {
  if (!surfaceParams || typeof surfaceParams !== 'object') {
    throw new TypeError('surfaceParams are required.');
  }
  const values = {};
  for (const key of ['Kc', 'Zr', 'p', 'MAD', 'refillTarget', 'DU']) {
    values[key] = parameterValue(surfaceParams[key], `surfaceParams.${key}`);
    if (values[key] < 0) throw new RangeError(`surfaceParams.${key} must be non-negative.`);
  }
  if (values.refillTarget > 1 || values.MAD > 1 || values.p > 1) {
    throw new RangeError('refillTarget, MAD and p must not exceed one.');
  }
  return values;
}

function parameterValue(value, label) {
  const resolved = value && typeof value === 'object' ? value.value : value;
  if (typeof resolved !== 'number' || !Number.isFinite(resolved)) {
    throw new TypeError(`${label} must be a finite number or parameter object.`);
  }
  return resolved;
}

function readClimateValue(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number.`);
  }
  return value;
}

function readMonthDay(value, name) {
  if (typeof value !== 'string' || !/^\d{2}-\d{2}$/.test(value)) {
    throw new TypeError(`${name} must use MM-DD format.`);
  }
  const [month, day] = value.split('-').map(Number);
  const check = new Date(Date.UTC(2000, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new RangeError(`${name} is not a valid calendar date.`);
  }
  return month * 100 + day;
}

/**
 * Validate, order and select daily climate observations inside the configured season.
 * @param {object[]} days Daily climate observations for one calendar year
 * @param {object} config Parsed season start and end as MMDD numbers
 * @returns {object[]} Ordered observations with parsed month and year
 * @see parameters.json#season
 */
const seasonCache = new WeakMap();

function selectSeason(days, config) {
  // Same days array and season window always give the same validated selection; reuse it
  // across sensitivity runs. simulateDay only reads the returned rows.
  const key = `${config.seasonStart}-${config.seasonEnd}-${days.length}`;
  const cachedByWindow = seasonCache.get(days);
  if (cachedByWindow?.has(key)) return cachedByWindow.get(key);
  const selected = selectSeasonUncached(days, config);
  if (!cachedByWindow) seasonCache.set(days, new Map([[key, selected]]));
  else cachedByWindow.set(key, selected);
  return selected;
}

function selectSeasonUncached(days, config) {
  const dates = new Set();
  const parsed = days.map(day => {
    if (!day || typeof day.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) {
      throw new TypeError('Each climate observation must have a date in YYYY-MM-DD format.');
    }
    const date = new Date(`${day.date}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day.date) {
      throw new RangeError(`Invalid climate date: ${day.date}.`);
    }
    if (dates.has(day.date)) throw new RangeError(`Duplicate climate date: ${day.date}.`);
    dates.add(day.date);
    const month = date.getUTCMonth() + 1;
    const monthDay = month * 100 + date.getUTCDate();
    return { ...day, month, year: date.getUTCFullYear(), monthDay };
  }).sort((left, right) => left.date.localeCompare(right.date));
  const years = new Set(parsed.map(day => day.year));
  if (years.size !== 1) throw new RangeError('runSurfaceYear accepts observations for one calendar year.');
  const selected = parsed.filter(day => day.monthDay >= config.seasonStart && day.monthDay <= config.seasonEnd);
  if (selected.length === 0) throw new RangeError('No climate observations fall within the configured season.');
  return selected;
}