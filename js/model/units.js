/**
 * Convert a water depth over an area to volume: mm × m² / 1000 = m³.
 * @param {number} depthMm Water depth in mm
 * @param {number} areaM2 Area in m²
 * @returns {number} Water volume in m³
 * @see parameters.json#surfaces
 */
export function mmToM3(depthMm, areaM2) {
  assertFinite(depthMm, 'depthMm');
  assertFinite(areaM2, 'areaM2');
  if (areaM2 < 0) throw new RangeError('areaM2 must be non-negative.');
  return depthMm * areaM2 / 1000;
}

/**
 * Convert a water volume to an equivalent depth: m³ × 1000 / m² = mm.
 * @param {number} volumeM3 Water volume in m³
 * @param {number} areaM2 Area in m²
 * @returns {number} Water depth in mm
 * @see parameters.json#surfaces
 */
export function m3ToMm(volumeM3, areaM2) {
  assertFinite(volumeM3, 'volumeM3');
  assertFinite(areaM2, 'areaM2');
  if (areaM2 <= 0) throw new RangeError('areaM2 must be greater than zero.');
  return volumeM3 * 1000 / areaM2;
}

/**
 * Calculate a linearly interpolated percentile of finite numeric observations.
 * @param {number[]} values Observations, in the same unit as the returned value
 * @param {number} fraction Percentile fraction in [0, 1]
 * @returns {number} Interpolated percentile in the observations' unit
 * @see parameters.json#season.percentileMethod
 */
export function percentile(values, fraction) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new RangeError('values must contain at least one observation.');
  }
  assertFinite(fraction, 'fraction');
  if (fraction < 0 || fraction > 1) throw new RangeError('fraction must be in [0, 1].');
  const sorted = values.map(value => {
    assertFinite(value, 'value');
    return value;
  }).sort((left, right) => left - right);
  const position = (sorted.length - 1) * fraction;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const interpolation = position - lowerIndex;
  return sorted[lowerIndex] + (sorted[upperIndex] - sorted[lowerIndex]) * interpolation;
}

/**
 * Round a finite value to a requested number of decimal places.
 * @param {number} value Value to round
 * @param {number} decimalPlaces Number of digits after the decimal point
 * @returns {number} Rounded value
 * @see parameters.json#surfaces
 */
export function roundTo(value, decimalPlaces) {
  assertFinite(value, 'value');
  if (!Number.isInteger(decimalPlaces) || decimalPlaces < 0) {
    throw new RangeError('decimalPlaces must be a non-negative integer.');
  }
  const scale = 10 ** decimalPlaces;
  return Math.round((value + Number.EPSILON) * scale) / scale;
}

/**
 * Round a depth for display to five decimal places without changing the model value.
 * @param {number} depthMm Depth in mm
 * @returns {number} Display-rounded depth in mm
 * @see parameters.json#surfaces
 */
export function roundMm(depthMm) {
  return roundTo(depthMm, 5);
}

/**
 * Round a volume for display to ten decimal places without changing the model value.
 * @param {number} volumeM3 Volume in m³
 * @returns {number} Display-rounded volume in m³
 * @see parameters.json#surfaces
 */
export function roundM3(volumeM3) {
  return roundTo(volumeM3, 10);
}

/**
 * Convert a fraction to percent and round it to a whole percentage point.
 * @param {number} fraction Fraction in [0, 1]
 * @returns {number} Whole-number percent
 * @see parameters.json#useBands
 */
export function roundPercent(fraction) {
  if (fraction < 0 || fraction > 1) throw new RangeError('fraction must be in [0, 1].');
  return roundTo(fraction * 100, 0);
}

function assertFinite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number.`);
  }
}
