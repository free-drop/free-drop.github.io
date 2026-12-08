/**
 * Screen the alternative water sources for one course.
 *
 * Not a ranking: it needs no agreed weights. For each source it gives the five things a course
 * must know before talking to the water board or WaterBank (availability in dry months, permit,
 * quality, infrastructure, cost), from data/sources.json, plus what the course's own answers and
 * checks add. Each source gets one next step:
 *   inUse        the course already uses it (share > 0)
 *   explore      worth exploring with the water board or WaterBank
 *   needsWork    possible, but something must be built or connected first
 *   notAdvised   not a sustainable alternative
 *
 * @param {object} sourceData data/sources.json
 * @param {object} answers Questionnaire answers
 * @param {object[]} checks Output of runChecks()
 * @returns {{volume: object, rows: object[]}}
 */

/** Questionnaire answer keys (English labels) per source id. */
export const SOURCE_ANSWER_KEYS = {
  groundwater: 'Groundwater',
  surfaceWater: 'Surface water',
  drinkingWater: 'Drinking water',
  treatedEffluent: 'Treated effluent',
  industrialResidualWater: 'Industrial residual water',
  rainwaterRunoff: 'Rainwater or runoff harvesting',
  storedWater: 'Stored water (pond or underground)'
};

/** Sources that come from outside the course and need a connection to the irrigation system. */
const EXTERNAL = new Set(['surfaceWater', 'treatedEffluent', 'industrialResidualWater']);

const NOTE_NO_CONNECTION = 'Your system cannot take another source yet, so a connection to the storage or pumps is needed first.';
const NOTE_NO_STORAGE = 'The course has no storage, so collected water cannot be kept for the summer.';
const NOTE_POND_COVERS = 'Your storage covers {pct}% of a 1-in-10 dry year.';
const NOTE_OVER_PERMIT = 'Your use is above your permitted volume.';
const NOTE_SHARE = 'Share of your supply now: {share}%.';

function answer(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value.answer ?? null : value ?? null;
}

function numberOrNull(value) {
  const number = Number(value);
  return value === null || value === undefined || value === '' || !Number.isFinite(number) ? null : number;
}

/**
 * @param {object} sourceData data/sources.json
 * @param {object} answers Questionnaire answers
 * @param {object[]} checks runChecks() output
 * @param {Function} say Translation function for notes (text, values) → string
 */
export function screenSources(sourceData, answers = {}, checks = [], say = (text, values = {}) => (
  text.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match))
)) {
  const byId = Object.fromEntries(checks.map(item => [item.id, item]));
  const shares = answers.sources && typeof answers.sources === 'object' ? answers.sources : {};
  const hasStorage = answer(answers.buffers) === 'yes';
  const cannotConnect = answer(answers.altReady) === 'no';
  const overPermit = (byId.allowed?.flags ?? []).includes('over');
  const storage = byId.storage?.status === 'info' ? byId.storage.value : null;
  const total = byId.totalUse?.reference ?? null;
  const volume = {
    needP90M3: Number.isFinite(total?.P90M3) ? total.P90M3 : null,
    storageShortfallP90M3: Number.isFinite(storage?.P90?.externalShortfallM3) ? storage.P90.externalShortfallM3 : null,
    storageCoversP90Pct: Number.isFinite(storage?.P90?.selfSufficiencyPct) ? storage.P90.selfSufficiencyPct : null
  };
  const rows = Object.entries(sourceData?.sources ?? {}).map(([id, source]) => {
    const share = numberOrNull(shares[SOURCE_ANSWER_KEYS[id]]);
    const inUse = share !== null && share > 0;
    const notes = [];
    if (inUse) notes.push(say(NOTE_SHARE, { share: Math.round(share) }));
    let step;
    if (inUse) step = 'inUse';
    else if (source.screening?.sustainable === false) step = 'notAdvised';
    else if (EXTERNAL.has(id) && cannotConnect) step = 'needsWork';
    else if (id === 'rainwaterRunoff' && !hasStorage) step = 'needsWork';
    else if (id === 'storedWater' && !hasStorage) step = 'needsWork';
    else step = 'explore';
    if (EXTERNAL.has(id) && cannotConnect && !inUse) notes.push(say(NOTE_NO_CONNECTION));
    if ((id === 'rainwaterRunoff' || id === 'storedWater') && !hasStorage) notes.push(say(NOTE_NO_STORAGE));
    if ((id === 'storedWater' || id === 'rainwaterRunoff') && hasStorage && volume.storageCoversP90Pct !== null) {
      notes.push(say(NOTE_POND_COVERS, { pct: Math.round(volume.storageCoversP90Pct) }));
    }
    if (id === 'groundwater' && overPermit) notes.push(say(NOTE_OVER_PERMIT));
    return {
      id,
      label: source.label ?? id,
      step,
      share,
      screening: source.screening ?? null,
      notes
    };
  });
  const order = { inUse: 0, explore: 1, needsWork: 2, notAdvised: 3 };
  rows.sort((left, right) => order[left.step] - order[right.step]);
  return { volume, rows };
}
