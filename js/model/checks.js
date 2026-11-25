import { runCourse, sensitivity, summarise } from './demand.js';
import { percentile } from './units.js';

const SURFACES = [
  { id: 'greens', label: 'Greens', flag: 'distG' },
  { id: 'tees', label: 'Tees', flag: 'distT' },
  { id: 'fairways', label: 'Fairways', flag: 'distF' },
  { id: 'other', label: 'Other', flag: 'distO' }
];
const SOURCE_KEYS = ['Drinking water', 'Surface water', 'Groundwater', 'Treated effluent'];

function check(id, title, status, extra = {}) {
  return {
    id, title, status, value: null, unit: '', reference: null, range: null,
    basis: null, estimated: false, flags: [], placeholdersUsed: [], reason: null,
    explanation: '', ...extra
  };
}

function numeric(value) {
  if (value === '' || value === null || value === undefined || value === 'unlimited') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function readAreas(answers, parameters) {
  const supplied = answers.areas && typeof answers.areas === 'object' ? answers.areas : {};
  const areas = Object.fromEntries(SURFACES.map(({ id, label }) => {
    const area = numeric(supplied[id] ?? supplied[label]);
    return [id, area !== null && area > 0 ? area : null];
  }));
  const estimated = ['greens', 'tees', 'fairways'].some(surface => areas[surface] === null);
  const holes = numeric(answers.holes);
  if (estimated && holes !== null && holes > 0) {
    for (const surface of ['greens', 'tees', 'fairways']) {
      if (areas[surface] === null) areas[surface] = parameters.typicalAreasPerHoleM2[surface].value * holes;
    }
    if (areas.other === null) areas.other = 0;
    return { areas, estimated: true };
  }
  return { areas, estimated: false };
}

function usedPlaceholders(run) {
  const paths = new Set();
  for (const year of run.years) {
    for (const surface of Object.values(year.surfaces)) {
      for (const path of surface.placeholdersUsed ?? []) paths.add(`parameters.${path}`);
    }
  }
  return [...paths].sort();
}

function runAtSoil(climate, areasM2, soilUnit, data, location) {
  const course = { areasM2, soilUnit, groundwaterClass: location.gt };
  const run = runCourse(climate, course, data.parameters, data.soils);
  const summary = summarise(run);
  const range = sensitivity(climate, course, data.parameters, data.soils, 'P90');
  const totalRange = SURFACES.reduce((result, { id }) => ({
    low: result.low + range.surfaces[id].rangeMm.lowMm * areasM2[id] / 1000,
    high: result.high + range.surfaces[id].rangeMm.highMm * areasM2[id] / 1000
  }), { low: 0, high: 0 });
  return { summary, range, totalRange, placeholdersUsed: usedPlaceholders(run) };
}

function calculateModel(climate, areasM2, location, data) {
  const siteSoils = Object.keys(data.soils.units);
  const soilUnits = location.soilUnit && data.soils.units[location.soilUnit]
    ? [location.soilUnit]
    : siteSoils;
  const runs = soilUnits.map(soil => runAtSoil(climate, areasM2, soil, data, location));
  const surfaces = Object.fromEntries(SURFACES.map(({ id }) => {
    const p50 = runs.map(run => run.summary.surfaces[id].P50?.grossMm).filter(Number.isFinite);
    const p90 = runs.map(run => run.summary.surfaces[id].P90?.grossMm).filter(Number.isFinite);
    return [id, {
      P50Mm: percentile(p50, 0.5),
      P90Mm: percentile(p90, 0.5),
      rangeMm: {
        low: Math.min(...runs.map(run => run.range.surfaces[id].rangeMm.lowMm)),
        high: Math.max(...runs.map(run => run.range.surfaces[id].rangeMm.highMm))
      }
    }];
  }));
  const p50M3 = runs.map(run => run.summary.surfaces.total.P50.grossM3);
  const p90M3 = runs.map(run => run.summary.surfaces.total.P90.grossM3);
  return {
    surfaces,
    totalP50M3: percentile(p50M3, 0.5),
    totalP90M3: percentile(p90M3, 0.5),
    totalRange: {
      low: Math.min(...runs.map(run => run.totalRange.low)),
      high: Math.max(...runs.map(run => run.totalRange.high))
    },
    estimatedSoil: !location.soilUnit,
    placeholdersUsed: [...new Set(runs.flatMap(run => run.placeholdersUsed))].sort()
  };
}

function modelFailure(location, climateDays, areas, data) {
  if (!location?.station) return 'No KNMI station is assigned to this location.';
  if (!Array.isArray(climateDays)) return `Climate data for assigned station ${location.station} is unavailable.`;
  if (location.soilUnit && !data.soils.units[location.soilUnit]) {
    return `Assigned site soil unit ${location.soilUnit} is not available in the soil dataset.`;
  }
  if (['greens', 'tees', 'fairways'].some(surface => !areas[surface] || areas[surface] <= 0)) {
    return 'Surface areas are missing; enter areas or the number of holes to estimate greens, tees, and fairways.';
  }
  return null;
}

function totalUseCheck(answers, areaInfo, model, parameters, failure) {
  const consumption = numeric(answers.consumption);
  const totalAreaM2 = ['greens', 'tees', 'fairways'].every(surface => areaInfo.areas[surface] > 0)
    ? SURFACES.reduce((sum, { id }) => sum + (areaInfo.areas[id] ?? 0), 0)
    : 0;
  const reason = failure
    ?? (consumption === null ? 'Annual consumption was not provided.' : null)
    ?? (totalAreaM2 <= 0 ? 'Surface areas are missing; enter areas or the number of holes to estimate greens, tees, and fairways.' : null)
    ?? (!model ? 'Model climate is unavailable.' : null);
  if (reason) return check('totalUse', 'Total use', 'notAssessed', {
    estimated: areaInfo.estimated, basis: 'P90', reason, explanation: reason
  });
  if (model.totalP90M3 <= 0) {
    return check('totalUse', 'Total use', 'notAssessed', {
      estimated: areaInfo.estimated || model.estimatedSoil,
      basis: 'P90',
      reason: 'The modelled P90 need is zero, so a use-to-need ratio cannot be calculated.',
      explanation: 'No ratio can be calculated against a zero modelled reference.'
    });
  }
  const consumptionMm = consumption * 1000 / totalAreaM2;
  const ratio = consumption / model.totalP90M3;
  const onTargetMax = parameters.useBands.onTargetMax.value;
  const aboveMax = parameters.useBands.aboveMax.value;
  const status = ratio <= onTargetMax ? 'ok' : ratio <= aboveMax ? 'above' : 'wellAbove';
  return check('totalUse', 'Total use', status, {
    value: { consumptionM3: consumption, consumptionMm, gapM3: consumption - model.totalP90M3, ratio },
    unit: 'm³ per year',
    reference: {
      P50M3: model.totalP50M3, P90M3: model.totalP90M3,
      P50Mm: model.totalP50M3 * 1000 / totalAreaM2,
      P90Mm: model.totalP90M3 * 1000 / totalAreaM2
    },
    range: model.totalRange,
    basis: 'P90',
    estimated: areaInfo.estimated || model.estimatedSoil,
    flags: status === 'ok' ? [] : ['usage'],
    placeholdersUsed: model.placeholdersUsed,
    explanation: `Annual use is ${consumption.toFixed(0)} m³ (${consumptionMm.toFixed(0)} mm over ${totalAreaM2.toFixed(0)} m²); P50 need is ${model.totalP50M3.toFixed(0)} m³ and P90 need is ${model.totalP90M3.toFixed(0)} m³, a gap of ${(consumption - model.totalP90M3).toFixed(0)} m³. Ratio: ${ratio.toFixed(2)} against on-target ≤ ${onTargetMax} and above ≤ ${aboveMax}.${areaInfo.estimated ? ' Areas were estimated from the number of holes and typical areas per hole.' : ''}${model.estimatedSoil ? ' Soil at your course is not known yet; the range covers all sandy soil types in the tool.' : ''}`
  });
}

function surfaceUseCheck(answers, areaInfo, model, parameters, failure) {
  const consumption = numeric(answers.consumption);
  const distribution = answers.distribution && typeof answers.distribution === 'object' ? answers.distribution : {};
  const surfaces = [];
  const flags = [];
  for (const { id, label, flag } of SURFACES) {
    const share = numeric(distribution[id] ?? distribution[label]);
    const area = areaInfo.areas[id];
    const reason = failure
      ?? (consumption === null ? 'Annual consumption was not provided.' : null)
      ?? (share === null ? 'The water-use share for this surface was not provided.' : null)
      ?? (!area || area <= 0 ? 'A positive area for this surface was not provided.' : null);
    if (reason) {
      surfaces.push({ surface: id, status: 'notAssessed', reason });
      continue;
    }
    const useM3 = consumption * share / 100;
    const reference = model.surfaces[id];
    const referenceM3 = reference.P90Mm * area / 1000;
    const ratio = referenceM3 > 0 ? useM3 / referenceM3 : Infinity;
    const status = ratio <= parameters.useBands.onTargetMax.value ? 'ok'
      : ratio <= parameters.useBands.aboveMax.value ? 'above' : 'wellAbove';
    const surfaceFlags = status === 'ok' ? [] : [flag];
    flags.push(...surfaceFlags);
    surfaces.push({
      surface: id,
      status,
      value: { useM3, useMm: useM3 * 1000 / area, share, ratio },
      unit: 'm³ per year',
      reference: { P50Mm: reference.P50Mm, P90Mm: reference.P90Mm, P90M3: referenceM3 },
      range: {
        low: reference.rangeMm.low * area / 1000,
        high: reference.rangeMm.high * area / 1000
      },
      basis: 'P90',
      estimated: areaInfo.estimated || model.estimatedSoil,
      flags: surfaceFlags,
      placeholdersUsed: model.placeholdersUsed,
      reason: null,
      explanation: `${label} use is ${useM3.toFixed(0)} m³ (${(useM3 * 1000 / area).toFixed(0)} mm); P50 need is ${reference.P50Mm.toFixed(0)} mm and P90 need is ${reference.P90Mm.toFixed(0)} mm.`
    });
  }
  const notAssessed = surfaces.filter(surface => surface.status === 'notAssessed')
    .map(({ surface, reason }) => ({ surface, reason }));
  const status = surfaces.some(surface => surface.status === 'wellAbove') ? 'wellAbove'
    : surfaces.some(surface => surface.status === 'above') ? 'above'
      : notAssessed.length ? 'notAssessed' : 'ok';
  return check('surfaceUse', 'Use by surface', status, {
    value: { surfaces, notAssessed },
    unit: 'm³ per year',
    basis: 'P90',
    estimated: areaInfo.estimated || model?.estimatedSoil || false,
    flags: [...new Set(flags)],
    placeholdersUsed: model?.placeholdersUsed ?? [],
    reason: status === 'notAssessed' ? 'One or more surfaces could not be assessed; see the per-surface reasons.' : null,
    explanation: `Each provided water-distribution share is multiplied by annual consumption and compared with the surface’s P90 modelled need.${areaInfo.estimated ? ' Areas were estimated from the number of holes and typical areas per hole.' : ''}${model?.estimatedSoil ? ' Soil at your course is not known yet; the range covers all sandy soil types in the tool.' : ''}`
  });
}

function droughtCheck(location, data) {
  if (!location?.station) return check('drought', 'Drought context', 'notAssessed', {
    reason: 'No KNMI station is assigned to this location.',
    explanation: 'Drought frequency requires an assigned KNMI station.'
  });
  const station = data.stations.stations[String(location.station)];
  if (!station?.deficitMm) return check('drought', 'Drought context', 'notAssessed', {
    reason: `No drought series is available for KNMI station ${location.station}.`,
    explanation: `Drought frequency data is not available for station ${location.station}.`
  });
  const entries = Object.entries(station.deficitMm)
    .map(([year, deficit]) => [Number(year), deficit])
    .filter(([, deficit]) => Number.isFinite(deficit))
    .sort(([yearA], [yearB]) => yearA - yearB);
  if (!entries.length) return check('drought', 'Drought context', 'notAssessed', {
    reason: `Station ${location.station} has no annual drought deficits.`,
    explanation: 'No annual drought deficits are available.'
  });
  const sortedDeficits = [...entries].sort((a, b) => a[1] - b[1]);
  const [medianYear, medianDeficit] = sortedDeficits[Math.floor((sortedDeficits.length - 1) / 2)];
  const mostRecent = entries.at(-1);
  const deficit2018 = station.deficitMm['2018'];
  const threshold = data.parameters.droughtThresholdMm.value;
  const count = entries.filter(([, deficit]) => deficit >= threshold).length;
  return check('drought', 'Drought context', 'info', {
    value: {
      station: String(location.station),
      stationName: station.name,
      stationDistanceKm: location.stationDistanceKm ?? null,
      medianYear,
      medianDeficitMm: medianDeficit,
      deficit2018Mm: Number.isFinite(deficit2018) ? deficit2018 : null,
      mostRecentYear: mostRecent[0],
      mostRecentDeficitMm: mostRecent[1],
      thresholdMm: threshold,
      yearsAtOrAboveThreshold: count,
      yearsAssessed: entries.length
    },
    unit: 'mm deficit',
    basis: `y${mostRecent[0]}`,
    explanation: `KNMI station ${station.name} (${location.station}) is ${location.stationDistanceKm ?? 'unknown'} km away. Median deficit was ${medianDeficit.toFixed(0)} mm (year ${medianYear}); 2018 was ${Number.isFinite(deficit2018) ? deficit2018.toFixed(0) : 'not available'} mm; the most recent season (${mostRecent[0]}) was ${mostRecent[1].toFixed(0)} mm. Deficit ≥ ${threshold} mm occurred in ${count} of ${entries.length} assessed years.`
  });
}

function sourcesCheck(answers) {
  const supplied = answers.sources && typeof answers.sources === 'object' ? answers.sources : {};
  const value = Object.fromEntries(SOURCE_KEYS.map(source => [source, numeric(supplied[source])]));
  const used = SOURCE_KEYS.filter(source => value[source] !== null && value[source] > 0);
  const flags = [];
  if (value['Drinking water'] > 0) flags.push('srcD');
  if (value['Surface water'] > 0) flags.push('srcS');
  return check('sources', 'Water sources', used.length ? 'info' : 'notAssessed', {
    value,
    unit: '% of supply',
    reason: used.length ? null : 'Water-source shares were not provided.',
    flags,
    explanation: used.length
      ? `${used.map(source => `${source}: ${value[source]}%`).join('; ')}. Drinking water is under national pressure to reduce use by large users. Surface-water and groundwater use can be banned by the water board in dry periods.`
      : 'No water-source shares were provided.'
  });
}

function storageCheck(answers) {
  return check('storage', 'Storage', 'notAssessed', {
    reason: 'Pond and catchment questions are added in Phase 6.',
    flags: answers.buffers?.answer === 'no' ? ['noBuf'] : [],
    explanation: answers.buffers?.answer === 'no'
      ? 'Storage volume and catchment balance are not assessed yet. The course reports no water-storage buffer.'
      : 'Storage volume and catchment balance are not assessed yet.'
  });
}

function systemCheck(answers) {
  const smart = answers.smart?.answer ?? null;
  const daytime = answers.dayspray?.answer ?? null;
  const age = numeric(answers.age);
  const flags = [];
  if (smart === 'no') flags.push('smart');
  if (daytime === 'yes') flags.push('day');
  return check('system', 'Irrigation system context', 'info', {
    value: { ageYears: age, smartScheduling: smart, daytimeIrrigation: daytime },
    unit: 'context',
    flags,
    placeholdersUsed: [
      'parameters.DUbyCondition.new',
      'parameters.DUbyCondition.average',
      'parameters.DUbyCondition.old'
    ],
    explanation: `System age: ${age === null ? 'not given' : `${age} years`}; smart scheduling: ${smart ?? 'not given'}; daytime irrigation: ${daytime ?? 'not given'}. DU by condition is a placeholder; the model continues to use surfaces.*.DU.`
  });
}

function allowedCheck(answers) {
  const allowed = numeric(answers.allowed);
  const consumption = numeric(answers.consumption);
  if (consumption === null || (allowed === null && answers.allowed !== 'unlimited')) return check('allowed', 'Permitted extraction', 'notAssessed', {
    reason: 'Both permitted extraction and annual consumption are required.',
    explanation: 'A fact comparison is not possible until the permitted amount and annual consumption are entered.'
  });
  if (answers.allowed === 'unlimited') return check('allowed', 'Permitted extraction', 'info', {
    value: { consumptionM3: consumption, allowedM3: null, gapM3: null },
    unit: 'm³ per year',
    explanation: `Reported consumption is ${consumption.toFixed(0)} m³; the course reports unlimited permitted extraction, so no permitted-volume exceedance is calculated.`
  });
  const over = consumption > allowed;
  return check('allowed', 'Permitted extraction', 'info', {
    value: { consumptionM3: consumption, allowedM3: allowed, gapM3: consumption - allowed },
    unit: 'm³ per year',
    reference: { allowedM3: allowed },
    flags: over ? ['over'] : [],
    explanation: `Reported consumption is ${consumption.toFixed(0)} m³ against a permitted amount of ${allowed.toFixed(0)} m³; ${over ? `it exceeds the permitted amount by ${(consumption - allowed).toFixed(0)} m³.` : 'it does not exceed the permitted amount.'}`
  });
}

/**
 * Produce model-based checks for a course and its location.
 * @param {object} answers Saved questionnaire answers
 * @param {object} location Postcode location metadata
 * @param {object} data Loaded application data
 * @param {object|null} climate Parsed station climate JSON or null if unavailable
 * @returns {object[]} Structured check results
 * @see parameters.json#useBands
 * @see parameters.json#surfaces
 * @see parameters.json#season
 */
export function runChecks(answers, location, data, climate) {
  const safeAnswers = answers ?? {};
  const areaInfo = readAreas(safeAnswers, data.parameters);
  const days = Array.isArray(climate) ? climate : climate?.days;
  const failure = modelFailure(location, days, areaInfo.areas, data)
    ?? (climate?.station && String(climate.station) !== String(location.station)
      ? `Climate data station ${climate.station} does not match assigned station ${location.station}.`
      : null);
  const model = failure ? null : calculateModel(days, areaInfo.areas, location, data);
  return [
    totalUseCheck(safeAnswers, areaInfo, model, data.parameters, failure),
    surfaceUseCheck(safeAnswers, areaInfo, model, data.parameters, failure),
    droughtCheck(location, data),
    sourcesCheck(safeAnswers),
    storageCheck(safeAnswers),
    systemCheck(safeAnswers),
    allowedCheck(safeAnswers)
  ];
}