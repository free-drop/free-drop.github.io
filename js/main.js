import { bootLegacyApp } from './ui/pages/legacy.js';
import { loadData } from './data/loadData.js';
import { installGlobalErrorHandler } from './app/errorHandler.js';
import { RELEASE_DATE, RELEASE_VERSION } from './config.js';
import { language, switchLanguage, t, translateStaticPage } from './ui/i18n.js';
import { localizeData } from './i18n/localizeData.js';

translateStaticPage();
document.title = t('Free Drop – Every drop should have a job.');
document.querySelectorAll('[data-lang]').forEach(button => {
  button.setAttribute('aria-pressed', String(button.dataset.lang === language()));
  button.addEventListener('click', () => switchLanguage(button.dataset.lang));
});

installGlobalErrorHandler();
const releaseBanner = document.getElementById('releaseBanner');
const releaseBannerText = document.getElementById('releaseBannerText');
const dismissReleaseBanner = document.getElementById('dismissReleaseBanner');
document.getElementById('releaseBannerShort').textContent = t('Test version – not for decisions');
releaseBannerText.textContent = t('Free Drop – test version {version}, {date}. Results are for testing and discussion, not for decisions.', { version: RELEASE_VERSION, date: RELEASE_DATE });
try {
  releaseBanner.hidden = globalThis.sessionStorage.getItem('freedrop.releaseBannerDismissed') === 'true';
} catch {
  releaseBanner.hidden = false;
}
dismissReleaseBanner.addEventListener('click', () => {
  releaseBanner.hidden = true;
  try {
    globalThis.sessionStorage.setItem('freedrop.releaseBannerDismissed', 'true');
  } catch {
    releaseBanner.hidden = true;
  }
});

loadData().then(
  ({ data }) => bootLegacyApp(localizeData(data, language())),
  error => {
    console.error('Free Drop could not load its data.', error);
    const main = document.querySelector('main');
    if (!main) throw error;
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.textContent = t('Free Drop could not load its data. Check the data files and reload the page.');
    main.replaceChildren(message);
  }
);