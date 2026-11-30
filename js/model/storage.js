import { mmToM3 } from './units.js';

/**
 * Simulate daily storage using rain, catchment runoff, drainage, evaporation, seepage and demand.
 * Storage is clamped between zero and capacity; outflow exceeding stored volume becomes shortfall.
 * @param {object[]} days Daily climate rows with demandGrossM3 and drainageM3
 * @param {object} options Pond and catchment areas, capacity, runoff, evaporation and seepage parameters
 * @returns {object} Seasonal supply, shortfall, overflow, and daily storage states
 * @see parameters.json#openWaterFactor
 * @see parameters.json#runoffCoefficientDefault
 * @see parameters.json#seepageMmPerDay
 */
export function runStorageYear(days, options) {
  if (!Array.isArray(days) || days.length === 0) throw new RangeError('days must contain daily inputs.');
  const config = readStorageOptions(options);
  let storageM3 = config.initialStorageM3;
  const totals = { demandM3: 0, suppliedM3: 0, shortfallM3: 0, overflowM3: 0, evaporationM3: 0, seepageM3: 0 };
  const state = { storageM3 };
  const daily = days.map(day => simulateStorageDay(day, config, state, totals));
  storageM3 = state.storageM3;
  return {
    ...totals,
    selfSufficiencyFraction: totals.demandM3 > 0 ? totals.suppliedM3 / totals.demandM3 : null,
    startStorageM3: config.initialStorageM3,
    endStorageM3: storageM3,
    daily
  };
}

/**
 * Apply the daily storage balance and accumulate supply and loss totals in m³.
 * @param {object} day Daily precipitation, ET, irrigation demand and drainage
 * @param {object} config Resolved pond options and parameters
 * @param {{storageM3: number}} state Mutable storage volume in m³
 * @param {object} totals Seasonal output accumulators in m³
 * @returns {object} Daily inflow, supply, losses, overflow and end storage in m³
 * @see parameters.json#openWaterFactor
 * @see parameters.json#runoffCoefficientDefault
 * @see parameters.json#seepageMmPerDay
 */
function simulateStorageDay(day, config, state, totals) {
  const precipitationMm = readNonNegative(day.P_mm, 'P_mm');
  const etRefMm = readNonNegative(day.ETref_mm ?? day.etRefMm, 'ETref_mm');
  const demandGrossM3 = readNonNegative(day.demandGrossM3, 'demandGrossM3');
  const drainageM3 = readNonNegative(day.drainageM3, 'drainageM3');
  const inflowM3 = mmToM3(precipitationMm, config.pondAreaM2)
    + mmToM3(precipitationMm * config.runoffCoefficient, config.catchmentAreaM2)
    + drainageM3;
  const excessM3 = Math.max(0, state.storageM3 + inflowM3 - config.capacityM3);
  state.storageM3 = Math.min(config.capacityM3, state.storageM3 + inflowM3);
  const evaporationLossM3 = Math.min(state.storageM3, mmToM3(etRefMm * config.openWaterFactor, config.pondAreaM2));
  state.storageM3 -= evaporationLossM3;
  const seepageLossM3 = Math.min(state.storageM3, mmToM3(config.seepageMmPerDay, config.pondAreaM2));
  state.storageM3 -= seepageLossM3;
  const suppliedM3 = Math.min(state.storageM3, demandGrossM3);
  state.storageM3 -= suppliedM3;
  const shortfallM3 = demandGrossM3 - suppliedM3;
  addTotals(totals, { demandGrossM3, suppliedM3, shortfallM3, excessM3, evaporationLossM3, seepageLossM3 });
  return {
    date: day.date,
    inflowM3,
    demandGrossM3,
    suppliedM3,
    shortfallM3,
    evaporationM3: evaporationLossM3,
    seepageM3: seepageLossM3,
    overflowM3: excessM3,
    storageM3: state.storageM3
  };
}

function addTotals(totals, day) {
  totals.demandM3 += day.demandGrossM3;
  totals.suppliedM3 += day.suppliedM3;
  totals.shortfallM3 += day.shortfallM3;
  totals.overflowM3 += day.excessM3;
  totals.evaporationM3 += day.evaporationLossM3;
  totals.seepageM3 += day.seepageLossM3;
}

/**
 * Find the smallest pond capacity that meets a requested seasonal self-sufficiency fraction.
 * Bisection searches from zero to the total available initial storage and seasonal inflow.
 * @param {object[]} days Daily climate rows with demandGrossM3 and drainageM3
 * @param {object} options Storage options accepted by runStorageYear, except capacityM3
 * @param {number} targetFraction Required fraction of demand supplied from storage, in [0, 1]
 * @returns {{capacityM3: number|null, achievable: boolean, selfSufficiencyFraction: number|null}}
 * @see parameters.json#openWaterFactor
 * @see parameters.json#runoffCoefficientDefault
 * @see parameters.json#seepageMmPerDay
 */
export function storageNeededForSelfSufficiency(days, options, targetFraction) {
  if (!Array.isArray(days) || days.length === 0) throw new RangeError('days must contain daily inputs.');
  if (!options || typeof options !== 'object') throw new TypeError('Storage options are required.');
  if (typeof targetFraction !== 'number' || !Number.isFinite(targetFraction) || targetFraction < 0 || targetFraction > 1) {
    throw new RangeError('targetFraction must be in [0, 1].');
  }
  const config = readStorageOptions({ ...options, capacityM3: options.initialStorageM3 });
  const maximumInflowM3 = days.reduce((total, day) => {
    const precipitationMm = readNonNegative(day.P_mm, 'P_mm');
    return total + mmToM3(precipitationMm, config.pondAreaM2)
      + mmToM3(precipitationMm * config.runoffCoefficient, config.catchmentAreaM2)
      + readNonNegative(day.drainageM3, 'drainageM3');
  }, config.initialStorageM3);
  let lowM3 = config.initialStorageM3;
  let highM3 = maximumInflowM3;
  let result = runStorageYear(days, { ...options, capacityM3: highM3 });
  if ((result.selfSufficiencyFraction ?? 1) < targetFraction) {
    return { capacityM3: null, achievable: false, selfSufficiencyFraction: result.selfSufficiencyFraction };
  }
  for (let iteration = 0; iteration < 60; iteration += 1) {
    const middleM3 = (lowM3 + highM3) / 2;
    result = runStorageYear(days, { ...options, capacityM3: middleM3 });
    if ((result.selfSufficiencyFraction ?? 1) >= targetFraction) highM3 = middleM3;
    else lowM3 = middleM3;
  }
  result = runStorageYear(days, { ...options, capacityM3: highM3 });
  return {
    capacityM3: highM3,
    achievable: true,
    selfSufficiencyFraction: result.selfSufficiencyFraction
  };
}

function readStorageOptions(options) {
  if (!options || typeof options !== 'object') throw new TypeError('Storage options are required.');
  const parameters = options.parameters;
  const config = {
    pondAreaM2: readNonNegative(options.pondAreaM2, 'pondAreaM2'),
    catchmentAreaM2: readNonNegative(options.catchmentAreaM2, 'catchmentAreaM2'),
    capacityM3: readNonNegative(options.capacityM3, 'capacityM3'),
    initialStorageM3: readNonNegative(options.initialStorageM3, 'initialStorageM3'),
    runoffCoefficient: readNonNegative(readValue(
      options.runoffCoefficient
        ?? options.runoffCoefficientDefault
        ?? parameters?.runoffCoefficientDefault,
      'runoffCoefficient'
    ), 'runoffCoefficient'),
    openWaterFactor: readNonNegative(readValue(
      options.openWaterFactor ?? parameters?.openWaterFactor,
      'openWaterFactor'
    ), 'openWaterFactor'),
    seepageMmPerDay: readNonNegative(readValue(
      options.seepageMmPerDay ?? parameters?.seepageMmPerDay,
      'seepageMmPerDay'
    ), 'seepageMmPerDay')
  };
  if (config.initialStorageM3 > config.capacityM3) {
    throw new RangeError('initialStorageM3 must not exceed capacityM3.');
  }
  if (config.runoffCoefficient > 1) throw new RangeError('runoffCoefficient must not exceed one.');
  return config;
}

function readValue(value, label) {
  const result = value && typeof value === 'object' ? value.value : value;
  if (typeof result !== 'number' || !Number.isFinite(result)) {
    throw new TypeError(`${label} must be a finite number or parameter object.`);
  }
  return result;
}

function readNonNegative(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite non-negative number.`);
  }
  return value;
}

const DAYS_PER_WEEK = 7;

/**
 * Pond seepage from a greenkeeper's level-drop reading.
 * seepage (mm/day) = max(0, levelDrop (mm/week) / 7 − openWaterFactor × mean season ETref (mm/day)).
 * The reading is taken in a dry, calm week without pumping, so the level falls by evaporation plus seepage;
 * the date of the reading is not asked, so the season-mean open-water evaporation at the station is subtracted.
 * @param {number} levelDropMmPerWeek Measured level drop over one week, in mm
 * @param {object[]} seasonDays Station climate days inside the irrigation season, with ETref_mm
 * @param {number|{value: number}} openWaterFactor Open-water evaporation factor on Makkink ETref
 * @returns {{seepageMmPerDay: number, evaporationMmPerDay: number, levelDropMmPerDay: number}}
 * @see parameters.json#openWaterFactor
 * @see parameters.json#seepageMmPerDay
 */
export function seepageFromLevelDrop(levelDropMmPerWeek, seasonDays, openWaterFactor) {
  const dropMmPerWeek = readNonNegative(levelDropMmPerWeek, 'levelDropMmPerWeek');
  const etValues = (seasonDays || []).map(day => day.ETref_mm ?? day.etRefMm).filter(Number.isFinite);
  if (!etValues.length) throw new RangeError('seasonDays must contain ETref values.');
  const meanEtRefMm = etValues.reduce((sum, value) => sum + value, 0) / etValues.length;
  const evaporationMmPerDay = meanEtRefMm * readValue(openWaterFactor, 'openWaterFactor');
  const levelDropMmPerDay = dropMmPerWeek / DAYS_PER_WEEK;
  return {
    seepageMmPerDay: Math.max(0, levelDropMmPerDay - evaporationMmPerDay),
    evaporationMmPerDay,
    levelDropMmPerDay
  };
}
