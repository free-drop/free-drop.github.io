import { droughtFrequency, runCourse, sensitivity, summarise } from './demand.js';
import { runStorageYear, seepageFromLevelDrop } from './storage.js';
import { percentile } from './units.js';

/**
 * Plain-language name of a comparison basis: 'P90', 'P50' or 'y<year>' (the consumption year).
 * @param {string} basis Basis code used in check results
 * @returns {string} Label for reports
 */
export function basisLabel(basis) {
  if (basis === 'P90') return '1-in-10 dry year (P90)';
  if (basis === 'P50') return 'normal year (P50)';
  const year = /^y(\d{4})$/.exec(String(basis ?? ''));
  return year ? `${year[1]}, your reported year` : 'selected basis';
}

/** Whole number with en-GB thousands separators, for m³ and m² in explanations. */
const whole = value => new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(value);

const SURFACES = [
  { id: 'greens', label: 'Greens', flag: 'distG' },
  { id: 'tees', label: 'Tees', flag: 'distT' },
  { id: 'fairways', label: 'Fairways', flag: 'distF' },
  { id: 'other', label: 'Other', flag: 'distO' }
];
const SOURCE_KEYS = [
  'Groundwater',
  'Surface water',
  'Drinking water',
  'Treated effluent',
  'Industrial residual water',
  'Rainwater or runoff harvesting',
  'Stored water (pond or underground)'
];
const DU_PLACEHOLDERS = [
  'parameters.DUbyCondition.new',
  'parameters.DUbyCondition.average',
  'parameters.DUbyCondition.old'
];

function check(id, title, status, extra = {}) {
  return {
    id, title, status, value: null, unit: '', reference: null, range: null,
    basis: null, estimated: false, flags: [], placeholdersUsed: [], reason: null,
    explanation: '', ...extra
  };
}

function answer(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value.answer ?? null
    : value ?? null;
}

function numeric(value) {
  if (value === '' || value === null || value === undefined || value === 'unlimited') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function readAreas(answers, parameters) {
  const supplied = answers.areas && typeof answers.areas === 'object' ? answers.areas : {};
  const ignoreEntered = supplied.unknown === true;
  const areas = Object.fromEntries(SURFACES.map(({ id, label }) => {
    const area = ignoreEntered ? null : numeric(supplied[id] ?? supplied[label]);
    return [id, area !== null && area > 0 ? area : null];
  }));
  const holes = numeric(answers.holes);
  let estimated = false;
  if (holes !== null && holes > 0) {
    for (const surface of ['greens', 'tees', 'fairways']) {
      if (areas[surface] === null) {
        areas[surface] = parameters.typicalAreasPerHoleM2[surface].value * holes;
        estimated = true;
      }
    }
    if (areas.other === null) areas.other = 0;
  }
  return { areas, estimated, estimateRequested: ignoreEntered };
}

function resolveSiteSoils(answers, location, data) {
  const soilAnswer = answer(answers.soil);
  const mappedUnit = data.soils.questionnaireMap?.[soilAnswer] ?? null;
  const soilUnit = location?.soilUnit || mappedUnit;
  const soilUnits = soilUnit ? [soilUnit] : Object.keys(data.soils.units);
  let explanation;
  if (location?.soilUnit) {
    explanation = `Using postcode soil unit ${location.soilUnit}.`;
  } else if (mappedUnit) {
    explanation = `Using the questionnaire soil mapping to Staringreeks unit ${mappedUnit}.`;
  } else {
    explanation = 'Soil at your course is not known yet; the range covers all sandy soil types in the tool.';
  }
  if (!location?.soilUnit && ['clay', 'peat'].includes(soilAnswer)) {
    explanation += ' Clay and peat soils are not in the tool yet; the range shown is for sandy soils and may not apply.';
  }
  return {
    soilUnit,
    soilUnits,
    estimated: !soilUnit,
    explanation,
    answer: soilAnswer
  };
}

function effectiveAreas(areas, fairwayPractice) {
  return {
    ...areas,
    fairways: fairwayPractice === 'none' ? 0 : areas.fairways
  };
}

function parametersForAnswers(parameters, answers) {
  if (answer(answers.greensRootzone) !== 'no') return parameters;
  return {
    ...parameters,
    surfaces: {
      ...parameters.surfaces,
      greens: { ...parameters.surfaces.greens, soil: 'site' }
    }
  };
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

function runAtSoil(climate, areasM2, soilUnit, data, location, parameters, basis) {
  const course = { areasM2, soilUnit, groundwaterClass: location.gt };
  const run = runCourse(climate, course, parameters, data.soils);
  const summary = summarise(run);
  const range = sensitivity(climate, course, parameters, data.soils, basis);
  const totalRange = SURFACES.reduce((result, { id }) => ({
    low: result.low + range.surfaces[id].rangeMm.lowMm * areasM2[id] / 1000,
    high: result.high + range.surfaces[id].rangeMm.highMm * areasM2[id] / 1000
  }), { low: 0, high: 0 });
  return { run, summary, range, totalRange, placeholdersUsed: usedPlaceholders(run) };
}

function requestedYear(answers, climateDays) {
  const year = numeric(answers.consumptionYear);
  if (year === null) return { year: null, reason: null };
  const available = new Set(climateDays.map(day => Number(day.date.slice(0, 4))));
  if (Number.isInteger(year) && available.has(year)) return { year, reason: null };
  return {
    year: null,
    reason: `Consumption year ${year} is outside the available climate years; the comparison uses P90 instead.`
  };
}

function combineRuns(standardRuns, selectedRuns, selectedYear, siteSoils, answers, areaInfo) {
  const surfaces = Object.fromEntries(SURFACES.map(({ id }) => {
    const p50 = standardRuns.map(run => run.summary.surfaces[id].P50?.grossMm).filter(Number.isFinite);
    const p90 = standardRuns.map(run => run.summary.surfaces[id].P90?.grossMm).filter(Number.isFinite);
    const selected = selectedRuns.map(run => {
      if (!selectedYear) {
        return {
          mm: run.summary.surfaces[id].P90.grossMm,
          m3: run.summary.surfaces[id].P90.grossM3
        };
      }
      const year = run.run.years.find(item => item.year === selectedYear);
      return {
        mm: year?.surfaces[id].igrossMm,
        m3: year?.surfaces[id].grossVolumeM3
      };
    }).filter(value => Number.isFinite(value.mm) && Number.isFinite(value.m3));
    return [id, {
      P50Mm: percentile(p50, 0.5),
      P90Mm: percentile(p90, 0.9),
      P50M3: percentile(standardRuns.map(run => run.summary.surfaces[id].P50?.grossM3).filter(Number.isFinite), 0.5),
      P90M3: percentile(standardRuns.map(run => run.summary.surfaces[id].P90?.grossM3).filter(Number.isFinite), 0.9),
      selectedMm: percentile(selected.map(value => value.mm), 0.5),
      selectedM3: percentile(selected.map(value => value.m3), 0.5),
      rangeMm: {
        low: Math.min(...selectedRuns.map(run => run.range.surfaces[id].rangeMm.lowMm)),
        high: Math.max(...selectedRuns.map(run => run.range.surfaces[id].rangeMm.highMm))
      }
    }];
  }));
  const p50Totals = standardRuns.map(run => run.summary.surfaces.total.P50.grossM3);
  const p90Totals = standardRuns.map(run => run.summary.surfaces.total.P90.grossM3);
  const selectedTotals = selectedRuns.map(run => selectedYear
    ? run.run.years.find(year => year.year === selectedYear)?.total.grossVolumeM3
    : run.summary.surfaces.total.P90.grossM3
  ).filter(Number.isFinite);
  const siteIsEstimated = siteSoils.estimated;
  const placeholders = new Set(standardRuns.flatMap(run => run.placeholdersUsed));
  selectedRuns.forEach(run => run.placeholdersUsed.forEach(path => placeholders.add(path)));
  if (answer(answers.fairwayPractice) === 'survival') {
    placeholders.add('parameters.fairwaySurvival.MAD');
    placeholders.add('parameters.fairwaySurvival.refillTarget');
  }
  return {
    surfaces,
    totalP50M3: percentile(p50Totals, 0.5),
    totalP90M3: percentile(p90Totals, 0.9),
    totalSelectedM3: percentile(selectedTotals, 0.5),
    totalRange: {
      low: Math.min(...selectedRuns.map(run => run.totalRange.low)),
      high: Math.max(...selectedRuns.map(run => run.totalRange.high))
    },
    annualResults: standardRuns.map((run, index) => ({
      soilUnit: siteSoils.soilUnits[index],
      years: run.run.years
    })),
    basis: selectedYear ? `y${selectedYear}` : 'P90',
    selectedYear,
    estimatedSoil: siteIsEstimated,
    estimatedAreas: areaInfo.estimated,
    soilUnits: siteSoils.soilUnits,
    soilExplanation: siteSoils.explanation,
    placeholdersUsed: [...placeholders].sort()
  };
}

function calculateModel(climate, areasM2, location, data, answers, siteSoils, selectedYear, areaInfo) {
  const parameters = parametersForAnswers(data.parameters, answers);
  const standardRuns = siteSoils.soilUnits.map(soil => runAtSoil(
    climate, areasM2, soil, data, location, parameters, 'P90'
  ));
  let selectedRuns = standardRuns;
  if (selectedYear) {
    const yearClimate = climate.filter(day => Number(day.date.slice(0, 4)) === selectedYear);
    selectedRuns = siteSoils.soilUnits.map(soil => runAtSoil(
      yearClimate, areasM2, soil, data, location, parameters, 'P50'
    ));
  }
  return combineRuns(standardRuns, selectedRuns, selectedYear, siteSoils, answers, areaInfo);
}

function modelFailure(location, climateDays, areas, data, siteSoils, fairwayPractice) {
  if (!location?.station) return 'No KNMI station is assigned to this location.';
  if (!Array.isArray(climateDays) || climateDays.length === 0) {
    return `Climate data for assigned station ${location.station} is unavailable.`;
  }
  const unknownSoil = siteSoils.soilUnits.find(soil => !data.soils.units[soil]);
  if (unknownSoil) return `Selected site soil unit ${unknownSoil} is not available in the soil dataset.`;
  const required = fairwayPractice === 'none' ? ['greens', 'tees'] : ['greens', 'tees', 'fairways'];
  if (required.some(surface => !areas[surface] || areas[surface] <= 0)) {
    return 'Surface areas are missing; enter areas or the number of holes to estimate greens, tees, and fairways.';
  }
  return null;
}

function totalUseCheck(answers, areaInfo, model, parameters, failure, yearInfo, totalAreaM2) {
  const consumption = numeric(answers.consumption);
  const reason = failure
    ?? (consumption === null ? 'Annual consumption was not provided.' : null)
    ?? (totalAreaM2 <= 0 ? 'Surface areas are missing; enter areas or the number of holes to estimate them.' : null)
    ?? (!model ? 'Model climate is unavailable.' : null);
  if (reason) return check('totalUse', 'Total use', 'notAssessed', {
    estimated: areaInfo.estimated,
    basis: model?.basis ?? 'P90',
    reason,
    explanation: reason,
    demandBySurface: model?.surfaces ?? null,
    annualResults: model?.annualResults ?? []
  });
  if (model.totalSelectedM3 <= 0) {
    return check('totalUse', 'Total use', 'notAssessed', {
      estimated: areaInfo.estimated || model.estimatedSoil,
      basis: model.basis,
      reason: 'The modelled need is zero, so a use-to-need ratio cannot be calculated.',
      explanation: 'No ratio can be calculated against a zero modelled reference.',
      demandBySurface: model.surfaces,
      annualResults: model.annualResults
    });
  }
  const consumptionMm = consumption * 1000 / totalAreaM2;
  const ratio = consumption / model.totalSelectedM3;
  const onTargetMax = parameters.useBands.onTargetMax.value;
  const aboveMax = parameters.useBands.aboveMax.value;
  const status = ratio <= onTargetMax ? 'ok' : ratio <= aboveMax ? 'above' : 'wellAbove';
  const method = answer(answers.consumptionKnown);
  const methodText = {
    meter: 'water meter',
    software: 'irrigation software',
    estimate: 'an estimate'
  }[method] ?? null;
  const estimated = areaInfo.estimated || model.estimatedSoil || method === 'estimate';
  const yearReason = yearInfo.reason;
  return check('totalUse', 'Total use', status, {
    value: {
      consumptionM3: consumption,
      consumptionMm,
      gapM3: consumption - model.totalSelectedM3,
      ratio,
      consumptionKnown: method,
      consumptionKnownText: methodText,
      soilUnits: model.soilUnits,
      areasM2: { ...areaInfo.areas }
    },
    unit: 'm³ per year',
    reference: {
      P50M3: model.totalP50M3,
      P90M3: model.totalP90M3,
      selectedM3: model.totalSelectedM3,
      P50Mm: model.totalP50M3 * 1000 / totalAreaM2,
      P90Mm: model.totalP90M3 * 1000 / totalAreaM2
    },
    range: model.totalRange,
    basis: model.basis,
    estimated,
    flags: status === 'ok' ? [] : ['usage'],
    placeholdersUsed: model.placeholdersUsed,
    demandBySurface: model.surfaces,
    annualResults: model.annualResults,
    reason: yearReason,
    explanation: `Annual use is ${whole(consumption)} m³ (${consumptionMm.toFixed(0)} mm over ${whole(totalAreaM2)} m²); modelled need is ${whole(model.totalSelectedM3)} m³ (${basisLabel(model.basis)}), with P50 ${whole(model.totalP50M3)} m³ and P90 ${whole(model.totalP90M3)} m³. Gap: ${whole((consumption - model.totalSelectedM3))} m³; ratio: ${ratio.toFixed(2)} against on-target ≤ ${onTargetMax} and above ≤ ${aboveMax}.${methodText ? ` Figure source: ${methodText}.` : ''}${yearReason ? ` ${yearReason}` : ''}${areaInfo.estimated ? ' Areas were estimated from the number of holes and typical areas per hole.' : ''}${model.estimatedSoil ? ` ${model.soilExplanation}` : ''}${answer(answers.greensRootzone) === 'no' ? ' Greens use the selected site soil because they are not built on a sand root zone.' : ' Greens use the sand root zone.'}${answer(answers.fairwayPractice) === 'none' ? ' Fairways are not irrigated and are excluded from modelled need.' : ''}${answer(answers.fairwayPractice) === 'survival' ? ' Fairway full-care need is an upper bound; survival irrigation needs less.' : ''}`
  });
}

function surfaceUseCheck(answers, areaInfo, model, parameters, failure, fairwayPractice) {
  const consumption = numeric(answers.consumption);
  const distribution = answers.distribution && typeof answers.distribution === 'object' ? answers.distribution : {};
  const surfaces = [];
  const flags = [];
  for (const { id, label, flag } of SURFACES) {
    if (id === 'fairways' && fairwayPractice === 'none') {
      surfaces.push({
        surface: id,
        status: 'notAssessed',
        reason: 'Fairways are reported as not irrigated, so they are excluded from need and per-surface comparison.'
      });
      continue;
    }
    const share = numeric(distribution[id] ?? distribution[label]);
    const area = areaInfo.areas[id];
    const reason = failure
      ?? (consumption === null ? 'Annual consumption was not provided.' : null)
      ?? (share === null ? 'The water-use share for this surface was not provided.' : null)
      ?? (!area || area <= 0 ? 'A positive area for this surface was not provided.' : null);
    if (reason) {
      surfaces.push({ surface: id, status: 'notAssessed', reason, area: Number.isFinite(area) ? area : null });
      continue;
    }
    const useM3 = consumption * share / 100;
    const reference = model.surfaces[id];
    const referenceM3 = model.basis === 'P90' ? reference.P90M3 : reference.selectedM3;
    const ratio = referenceM3 > 0 ? useM3 / referenceM3 : Infinity;
    let status = ratio <= parameters.useBands.onTargetMax.value ? 'ok'
      : ratio <= parameters.useBands.aboveMax.value ? 'above' : 'wellAbove';
    if (id === 'fairways' && fairwayPractice === 'survival') status = 'info';
    const surfaceFlags = status === 'above' || status === 'wellAbove' ? [flag] : [];
    flags.push(...surfaceFlags);
    surfaces.push({
      surface: id,
      status,
      area,
      value: { useM3, useMm: useM3 * 1000 / area, share, ratio },
      unit: 'm³ per year',
      reference: {
        P50Mm: reference.P50Mm,
        P90Mm: reference.P90Mm,
        selectedMm: reference.selectedMm,
        P90M3: reference.P90M3,
        selectedM3: referenceM3
      },
      range: {
        low: reference.rangeMm.low * area / 1000,
        high: reference.rangeMm.high * area / 1000
      },
      basis: model.basis,
      estimated: areaInfo.estimated || model.estimatedSoil,
      flags: surfaceFlags,
      placeholdersUsed: model.placeholdersUsed,
      reason: null,
      explanation: `${label} use is ${whole(useM3)} m³ (${(useM3 * 1000 / area).toFixed(0)} mm); selected need is ${reference.selectedMm.toFixed(0)} mm, P50 is ${reference.P50Mm.toFixed(0)} mm and P90 is ${reference.P90Mm.toFixed(0)} mm.${id === 'fairways' && fairwayPractice === 'survival' ? ' Full-care need is an upper bound; survival irrigation needs less.' : ''}`
    });
  }
  const notAssessed = surfaces.filter(surface => surface.status === 'notAssessed')
    .map(({ surface, reason }) => ({ surface, reason }));
  const status = surfaces.some(surface => surface.status === 'wellAbove') ? 'wellAbove'
    : surfaces.some(surface => surface.status === 'above') ? 'above'
      : surfaces.some(surface => surface.status === 'info') ? 'info'
        : surfaces.some(surface => surface.status === 'ok') ? 'ok' : 'notAssessed';
  return check('surfaceUse', 'Use by surface', status, {
    value: { surfaces, notAssessed },
    unit: 'm³ per year',
    basis: model?.basis ?? 'P90',
    estimated: areaInfo.estimated || model?.estimatedSoil || false,
    flags: [...new Set(flags)],
    placeholdersUsed: model?.placeholdersUsed ?? [],
    reason: notAssessed.length ? 'One or more surfaces could not be assessed; see the per-surface reasons.' : null,
    explanation: `Each provided water-distribution share is compared with the surface's modelled need.${areaInfo.estimated ? ' Areas were estimated from the number of holes and typical areas per hole.' : ''}${model?.estimatedSoil ? ` ${model.soilExplanation}` : ''}`
  });
}

/**
 * Report station drought deficits from precomputed values or the expanded station climate.
 * @param {object} location Matched postcode/address station and distance metadata
 * @param {object} data Loaded station and parameter datasets
 * @param {object|null} climate Optional station climate used when no summary exists
 * @returns {object} Structured drought context check
 * @see parameters.json#droughtThresholdMm
 * @see parameters.json#season
 */
export function droughtCheck(location, data, climate = null) {
  if (!location?.station) return check('drought', 'Drought context', 'notAssessed', {
    reason: 'No KNMI station is assigned to this location.',
    explanation: 'Drought frequency requires an assigned KNMI station.'
  });
  const station = data.stations.stations[String(location.station)];
  let deficits = station?.deficitMm;
  const climateDays = (Array.isArray(climate) ? climate : climate?.days)
    ?.filter(day => Number.isFinite(day.P_mm) && Number.isFinite(day.ETref_mm)) ?? [];
  if (
    (!deficits || Object.keys(deficits).length === 0) &&
    climateDays.length > 0 &&
    (!climate?.station || String(climate.station) === String(location.station))
  ) {
    const latestYear = Math.max(...climateDays.map(day => Number(day.date.slice(0, 4))));
    const computed = droughtFrequency(
      climateDays,
      data.parameters.droughtThresholdMm,
      latestYear,
      data.parameters.season
    );
    deficits = Object.fromEntries(computed.years.map(entry => [entry.year, entry.deficitMm]));
  }
  if (!deficits) return check('drought', 'Drought context', 'notAssessed', {
    reason: `No drought series is available for KNMI station ${location.station}.`,
    explanation: `Drought frequency data is not available for station ${location.station}.`
  });
  const entries = Object.entries(deficits)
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
  const deficit2018 = deficits['2018'];
  const threshold = data.parameters.droughtThresholdMm.value;
  const count = entries.filter(([, deficit]) => deficit >= threshold).length;
  const stationName = station?.name ?? climate?._meta?.stationName ?? `KNMI station ${location.station}`;
  return check('drought', 'Drought context', 'info', {
    value: {
      station: String(location.station),
      stationName,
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
    explanation: `KNMI station ${stationName} (${location.station}) is ${Number.isFinite(location.stationDistanceKm) ? `${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(location.stationDistanceKm)} km` : 'an unknown distance'} away. Median deficit was ${medianDeficit.toFixed(0)} mm (year ${medianYear}); 2018 was ${Number.isFinite(deficit2018) ? deficit2018.toFixed(0) : 'not available'} mm; the most recent season (${mostRecent[0]}) was ${mostRecent[1].toFixed(0)} mm. Deficit ≥ ${threshold} mm occurred in ${count} of ${entries.length} assessed years.`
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

function storageCheck(answers, context, data) {
  const buffers = answer(answers.buffers);
  const noBufferFlags = buffers === 'no' ? ['noBuf'] : [];
  if (buffers !== 'yes') return check('storage', 'Storage', 'notAssessed', {
    reason: buffers === 'no' ? 'The course reports no water storage.' : 'Whether the course stores water was not provided.',
    flags: noBufferFlags,
    explanation: buffers === 'no'
      ? 'The course reports no water-storage buffer; storage self-sufficiency is not assessed.'
      : 'Answer the storage question and provide pond area and usable volume to assess storage.'
  });
  const pondArea = numeric(answers.pondArea);
  const pondVolume = numeric(answers.pondVolume);
  if (pondArea === null || pondArea <= 0 || pondVolume === null || pondVolume <= 0) {
    return check('storage', 'Storage', 'notAssessed', {
      reason: 'Positive storage water-surface area and usable volume are required.',
      explanation: 'Storage self-sufficiency needs the pond surface area and usable volume.'
    });
  }
  if (context.failure || !context.climateDays) return check('storage', 'Storage', 'notAssessed', {
    reason: context.failure ?? 'Climate data is unavailable.',
    explanation: 'Storage self-sufficiency needs the same station climate and course areas as the demand model.'
  });
  const catchmentValue = numeric(answers.catchmentArea);
  const catchmentArea = catchmentValue !== null && catchmentValue > 0 ? catchmentValue : 0;
  const seepage = resolveSeepage(answers, context.climateDays, data.parameters);
  const commonOptions = {
    pondAreaM2: pondArea,
    catchmentAreaM2: catchmentArea,
    runoffCoefficientDefault: data.parameters.runoffCoefficientDefault,
    openWaterFactor: data.parameters.openWaterFactor,
    seepageMmPerDay: seepage.mmPerDay
  };
  const seasons = [];
  const requiredCapacities = [];
  for (const soilUnit of context.siteSoils.soilUnits) {
    const course = {
      areasM2: context.areasM2,
      soilUnit,
      groundwaterClass: context.location.gt
    };
    const courseRun = runCourse(context.climateDays, course, context.parameters, data.soils);
    for (const year of courseRun.years) {
      const daily = storageDemandDays(year, context.areasM2);
      const result = runStorageYear(daily, {
        ...commonOptions,
        capacityM3: pondVolume,
        initialStorageM3: pondVolume
      });
      seasons.push(result);
      const needed = storageNeededStartingFull(daily, commonOptions, 1);
      requiredCapacities.push(needed.achievable ? needed.capacityM3 : null);
    }
  }
  if (!seasons.length) return check('storage', 'Storage', 'notAssessed', {
    reason: 'No complete model season is available for the storage balance.',
    explanation: 'Storage self-sufficiency could not be calculated without a model season.'
  });
  const selfSufficiencies = seasons.map(item => item.selfSufficiencyFraction ?? 0);
  const p50SelfSufficiency = percentile(selfSufficiencies, 0.5) * 100;
  // Keep the P90 output key for compatibility; self-sufficiency P90 is the 10th percentile (a 1-in-10 dry year).
  const dryYearSelfSufficiency = percentile(selfSufficiencies, 0.1) * 100;
  const threshold = data.parameters.selfSufficiencyLowThreshold.value * 100;
  const flags = dryYearSelfSufficiency < threshold ? ['lowSelfSufficiency'] : [];
  if (seepage.source === 'reportedNotMeasured') flags.push('leakageNotMeasured');
  const storageNeededM3 = requiredCapacities.some(value => value === null)
    ? null
    : percentile(requiredCapacities, 0.9);
  const seepageNote = seepage.note;
  const catchmentNote = catchmentValue === null
    ? ' No catchment area was provided and it is treated as 0 m².'
    : '';
  const placeholderPaths = seepage.source === 'measured' ? [] : ['parameters.seepageMmPerDay'];
  if (answer(answers.fairwayPractice) === 'survival') {
    placeholderPaths.push('parameters.fairwaySurvival.MAD', 'parameters.fairwaySurvival.refillTarget');
  }
  return check('storage', 'Storage', 'info', {
    value: {
      pondAreaM2: pondArea,
      pondVolumeM3: pondVolume,
      catchmentAreaM2: catchmentArea,
      P50: {
        selfSufficiencyPct: p50SelfSufficiency,
        externalShortfallM3: percentile(seasons.map(item => item.shortfallM3), 0.5),
        overflowM3: percentile(seasons.map(item => item.overflowM3), 0.5)
      },
      P90: {
        selfSufficiencyPct: dryYearSelfSufficiency,
        externalShortfallM3: percentile(seasons.map(item => item.shortfallM3), 0.9),
        overflowM3: percentile(seasons.map(item => item.overflowM3), 0.9)
      },
      storageNeededForSelfSufficiencyM3: storageNeededM3,
      storageNeededAchievable: storageNeededM3 !== null,
      seasonsAssessed: seasons.length,
      startsFull: true,
      seepage: {
        source: seepage.source,
        mmPerDay: parameterValue(seepage.mmPerDay),
        levelDropMmPerWeek: seepage.levelDropMmPerWeek ?? null,
        evaporationMmPerDay: seepage.evaporationMmPerDay ?? null
      }
    },
    unit: 'm³ and %',
    flags,
    estimated: catchmentValue === null,
    placeholdersUsed: placeholderPaths,
    explanation: `Storage simulations start each season with the pond full. P50 self-sufficiency is ${p50SelfSufficiency.toFixed(0)}%; P90 (1-in-10 dry year) self-sufficiency is ${dryYearSelfSufficiency.toFixed(0)}%. ${storageNeededM3 === null ? 'The 100% P90 storage requirement is not achievable with the modelled inflows.' : `P90 capacity needed for 100% self-sufficiency is ${whole(storageNeededM3)} m³; each capacity candidate starts full.`} ${seepageNote}${catchmentNote}`
  });
}

/**
 * Choose the pond seepage for the storage balance.
 * A level-drop reading (only asked when leakage is reported) replaces the zero placeholder:
 * seepage = max(0, drop/7 − openWaterFactor × mean season ETref). Without a reading the placeholder stays,
 * and reported leakage is flagged so the report can warn that self-sufficiency is too high.
 * @param {object} answers Questionnaire answers (pondLeakage, pondLevelDrop in mm per week)
 * @param {object[]} climateDays Station climate days with date and ETref_mm
 * @param {object} parameters data/parameters.json
 * @returns {{source: 'measured'|'reportedNotMeasured'|'placeholder', mmPerDay: object, note: string}}
 * @see parameters.json#seepageMmPerDay
 * @see parameters.json#openWaterFactor
 * @see parameters.json#season
 */
function resolveSeepage(answers, climateDays, parameters) {
  const leakage = answer(answers.pondLeakage);
  const levelDrop = numeric(answers.pondLevelDrop);
  if (leakage === 'yes' && levelDrop !== null && levelDrop >= 0) {
    const { startDate, endDate } = parameters.season;
    const seasonDays = climateDays.filter(day => {
      const monthDay = day.date.slice(5);
      return monthDay >= startDate && monthDay <= endDate;
    });
    const result = seepageFromLevelDrop(levelDrop, seasonDays, parameters.openWaterFactor);
    const mmPerDay = {
      value: result.seepageMmPerDay,
      unit: 'mm per day',
      source: 'course measurement (pondLevelDrop)',
      status: 'measured'
    };
    const note = result.seepageMmPerDay > 0
      ? `Seepage of ${result.seepageMmPerDay.toFixed(1)} mm per day is included, from your level drop of ${whole(levelDrop)} mm per week minus ${result.evaporationMmPerDay.toFixed(1)} mm per day of season-average evaporation.`
      : `Your level drop of ${whole(levelDrop)} mm per week is no more than season-average evaporation (${result.evaporationMmPerDay.toFixed(1)} mm per day), so no seepage is included.`;
    return { source: 'measured', mmPerDay, note, levelDropMmPerWeek: levelDrop, evaporationMmPerDay: result.evaporationMmPerDay };
  }
  if (leakage === 'yes') {
    return {
      source: 'reportedNotMeasured',
      mmPerDay: parameters.seepageMmPerDay,
      note: 'You report that the pond leaks, but leakage is not included without a level-drop reading, so the self-sufficiency shown is too high. Measure the level drop over a dry week to include it.'
    };
  }
  return {
    source: 'placeholder',
    mmPerDay: parameters.seepageMmPerDay,
    note: 'Seepage is not included, so self-sufficiency is optimistic.'
  };
}

function storageNeededStartingFull(days, options, targetFraction) {
  // The shared sizing helper holds initial storage fixed; each candidate here must start at capacity.
  const openWaterFactor = parameterValue(options.openWaterFactor);
  const seepageMmPerDay = parameterValue(options.seepageMmPerDay);
  const upperBoundM3 = days.reduce((total, day) => (
    total
      + day.demandGrossM3
      + (day.ETref_mm * openWaterFactor + seepageMmPerDay) * options.pondAreaM2 / 1000
  ), 0);
  const simulate = capacityM3 => runStorageYear(days, {
    ...options,
    capacityM3,
    initialStorageM3: capacityM3
  });
  let lowM3 = 0;
  let highM3 = upperBoundM3;
  let result = simulate(highM3);
  if ((result.selfSufficiencyFraction ?? 1) < targetFraction) {
    return { capacityM3: null, achievable: false, selfSufficiencyFraction: result.selfSufficiencyFraction };
  }
  for (let iteration = 0; iteration < 60; iteration += 1) {
    const middleM3 = (lowM3 + highM3) / 2;
    result = simulate(middleM3);
    if ((result.selfSufficiencyFraction ?? 1) >= targetFraction) highM3 = middleM3;
    else lowM3 = middleM3;
  }
  result = simulate(highM3);
  return {
    capacityM3: highM3,
    achievable: true,
    selfSufficiencyFraction: result.selfSufficiencyFraction
  };
}

function parameterValue(parameter) {
  return typeof parameter === 'number' ? parameter : parameter.value;
}

function storageDemandDays(year, areasM2) {
  const daily = year.surfaces.greens.daily;
  return daily.map((day, index) => ({
    date: day.date,
    P_mm: day.P_mm,
    ETref_mm: day.ETref_mm,
    demandGrossM3: SURFACES.reduce((total, { id }) => (
      total + year.surfaces[id].daily[index].Igross_mm * areasM2[id] / 1000
    ), 0),
    drainageM3: 0
  }));
}

function systemCheck(answers) {
  const moisture = answer(answers.moisture);
  const centralControl = answer(answers.centralControl);
  const daytime = answer(answers.dayspray);
  const tracking = answer(answers.tracking);
  const altReady = answer(answers.altReady);
  const age = numeric(answers.age);
  const flags = [];
  if (moisture === 'none' && centralControl !== 'yes') flags.push('smart');
  if (daytime === 'yes') flags.push('day');
  if (tracking === 'none') flags.push('noTrack');
  if (altReady === 'no') flags.push('altNo');
  return check('system', 'Irrigation system context', 'info', {
    value: {
      ageYears: age,
      condition: answer(answers.condition),
      soilMoistureMeasurement: moisture,
      centralControl,
      daytimeIrrigation: daytime,
      waterUseTracking: tracking,
      alternativeSourceConnection: altReady,
      fairwayPractice: answer(answers.fairwayPractice)
    },
    unit: 'context',
    flags,
    placeholdersUsed: DU_PLACEHOLDERS,
    explanation: `System age: ${age === null ? 'not given' : `${age} years`}; condition: ${answer(answers.condition) ?? 'not given'}; soil-moisture measurement: ${moisture ?? 'not given'}; central control: ${centralControl ?? 'not given'}; daytime irrigation: ${daytime ?? 'not given'}; water-use tracking: ${tracking ?? 'not given'}; alternative source connection: ${altReady ?? 'not given'}. Condition does not change the model: DUbyCondition remains a placeholder and the model uses surfaces.*.DU.`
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
    explanation: `Reported consumption is ${whole(consumption)} m³; the course reports unlimited permitted extraction, so no permitted-volume exceedance is calculated.`
  });
  const over = consumption > allowed;
  return check('allowed', 'Permitted extraction', 'info', {
    value: { consumptionM3: consumption, allowedM3: allowed, gapM3: consumption - allowed },
    unit: 'm³ per year',
    reference: { allowedM3: allowed },
    flags: over ? ['over'] : [],
    explanation: `Reported consumption is ${whole(consumption)} m³ against a permitted amount of ${whole(allowed)} m³; ${over ? `it exceeds the permitted amount by ${whole((consumption - allowed))} m³.` : 'it does not exceed the permitted amount.'}`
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
  const practice = answer(safeAnswers.fairwayPractice);
  const practiceForModel = practice === 'none' ? 'none' : 'full';
  const areasM2 = effectiveAreas(areaInfo.areas, practiceForModel);
  const siteSoils = resolveSiteSoils(safeAnswers, location, data);
  const parameters = parametersForAnswers(data.parameters, safeAnswers);
  const rawClimateDays = Array.isArray(climate) ? climate : climate?.days;
  const climateDays = Array.isArray(rawClimateDays)
    ? rawClimateDays.filter(day => Number.isFinite(day.P_mm) && Number.isFinite(day.ETref_mm))
    : null;
  const yearInfo = requestedYear(safeAnswers, climateDays ?? []);
  const failure = modelFailure(location, climateDays, areasM2, data, siteSoils, practiceForModel)
    ?? (climate?.station && String(climate.station) !== String(location.station)
      ? `Climate data station ${climate.station} does not match assigned station ${location.station}.`
      : null);
  const model = failure ? null : calculateModel(
    climateDays, areasM2, location, data, safeAnswers, siteSoils, yearInfo.year, areaInfo
  );
  const totalAreaM2 = SURFACES.reduce((sum, { id }) => sum + (areasM2[id] ?? 0), 0);
  const context = {
    location: location ?? {},
    climateDays,
    areasM2,
    siteSoils,
    parameters,
    failure
  };
  const checks = [
    totalUseCheck(safeAnswers, areaInfo, model, data.parameters, failure, yearInfo, totalAreaM2),
    surfaceUseCheck(safeAnswers, areaInfo, model, data.parameters, failure, practice),
    droughtCheck(location, data, climate),
    sourcesCheck(safeAnswers),
    storageCheck(safeAnswers, context, data),
    systemCheck(safeAnswers),
    allowedCheck(safeAnswers)
  ];
  return applyStationDistanceWarning(checks, location, data.parameters);
}

function applyStationDistanceWarning(checks, location, parameters) {
  const distanceKm = location?.stationDistanceKm;
  const thresholdKm = parameters.stationDistanceWarningKm.value;
  if (!Number.isFinite(distanceKm) || distanceKm <= thresholdKm) return checks;
  const reason = `The nearest KNMI station is ${distanceKm.toFixed(1)} km away, beyond the ${thresholdKm} km warning distance; local rainfall may differ.`;
  for (const item of checks) {
    if (!['totalUse', 'surfaceUse', 'drought', 'storage'].includes(item.id)) continue;
    item.estimated = true;
    item.estimatedReason = reason;
    item.explanation = `${item.explanation} ${reason}`;
  }
  return checks;
}
