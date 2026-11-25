import { bootLegacyApp } from './ui/pages/legacy.js';
import { loadData } from './data/loadData.js';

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