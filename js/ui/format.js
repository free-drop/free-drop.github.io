/**
 * Display formats for every number Free Drop shows, one rule per quantity, so the
 * same kind of number always looks the same (en-GB, comma thousands separator).
 *   volume m³, depth mm, area m², percentage: whole numbers
 *   ratio: two decimals; distance km: one decimal
 *   parameter value: as stored, up to three decimals
 * Anything that is not a finite number is shown as 'not available'.
 */
const formatter = digits => new Intl.NumberFormat('en-GB', { maximumFractionDigits: digits });
const whole = formatter(0);
const oneDecimal = formatter(1);
const twoDecimals = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const upToThree = formatter(3);
const NOT_AVAILABLE = 'not available';

const make = format => value => Number.isFinite(value) ? format.format(value) : NOT_AVAILABLE;

/** Volume in m³, whole cubic metres. */
export const formatVolume = make(whole);
/** Irrigation or deficit depth in mm, whole millimetres. */
export const formatDepth = make(whole);
/** Area in m², whole square metres. */
export const formatArea = make(whole);
/** Percentage (0–100), whole percent. */
export const formatPercent = make(whole);
/** Ratio of use to need, two decimals. */
export const formatRatio = make(twoDecimals);
/** Distance in km, one decimal. */
export const formatDistance = make(oneDecimal);
/** A parameter value as stored, up to three decimals (e.g. 1.25 stays 1.25). */
export const formatValue = make(upToThree);
/** Daily rates in mm per day (seepage, evaporation): up to one decimal. */
export const formatRate = make(oneDecimal);
