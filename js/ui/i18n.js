import { DEFAULT_LANGUAGE, LANGUAGES, translate } from '../i18n/translate.js';

/**
 * UI language: Dutch by default, English on request; the choice is kept in this browser.
 * In Node (tests) there is no document, so the UI language is English unless setLanguage() is called.
 */
const STORAGE_KEY = 'freedrop.lang';

function detectLanguage() {
  if (typeof document === 'undefined') return 'en';
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (LANGUAGES.includes(saved)) return saved;
  } catch {
    // Storage can be blocked; fall back to the default.
  }
  return DEFAULT_LANGUAGE;
}

let current = detectLanguage();

/** Current UI language code. */
export const language = () => current;

/** Set the language without reloading (tests and boot). */
export function setLanguage(lang) {
  if (LANGUAGES.includes(lang)) current = lang;
}

/** Translate a UI text: t('Start the tool'), t('Step {n} of {total}', { n, total }). */
export const t = (text, vars) => translate(current, text, vars);

/** Save the choice and reload, so every page is drawn again in the new language. */
export function switchLanguage(lang) {
  if (!LANGUAGES.includes(lang) || lang === current) return;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, lang);
  } catch {
    // Without storage the switch lasts for this page view only.
  }
  globalThis.location?.reload();
}

const normalise = text => text.replace(/\s+/g, ' ').trim();

/**
 * Translate the static page: [data-i18n] replaces the element's content (its English HTML is the key);
 * [data-i18n-attr="aria-label,placeholder"] translates those attributes.
 * @param {ParentNode} root Usually document
 */
export function translateStaticPage(root = document) {
  document.documentElement.lang = current;
  if (current === 'en') return;
  root.querySelectorAll('[data-i18n]').forEach(element => {
    element.innerHTML = t(normalise(element.innerHTML));
  });
  root.querySelectorAll('[data-i18n-attr]').forEach(element => {
    element.dataset.i18nAttr.split(',').map(name => name.trim()).forEach(name => {
      const value = element.getAttribute(name);
      if (value) element.setAttribute(name, t(normalise(value)));
    });
  });
}
