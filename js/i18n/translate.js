import { NL } from './nl.js';

/**
 * Language support shared by the model and the UI. Pure: no DOM, no storage.
 * English text is the key; js/i18n/nl.js holds the Dutch text for each key.
 * Placeholders are written {name} and filled from vars. A missing Dutch entry falls back to English
 * (tests/i18n.test.js fails the build when any key is missing).
 */
export const LANGUAGES = ['nl', 'en'];
export const DEFAULT_LANGUAGE = 'nl';
const DICTIONARIES = { nl: NL };

/**
 * Translate one English text into the given language and fill its {placeholders}.
 * @param {string} lang 'nl' or 'en'
 * @param {string} text English source text, used as the key
 * @param {Record<string, string|number>} [vars] Placeholder values, already formatted
 * @returns {string} Text in the requested language
 */
export function translate(lang, text, vars) {
  const template = DICTIONARIES[lang]?.[text] ?? text;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key) => (Object.hasOwn(vars, key) ? String(vars[key]) : match));
}

/** Intl locale for number and date formatting in a language. */
export function localeFor(lang) {
  return lang === 'nl' ? 'nl-NL' : 'en-GB';
}

/** Number formatter for a language, e.g. formatNumber('nl', 47732) → '47.732'. */
export function formatNumber(lang, value, maximumFractionDigits = 0, minimumFractionDigits = 0) {
  if (!Number.isFinite(value)) return translate(lang, 'not available');
  return new Intl.NumberFormat(localeFor(lang), { maximumFractionDigits, minimumFractionDigits }).format(value);
}
