import { bootLegacyApp } from './ui/pages/legacy.js';
import { loadData } from './data/loadData.js';
import { installGlobalErrorHandler } from './app/errorHandler.js';
import { RELEASE_DATE, RELEASE_VERSION } from './config.js';

installGlobalErrorHandler();
const releaseBanner = document.getElementById('releaseBanner');
const releaseBannerText = document.getElementById('releaseBannerText');
const dismissReleaseBanner = document.getElementById('dismissReleaseBanner');
releaseBannerText.textContent = `Free Drop – test version ${RELEASE_VERSION}, ${RELEASE_DATE}. Results are for testing and discussion, not for decisions.`;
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
  ({ data }) => bootLegacyApp(data),
  error => {
    console.error('Free Drop could not load its data.', error);
    const main = document.querySelector('main');
    if (!main) throw error;
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.textContent = 'Free Drop could not load its data. Check the data files and reload the page.';
    main.replaceChildren(message);
  }
);