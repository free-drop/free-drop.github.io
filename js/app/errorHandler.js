import { t } from '../ui/i18n.js';

export function installGlobalErrorHandler({
  windowTarget = globalThis.window,
  documentTarget = globalThis.document,
  consoleTarget = globalThis.console
} = {}) {
  const showError = error => {
    consoleTarget.error('Free Drop encountered an unexpected error.', error);
    const host = documentTarget.querySelector('main') || documentTarget.body;
    if (!host) return;

    let message = documentTarget.getElementById('global-error-alert');
    if (!message) {
      message = documentTarget.createElement('p');
      message.id = 'global-error-alert';
      message.className = 'global-error';
      message.setAttribute('role', 'alert');
      host.prepend(message);
    }
    message.textContent = t('Something went wrong; your answers are saved. Reload the page or contact the project team.');
  };

  windowTarget.addEventListener('error', event => {
    event.preventDefault();
    showError(event.error || event.message);
  });
  windowTarget.addEventListener('unhandledrejection', event => {
    event.preventDefault();
    showError(event.reason);
  });
}
