const STORAGE_KEY = 'freedrop.v1';
const SCHEMA_VERSION = 1;

function emptyState() {
  return { schemaVersion: SCHEMA_VERSION, region: null, answers: {} };
}

export let stateNotice = null;

function availableStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Load and validate saved application state.
 * @returns {{schemaVersion: number, region: object|null, answers: object}}
 */
export function load(storage = availableStorage()) {
  stateNotice = null;
  if (!storage) {
    stateNotice = 'Browser storage is unavailable; saved answers could not be restored.';
    return emptyState();
  }

  let saved;
  try {
    saved = storage.getItem(STORAGE_KEY);
  } catch {
    stateNotice = 'Browser storage is unavailable; saved answers could not be restored.';
    return emptyState();
  }
  if (saved === null) return emptyState();

  try {
    const parsed = JSON.parse(saved);
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      parsed.schemaVersion !== SCHEMA_VERSION ||
      (parsed.region !== null && (typeof parsed.region !== 'object' || Array.isArray(parsed.region))) ||
      parsed.answers === null ||
      typeof parsed.answers !== 'object' ||
      Array.isArray(parsed.answers)
    ) {
      throw new TypeError(`Saved Free Drop data is not valid for schema ${SCHEMA_VERSION}.`);
    }

    return {
      schemaVersion: SCHEMA_VERSION,
      region: parsed.region,
      answers: parsed.answers
    };
  } catch {
    try {
      storage.removeItem(STORAGE_KEY);
      stateNotice = 'Saved answers were unreadable and have been cleared. Please start again.';
    } catch {
      stateNotice = 'Saved answers were unreadable and could not be cleared. Please clear this site’s browser data and reload.';
    }
    return emptyState();
  }
}

export const state = load();

/**
 * Persist the current application state in localStorage.
 * @param {{schemaVersion?: number, region: object|null, answers: object}} nextState
 * @returns {void}
 */
export function save(nextState = state) {
  const snapshot = {
    schemaVersion: SCHEMA_VERSION,
    region: nextState.region ?? null,
    answers: nextState.answers ?? {}
  };
  const storage = availableStorage();
  if (!storage) throw new Error('Browser storage is unavailable; Free Drop could not save your answers.');
  storage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  Object.assign(state, snapshot);
}

/**
 * Remove saved answers and reset the in-memory state.
 * @returns {void}
 */
export function clear() {
  const storage = availableStorage();
  if (!storage) throw new Error('Browser storage is unavailable; Free Drop could not clear your answers.');
  storage.removeItem(STORAGE_KEY);
  Object.assign(state, emptyState());
}

/**
 * Export a formatted JSON snapshot of the application state.
 * @returns {string}
 */
export function exportJSON() {
  return JSON.stringify({
    schemaVersion: SCHEMA_VERSION,
    region: state.region,
    answers: state.answers
  }, null, 2);
}

/**
 * Validate and load a JSON snapshot into application state.
 * @param {string} json
 * @returns {{schemaVersion: number, region: object|null, answers: object}}
 */
export function importJSON(json) {
  const parsed = JSON.parse(json);
  if (
    parsed === null ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    parsed.schemaVersion !== SCHEMA_VERSION ||
    (parsed.region !== null && typeof parsed.region !== 'object') ||
    parsed.answers === null ||
    typeof parsed.answers !== 'object' ||
    Array.isArray(parsed.answers)
  ) {
    throw new TypeError(`Imported Free Drop data must use schema ${SCHEMA_VERSION}.`);
  }

  const snapshot = {
    schemaVersion: SCHEMA_VERSION,
    region: parsed.region,
    answers: parsed.answers
  };
  Object.assign(state, snapshot);
  save();
  return state;
}