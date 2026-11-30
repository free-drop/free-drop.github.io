import { formatNumber } from '../i18n/translate.js';
import { language } from './i18n.js';

/**
 * Display formats for every number Free Drop shows, one rule per quantity, so the
 * same kind of number always looks the same. Separators follow the UI language:
 * English 47,732 and 1.25; Dutch 47.732 and 1,25.
 *   volume m³, depth mm, area m², percentage: whole numbers
 *   ratio: two decimals; distance km and rates mm/day: up to one decimal
 *   parameter value: as stored, up to three decimals
 * Anything that is not a finite number is shown as 'not available' (translated).
 */
const make = (maximum, minimum = 0) => value => formatNumber(language(), value, maximum, minimum);

/** Volume in m³, whole cubic metres. */
export const formatVolume = make(0);
/** Irrigation or deficit depth in mm, whole millimetres. */
export const formatDepth = make(0);
/** Area in m², whole square metres. */
export const formatArea = make(0);
/** Percentage (0–100), whole percent. */
export const formatPercent = make(0);
/** Ratio of use to need, two decimals. */
export const formatRatio = make(2, 2);
/** Distance in km, one decimal. */
export const formatDistance = make(1);
/** A parameter value as stored, up to three decimals (e.g. 1.25 stays 1.25). */
export const formatValue = make(3);
/** Daily rates in mm per day (seepage, evaporation): up to one decimal. */
export const formatRate = make(1);
