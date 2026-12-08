import { expandClimate } from './climateFormat.js';

const DATA_FILES = [
  'meta',
  'parameters',
  'soils',
  'postcodes',
  'stations',
  'waterschappen',
  'coastline',
  'questions',
  'solutions',
  'sources',
  'weights'
];

export let placeholderParameters = [];
const climateCache = new Map();

function assertObject(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${label} must be a JSON object.`);
  }
}

function assertArray(value, label) {
  if (!Array.isArray(value)) throw new TypeError(`${label} must be a JSON array.`);
}

function assertMeta(data, name) {
  assertObject(data, `data/${name}.json`);
  assertObject(data._meta, `data/${name}.json _meta`);
  if (typeof data._meta.version !== 'string' || !Array.isArray(data._meta.sources)) {
    throw new TypeError(`data/${name}.json _meta must include version and sources.`);
  }
}

function collectParameters(value, path, output) {
  if (value === null || typeof value !== 'object') return;
  if (!Array.isArray(value) && Object.hasOwn(value, 'value') && Object.hasOwn(value, 'status')) {
    const label = path;
    if (
      typeof value.value !== 'number' ||
      !Number.isFinite(value.value) ||
      typeof value.unit !== 'string' ||
      typeof value.low !== 'number' ||
      !Number.isFinite(value.low) ||
      typeof value.high !== 'number' ||
      !Number.isFinite(value.high) ||
      value.low > value.high ||
      value.value < value.low ||
      value.value > value.high ||
      !(value.source === null || typeof value.source === 'string') ||
      !['sourced', 'placeholder', 'assumption'].includes(value.status) ||
      typeof value.note !== 'string'
    ) {
      throw new TypeError(`Invalid parameter object at data/parameters.json#${path}.`);
    }
    if (value.status === 'placeholder' && (value.source !== null || !value.note.includes('TODO(team): source needed'))) {
      throw new TypeError(`Placeholder at data/parameters.json#${path} needs a null source and a TODO note.`);
    }
    if (value.status === 'placeholder') output.push({ path: label, ...value });
    return;
  }

  for (const [key, nested] of Object.entries(value)) {
    if (key !== '_meta') collectParameters(nested, path ? `${path}.${key}` : key, output);
  }
}

function validateData(data) {
  for (const name of DATA_FILES) assertMeta(data[name], name);

  assertObject(data.meta.sources, 'data/meta.json sources');
  for (const [key, source] of Object.entries(data.meta.sources)) {
    assertObject(source, `data/meta.json sources.${key}`);
    for (const field of ['title', 'author', 'url', 'accessed']) {
      if (typeof source[field] !== 'string') {
        throw new TypeError(`data/meta.json sources.${key}.${field} must be a string.`);
      }
    }
    if (typeof source.year !== 'number') {
      throw new TypeError(`data/meta.json sources.${key}.year must be a number.`);
    }
  }
  if (typeof data.meta.version !== 'string' || !(data.meta.built === null || typeof data.meta.built === 'string')) {
    throw new TypeError('data/meta.json must include a version and nullable built date.');
  }
  assertObject(data.parameters.surfaces, 'data/parameters.json surfaces');
  assertObject(data.parameters.sandRootzone, 'data/parameters.json sandRootzone');
  assertObject(data.parameters.season, 'data/parameters.json season');
  assertArray(data.parameters.season.irrigationMonths, 'data/parameters.json season.irrigationMonths');
  if (
    data.parameters.season.startDate !== '04-01' ||
    data.parameters.season.endDate !== '10-31' ||
    data.parameters.season.droughtStartDate !== '04-01' ||
    data.parameters.season.droughtEndDate !== '09-30' ||
    data.parameters.season.resetDate !== data.parameters.season.startDate ||
    data.parameters.season.irrigationMonths.join(',') !== '4,5,6,7,8,9,10' ||
    data.parameters.season.initialDepletionMm?.value !== 0 ||
    data.parameters.season.cropFactorTemporalResolution !== 'constant' ||
    data.parameters.season.percentileMethod !== 'linear interpolation'
  ) {
    throw new TypeError('data/parameters.json season does not match the Phase 3 model conventions.');
  }
  assertObject(data.parameters.soilWaterReference, 'data/parameters.json soilWaterReference');
  if (
    data.parameters.soilWaterReference.fieldCapacityPF?.value !== 2 ||
    data.parameters.soilWaterReference.wiltingPointPF?.value !== 4.2
  ) {
    throw new TypeError('data/parameters.json soilWaterReference must use field capacity pF 2.0 and wilting point pF 4.2.');
  }
  for (const surface of ['greens', 'tees', 'fairways', 'other']) {
    assertObject(data.parameters.surfaces[surface], `data/parameters.json surfaces.${surface}`);
  }
  assertObject(data.soils.units, 'data/soils.json units');
  assertObject(data.soils.questionnaireMap, 'data/soils.json questionnaireMap');
  for (const [option, unit] of Object.entries(data.soils.questionnaireMap)) {
    if (unit !== null && !Object.hasOwn(data.soils.units, unit)) {
      throw new TypeError(`data/soils.json questionnaireMap.${option} refers to unknown soil unit "${unit}".`);
    }
  }
  assertObject(data.postcodes.pc4, 'data/postcodes.json pc4');
  assertArray(data.waterschappen.regions, 'data/waterschappen.json regions');
  data.waterschappen.regions.forEach((region, index) => {
    assertObject(region, `data/waterschappen.json regions[${index}]`);
    if (
      typeof region.name !== 'string' ||
      typeof region.i !== 'number' ||
      typeof region.hh !== 'boolean' ||
      typeof region.drought !== 'string' ||
      !Array.isArray(region.boundary)
    ) {
      throw new TypeError(`Invalid region at data/waterschappen.json regions[${index}].`);
    }
  });
  for (const [pc4, postcode] of Object.entries(data.postcodes.pc4)) {
    assertObject(postcode, `data/postcodes.json pc4.${pc4}`);
    if (
      typeof postcode.lat !== 'number' ||
      !Number.isFinite(postcode.lat) ||
      typeof postcode.lon !== 'number' ||
      !Number.isFinite(postcode.lon) ||
      typeof postcode.waterschap !== 'number' ||
      postcode.stationDistanceKm !== undefined &&
        (typeof postcode.stationDistanceKm !== 'number' || !Number.isFinite(postcode.stationDistanceKm)) ||
      ![null, undefined].includes(postcode.station) && typeof postcode.station !== 'string' ||
      ![null, undefined].includes(postcode.soilUnit) && typeof postcode.soilUnit !== 'string' ||
      ![null, undefined].includes(postcode.soilSource) && typeof postcode.soilSource !== 'string' ||
      ![null, undefined].includes(postcode.soilCheckedOn) && typeof postcode.soilCheckedOn !== 'string' ||
      ![null, undefined].includes(postcode.gt) && typeof postcode.gt !== 'string'
    ) {
      throw new TypeError(`Invalid postcode record at data/postcodes.json pc4.${pc4}.`);
    }
  }
  assertArray(data.coastline.land, 'data/coastline.json land');
  assertObject(data.stations.stations, 'data/stations.json stations');
  for (const [station, details] of Object.entries(data.stations.stations)) {
    assertObject(details, `data/stations.json stations.${station}`);
    if (
      typeof details.name !== 'string' ||
      typeof details.lat !== 'number' ||
      !Number.isFinite(details.lat) ||
      typeof details.lon !== 'number' ||
      !Number.isFinite(details.lon)
    ) {
      throw new TypeError(`Invalid station metadata at data/stations.json stations.${station}.`);
    }
  }
  assertArray(data.questions.questions, 'data/questions.json questions');
  data.questions.questions.forEach((question, index) => {
    assertObject(question, `data/questions.json questions[${index}]`);
    if (
      typeof question.id !== 'string' ||
      typeof question.chapter !== 'string' ||
      typeof question.text !== 'string' ||
      typeof question.hint !== 'string' ||
      !['num', 'split', 'areas', 'yn', 'yni', 'choice', 'text'].includes(question.type) ||
      typeof question.unit !== 'string' ||
      !Array.isArray(question.options) ||
      question.required !== false
    ) {
      throw new TypeError(`Invalid question object at data/questions.json questions[${index}].`);
    }
    if (question.link !== undefined && (typeof question.link?.href !== 'string' || !question.link.href.startsWith('https://') || typeof question.link.label !== 'string')) {
      throw new TypeError(`Question link at data/questions.json questions[${index}] needs an https href and a label.`);
    }
  });
  assertArray(data.solutions.solutions, 'data/solutions.json solutions');
  data.solutions.solutions.forEach((solution, index) => {
    assertObject(solution, `data/solutions.json solutions[${index}]`);
    if (
      typeof solution.id !== 'string' ||
      !['use', 'source'].includes(solution.stream) ||
      typeof solution.title !== 'string' ||
      !['complete', 'incomplete'].includes(solution.status) ||
      !(solution.costClass === undefined || [1, 2, 3, 4].includes(solution.costClass))
    ) {
      throw new TypeError(`Invalid solution object at data/solutions.json solutions[${index}].`);
    }
  });
  assertObject(data.sources.sources, 'data/sources.json sources');
  for (const [sourceKey, source] of Object.entries(data.sources.sources)) {
    assertObject(source, `data/sources.json sources.${sourceKey}`);
    assertObject(source.scores, `data/sources.json sources.${sourceKey}.scores`);
    for (const [criterion, score] of Object.entries(source.scores)) {
      assertObject(score, `data/sources.json sources.${sourceKey}.scores.${criterion}`);
      if (
        typeof score.value !== 'number' ||
        !Number.isFinite(score.value) ||
        score.value < 0 ||
        score.value > 1 ||
        typeof score.basis !== 'string' ||
        !['placeholder', 'sourced'].includes(score.status)
      ) {
        throw new TypeError(`Invalid source score at data/sources.json sources.${sourceKey}.scores.${criterion}.`);
      }
    }
  }
  assertObject(data.weights.mcda, 'data/weights.json mcda');
  assertObject(data.weights.mcda.criteria, 'data/weights.json mcda.criteria');
  for (const [criterion, entry] of Object.entries(data.weights.mcda.criteria)) {
    assertObject(entry, `data/weights.json mcda.criteria.${criterion}`);
    if (typeof entry.label !== 'string') {
      throw new TypeError(`data/weights.json mcda.criteria.${criterion} needs a label.`);
    }
  }
  assertObject(data.weights.suggestions, 'data/weights.json suggestions');
  for (const [solutionId, flags] of Object.entries(data.weights.suggestions)) {
    assertObject(flags, `data/weights.json suggestions.${solutionId}`);
    for (const [flag, entry] of Object.entries(flags)) {
      assertObject(entry, `data/weights.json suggestions.${solutionId}.${flag}`);
      if (
        !(entry.weight === null || (
          typeof entry.weight === 'number' &&
          entry.weight >= 0 &&
          entry.weight <= 3
        )) ||
        typeof entry.rationale !== 'string'
      ) {
        throw new TypeError(`Invalid suggestion weight at data/weights.json suggestions.${solutionId}.${flag}.`);
      }
    }
  }

  const placeholders = [];
  collectParameters(data.parameters, 'parameters', placeholders);
  collectParameters(data.weights.mcda, 'weights.mcda', placeholders);

  const sourceKeys = new Set(Object.keys(data.meta.sources));
  for (const name of DATA_FILES) {
    for (const source of data[name]._meta.sources) {
      if (!sourceKeys.has(source)) {
        throw new TypeError(`Unknown source key "${source}" in data/${name}.json _meta.`);
      }
    }
  }
  collectParameterSources(data.parameters, sourceKeys, 'parameters');
  collectParameterSources(data.weights.mcda, sourceKeys, 'weights.mcda');
  placeholderParameters = placeholders;
  return placeholders;
}

function collectParameterSources(value, sourceKeys, path) {
  if (value === null || typeof value !== 'object') return;
  if (!Array.isArray(value) && Object.hasOwn(value, 'value') && Object.hasOwn(value, 'source')) {
    if (value.source !== null && !sourceKeys.has(value.source)) {
      throw new TypeError(`Unknown source key "${value.source}" at data/${path}.`);
    }
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (key !== '_meta') collectParameterSources(nested, sourceKeys, `${path}.${key}`);
  }
}

/**
 * Fetch and validate all static JSON datasets, collecting placeholder parameters.
 * @returns {Promise<{data: object, placeholders: Array<object>}>}
 */
export async function loadData() {
  const entries = await Promise.all(DATA_FILES.map(async name => {
    const response = await fetch(`data/${name}.json`);
    if (!response.ok) {
      throw new Error(`Could not load data/${name}.json: HTTP ${response.status}.`);
    }
    return [name, await response.json()];
  }));
  const data = Object.fromEntries(entries);
  const placeholders = validateData(data);
  return { data, placeholders };
}

/**
 * Fetch and cache validated daily climate data for a KNMI station.
 * @param {string|number} station KNMI station identifier
 * @returns {Promise<object>} Station climate JSON
 */
export function loadClimate(station, season = null) {
  const key = String(station);
  if (!/^\d+$/.test(key)) return Promise.reject(new TypeError('A numeric KNMI station is required to load climate data.'));
  if (!climateCache.has(key)) {
    const request = fetch(`data/climate/${key}.json`).then(async response => {
      if (!response.ok) throw new Error(`Could not load data/climate/${key}.json: HTTP ${response.status}.`);
      const climate = await response.json();
      return expandClimate(climate, { station: key, season });
    }).catch(error => {
      climateCache.delete(key);
      throw error;
    });
    climateCache.set(key, request);
  }
  return climateCache.get(key);
}