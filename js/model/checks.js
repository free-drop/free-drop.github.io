import { droughtFrequency, runCourse, sensitivity, summarise } from './demand.js';
import { runStorageYear, seepageFromLevelDrop } from './storage.js';
import { percentile } from './units.js';
import { formatNumber, translate } from '../i18n/translate.js';

// Explanations follow data.lang ('nl' or 'en', default 'en'); set for the duration of one synchronous run.
let LANG = 'en';
const say = (text, vars) => translate(LANG, text, vars);
function withLanguage(lang, run) {
  const previous = LANG;
  LANG = lang === 'nl' ? 'nl' : 'en';
  try { return run(); } finally { LANG = previous; }
}

/**
 * Plain-language name of a comparison basis: 'P90', 'P50' or 'y<year>' (the consumption year).
 * @param {string} basis Basis code used in check results
 * @returns {string} Label for reports
 */
export function basisLabel(basis, lang = LANG) {
  if (basis === 'P90') return translate(lang, '1-in-10 dry year (P90)');
  if (basis === 'P50') return translate(lang, 'normal year (P50)');
  const year = /^y(\d{4})$/.exec(String(basis ?? ''));
  return year ? translate(lang, '{year}, your reported year', { year: year[1] }) : translate(lang, 'selected basis');
}

/** Whole number with the language's thousands separator, for m³, m² and mm in explanations. */
const whole = value => formatNumber(LANG, value, 0);
/** Number with a fixed count of decimals in the language's format (ratios, mm per day). */
const fixed = (value, digits) => formatNumber(LANG, value, digits, digits);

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
    id, title: say(title), status, value: null, unit: '', reference: null, range: null,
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
    explanation = say('Using postcode soil unit {unit}.', { unit: location.soilUnit });
  } else if (mappedUnit) {
    explanation = say('Using the questionnaire soil mapping to Staringreeks unit {unit}.', { unit: mappedUnit });
  } else {
    explanation = say('Soil at your course is not known yet; the range covers all sandy soil types in the tool.');
  }
  if (!location?.soilUnit && ['clay', 'peat'].includes(soilAnswer)) {
    explanation += ` ${say('Clay and peat soils are not in the tool yet; the range shown is for sandy soils and may not apply.')}`;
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
    reason: say('Consumption year {year} is outside the available climate years; the comparison uses P90 instead.', { year })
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
  if (!location?.station) return say('No KNMI station is assigned to this location.');
  if (!Array.isArray(climateDays) || climateDays.length === 0) {
    return say('Climate data for assigned station {station} is unavailable.', { station: location.station });
  }
  const unknownSoil = siteSoils.soilUnits.find(soil => !data.soils.units[soil]);
  if (unknownSoil) return say('Selected site soil unit {unit} is not available in the soil dataset.', { unit: unknownSoil });
  const required = fairwayPractice === 'none' ? ['greens', 'tees'] : ['greens', 'tees', 'fairways'];
  if (required.some(surface => !areas[surface] || areas[surface] <= 0)) {
    return say('Surface areas are missing; enter areas or the number of holes to estimate greens, tees, and fairways.');
  }
  return null;
}

function totalUseCheck(answers, areaInfo, model, parameters, failure, yearInfo, totalAreaM2) {
  const consumption = numeric(answers.consumption);
  const reason = failure
    ?? (consumption === null ? say('Annual consumption was not provided.') : null)
    ?? (totalAreaM2 <= 0 ? say('Surface areas are missing; enter areas or the number of holes to estimate them.') : null)
    ?? (!model ? say('Model climate is unavailable.') : null);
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
      reason: say('The modelled need is zero, so a use-to-need ratio cannot be calculated.'),
      explanation: say('No ratio can be calculated against a zero modelled reference.'),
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
    meter: say('water meter'),
    software: say('irrigation software'),
    estimate: say('an estimate')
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
    explanation: [
      say('Annual use is {use} m³ ({depth} mm over {area} m²); modelled need is {need} m³ ({basis}), with P50 {p50} m³ and P90 {p90} m³.', {
        use: whole(consumption), depth: whole(consumptionMm), area: whole(totalAreaM2), need: whole(model.totalSelectedM3),
        basis: basisLabel(model.basis), p50: whole(model.totalP50M3), p90: whole(model.totalP90M3)
      }),
      say('Gap: {gap} m³; ratio: {ratio} against on-target ≤ {onTarget} and above ≤ {above}.', {
        gap: whole(consumption - model.totalSelectedM3), ratio: fixed(ratio, 2), onTarget: fixed(onTargetMax, 2), above: fixed(aboveMax, 2)
      }),
      methodText ? say('Figure source: {source}.', { source: methodText }) : '',
      yearReason ?? '',
      areaInfo.estimated ? say('Areas were estimated from the number of holes and typical areas per hole.') : '',
      model.estimatedSoil ? model.soilExplanation : '',
      answer(answers.greensRootzone) === 'no'
        ? say('Greens use the selected site soil because they are not built on a sand root zone.')
        : say('Greens use the sand root zone.'),
      answer(answers.fairwayPractice) === 'none' ? say('Fairways are not irrigated and are excluded from modelled need.') : '',
      answer(answers.fairwayPractice) === 'survival' ? say('Fairway full-care need is an upper bound; survival irrigation needs less.') : ''
    ].filter(Boolean).join(' ')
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
        reason: say('Fairways are reported as not irrigated, so they are excluded from need and per-surface comparison.')
      });
      continue;
    }
    const share = numeric(distribution[id] ?? distribution[label]);
    const area = areaInfo.areas[id];
    const reason = failure
      ?? (consumption === null ? say('Annual consumption was not provided.') : null)
      ?? (share === null ? say('The water-use share for this surface was not provided.') : null)
      ?? (!area || area <= 0 ? say('A positive area for this surface was not provided.') : null);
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
      explanation: say('{surface} use is {use} m³ ({depth} mm); selected need is {need} mm, P50 is {p50} mm and P90 is {p90} mm.', {
        surface: say(label), use: whole(useM3), depth: whole(useM3 * 1000 / area), need: whole(reference.selectedMm),
        p50: whole(reference.P50Mm), p90: whole(reference.P90Mm)
      }) + (id === 'fairways' && fairwayPractice === 'survival' ? ` ${say('Full-care need is an upper bound; survival irrigation needs less.')}` : '')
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
    reason: notAssessed.length ? say('One or more surfaces could not be assessed; see the per-surface reasons.') : null,
    explanation: [
      say("Each provided water-distribution share is compared with the surface's modelled need."),
      areaInfo.estimated ? say('Areas were estimated from the number of holes and typical areas per hole.') : '',
      model?.estimatedSoil ? model.soilExplanation : ''
    ].filter(Boolean).join(' ')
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
  return withLanguage(data.lang, () => droughtCheckInLanguage(location, data, climate));
}

function droughtCheckInLanguage(location, data, climate) {
  if (!location?.station) return check('drought', 'Drought context', 'notAssessed', {
    reason: say('No KNMI station is assigned to this location.'),
    explanation: say('Drought frequency requires an assigned KNMI station.')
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
    reason: say('No drought series is available for KNMI station {station}.', { station: location.station }),
    explanation: say('Drought frequency data is not available for station {station}.', { station: location.station })
  });
  const entries = Object.entries(deficits)
    .map(([year, deficit]) => [Number(year), deficit])
    .filter(([, deficit]) => Number.isFinite(deficit))
    .sort(([yearA], [yearB]) => yearA - yearB);
  if (!entries.length) return check('drought', 'Drought context', 'notAssessed', {
    reason: say('Station {station} has no annual drought deficits.', { station: location.station }),
    explanation: say('No annual drought deficits are available.')
  });
  const sortedDeficits = [...entries].sort((a, b) => a[1] - b[1]);
  const [medianYear, medianDeficit] = sortedDeficits[Math.floor((sortedDeficits.length - 1) / 2)];
  const mostRecent = entries.at(-1);
  const deficit2018 = deficits['2018'];
  const threshold = data.parameters.droughtThresholdMm.value;
  const count = entries.filter(([, deficit]) => deficit >= threshold).length;
  const stationName = station?.name ?? climate?._meta?.stationName ?? say('KNMI station {station}', { station: location.station });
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
      yearsAssessed: entries.length,
      deficitsByYear: Object.fromEntries(entries)
    },
    unit: 'mm deficit',
    basis: `y${mostRecent[0]}`,
    explanation: say('KNMI station {name} ({station}) is {distance} away. Median deficit was {median} mm (year {medianYear}); 2018 was {deficit2018} mm; the most recent season ({recentYear}) was {recent} mm. Deficit ≥ {threshold} mm occurred in {count} of {years} assessed years.', {
      name: stationName,
      station: location.station,
      distance: Number.isFinite(location.stationDistanceKm)
        ? `${formatNumber(LANG, location.stationDistanceKm, 1)} km`
        : say('an unknown distance'),
      median: whole(medianDeficit),
      medianYear,
      deficit2018: Number.isFinite(deficit2018) ? whole(deficit2018) : say('not available'),
      recentYear: mostRecent[0],
      recent: whole(mostRecent[1]),
      threshold: whole(threshold),
      count,
      years: entries.length
    })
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
    reason: used.length ? null : say('Water-source shares were not provided.'),
    flags,
    explanation: used.length
      ? `${used.map(source => `${say(source)}: ${whole(value[source])}%`).join('; ')}. ${say('Drinking water is under national pressure to reduce use by large users. Surface-water and groundwater use can be banned by the water board in dry periods.')}`
      : say('No water-source shares were provided.')
  });
}

function storageCheck(answers, context, data) {
  const buffers = answer(answers.buffers);
  const noBufferFlags = buffers === 'no' ? ['noBuf'] : [];
  if (buffers !== 'yes') return check('storage', 'Storage', 'notAssessed', {
    reason: buffers === 'no' ? say('The course reports no water storage.') : say('Whether the course stores water was not provided.'),
    flags: noBufferFlags,
    explanation: buffers === 'no'
      ? say('The course reports no water-storage buffer; storage self-sufficiency is not assessed.')
      : say('Answer the storage question and provide pond area and usable volume to assess storage.')
  });
  const pondArea = numeric(answers.pondArea);
  const pondVolume = numeric(answers.pondVolume);
  if (pondArea === null || pondArea <= 0 || pondVolume === null || pondVolume <= 0) {
    return check('storage', 'Storage', 'notAssessed', {
      reason: say('Positive storage water-surface area and usable volume are required.'),
      explanation: say('Storage self-sufficiency needs the pond surface area and usable volume.')
    });
  }
  if (context.failure || !context.climateDays) return check('storage', 'Storage', 'notAssessed', {
    reason: context.failure ?? say('Climate data is unavailable.'),
    explanation: say('Storage self-sufficiency needs the same station climate and course areas as the demand model.')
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
    reason: say('No complete model season is available for the storage balance.'),
    explanation: say('Storage self-sufficiency could not be calculated without a model season.')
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
    ? ` ${say('No catchment area was provided and it is treated as 0 m².')}`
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
    explanation: `${say('Storage simulations start each season with the pond full. P50 self-sufficiency is {p50}%; P90 (1-in-10 dry year) self-sufficiency is {p90}%.', {
      p50: whole(p50SelfSufficiency), p90: whole(dryYearSelfSufficiency)
    })} ${storageNeededM3 === null
      ? say('The 100% P90 storage requirement is not achievable with the modelled inflows.')
      : say('P90 capacity needed for 100% self-sufficiency is {capacity} m³; each capacity candidate starts full.', { capacity: whole(storageNeededM3) })} ${seepageNote}${catchmentNote}`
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
      ? say('Seepage of {seepage} mm per day is included, from your level drop of {drop} mm per week minus {evaporation} mm per day of season-average evaporation.', {
        seepage: fixed(result.seepageMmPerDay, 1), drop: whole(levelDrop), evaporation: fixed(result.evaporationMmPerDay, 1)
      })
      : say('Your level drop of {drop} mm per week is no more than season-average evaporation ({evaporation} mm per day), so no seepage is included.', {
        drop: whole(levelDrop), evaporation: fixed(result.evaporationMmPerDay, 1)
      });
    return { source: 'measured', mmPerDay, note, levelDropMmPerWeek: levelDrop, evaporationMmPerDay: result.evaporationMmPerDay };
  }
  if (leakage === 'yes') {
    return {
      source: 'reportedNotMeasured',
      mmPerDay: parameters.seepageMmPerDay,
      note: say('You report that the pond leaks, but leakage is not included without a level-drop reading, so the self-sufficiency shown is too high. Measure the level drop over a dry week to include it.')
    };
  }
  return {
    source: 'placeholder',
    mmPerDay: parameters.seepageMmPerDay,
    note: say('Seepage is not included, so self-sufficiency is optimistic.')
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

/** Questionnaire answer codes as words in the explanation ('yes' → 'ja'). */
const ANSWER_WORDS = {
  yes: 'yes', no: 'no', unknown: "don't know", none: 'none', probe: 'probe', sensors: 'sensors', meter: 'meter',
  software: 'software', manual: 'manual', good: 'good', fair: 'fair', poor: 'poor'
};
function answerWord(code) {
  if (code === null || code === undefined) return say('not given');
  return Object.hasOwn(ANSWER_WORDS, code) ? say(ANSWER_WORDS[code]) : String(code);
}

function systemCheck(answers, parameters) {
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
  const replacementAge = parameters?.systemReplacementAgeYears?.value;
  if ((age !== null && Number.isFinite(replacementAge) && age >= replacementAge) || answer(answers.condition) === 'poor') {
    flags.push('age');
  }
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
    explanation: say('System age: {age}; condition: {condition}; soil-moisture measurement: {moisture}; central control: {control}; daytime irrigation: {daytime}; water-use tracking: {tracking}; alternative source connection: {alternative}.', {
      age: age === null ? say('not given') : say('{years} years', { years: whole(age) }),
      condition: answerWord(answer(answers.condition)),
      moisture: answerWord(moisture),
      control: answerWord(centralControl),
      daytime: answerWord(daytime),
      tracking: answerWord(tracking),
      alternative: answerWord(altReady)
    }) + ` ${say('Condition does not change the model: DUbyCondition remains a placeholder and the model uses surfaces.*.DU.')}`
  });
}

function allowedCheck(answers) {
  const allowed = numeric(answers.allowed);
  const consumption = numeric(answers.consumption);
  if (consumption === null || (allowed === null && answers.allowed !== 'unlimited')) return check('allowed', 'Permitted extraction', 'notAssessed', {
    reason: say('Both permitted extraction and annual consumption are required.'),
    explanation: say('A fact comparison is not possible until the permitted amount and annual consumption are entered.')
  });
  if (answers.allowed === 'unlimited') return check('allowed', 'Permitted extraction', 'info', {
    value: { consumptionM3: consumption, allowedM3: null, gapM3: null },
    unit: 'm³ per year',
    explanation: say('Reported consumption is {use} m³; the course reports unlimited permitted extraction, so no permitted-volume exceedance is calculated.', { use: whole(consumption) })
  });
  const over = consumption > allowed;
  return check('allowed', 'Permitted extraction', 'info', {
    value: { consumptionM3: consumption, allowedM3: allowed, gapM3: consumption - allowed },
    unit: 'm³ per year',
    reference: { allowedM3: allowed },
    flags: over ? ['over'] : [],
    explanation: `${say('Reported consumption is {use} m³ against a permitted amount of {allowed} m³;', { use: whole(consumption), allowed: whole(allowed) })} ${over
      ? say('it exceeds the permitted amount by {excess} m³.', { excess: whole(consumption - allowed) })
      : say('it does not exceed the permitted amount.')}`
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
  return withLanguage(data.lang, () => runChecksInLanguage(answers, location, data, climate));
}

function runChecksInLanguage(answers, location, data, climate) {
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
      ? say('Climate data station {climate} does not match assigned station {station}.', { climate: climate.station, station: location.station })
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
    systemCheck(safeAnswers, data.parameters),
    allowedCheck(safeAnswers)
  ];
  return applyStationDistanceWarning(checks, location, data.parameters);
}

function applyStationDistanceWarning(checks, location, parameters) {
  const distanceKm = location?.stationDistanceKm;
  const thresholdKm = parameters.stationDistanceWarningKm.value;
  if (!Number.isFinite(distanceKm) || distanceKm <= thresholdKm) return checks;
  const reason = say('The nearest KNMI station is {distance} km away, beyond the {threshold} km warning distance; local rainfall may differ.', {
    distance: fixed(distanceKm, 1), threshold: whole(thresholdKm)
  });
  for (const item of checks) {
    if (!['totalUse', 'surfaceUse', 'drought', 'storage'].includes(item.id)) continue;
    item.estimated = true;
    item.estimatedReason = reason;
    item.explanation = `${item.explanation} ${reason}`;
  }
  return checks;
}
