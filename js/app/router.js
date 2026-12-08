import { t } from '../ui/i18n.js';
import { RELEASE_VERSION, TEAM_EMAIL } from '../config.js';

/**
 * Create the prototype-compatible page router.
 * @param {object} appState Shared application state
 * @returns {object} Router with register, go, next and renderNav methods
 */
export function createRouter(appState) {
  return {
    state: appState,
    steps: [],
    current: null,

    register(definition) {
      let element = document.querySelector(`[data-step="${definition.id}"]`);
      if (!element) {
        element = document.createElement('section');
        element.className = 'step';
        element.dataset.step = definition.id;
        element.dataset.label = definition.label;
        element.hidden = true;
        element.innerHTML = definition.html ||
          `<div class="wrap placeholder"><h2>${definition.label}</h2></div>`;
        document.getElementById('app').appendChild(element);
      }

      this.steps.push({
        id: definition.id,
        label: definition.label,
        el: element,
        onEnter: definition.onEnter,
        intro: Boolean(definition.intro)
      });
      this.renderNav();
    },

    go(id) {
      const previous = this.current;
      this.steps.forEach(step => {
        step.el.hidden = step.id !== id;
      });
      this.current = id;
      this.renderNav();
      window.scrollTo({ top: 0 });

      const step = this.steps.find(item => item.id === id);
      const feedbackLink = document.getElementById('feedbackLink');
      if (feedbackLink) {
        const pageName = step?.label ?? 'Introduction';
        feedbackLink.href = `mailto:${encodeURIComponent(TEAM_EMAIL)}?subject=${encodeURIComponent(`Free Drop ${RELEASE_VERSION} feedback – ${pageName}`)}`;
      }
      if (step?.onEnter) step.onEnter(this.state);
      if (previous && step) {
        const heading = step.el.querySelector('h1, h2');
        if (heading) {
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
        }
      }
    },

    next() {
      const index = this.steps.findIndex(step => step.id === this.current);
      return this.steps[index + 1];
    },

    renderNav() {
      const dots = document.getElementById('dots');
      dots.replaceChildren();
      // One dot per numbered step; the introduction has no number and no dot (the
      // Free Drop mark goes back to it), so the dots always match "Step n of N".
      this.steps.filter(step => !step.intro).forEach((step, index) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.setAttribute('aria-label', t('Step {n}: {label}', { n: index + 1, label: step.label }));
        if (step.id === this.current) button.setAttribute('aria-current', 'step');
        button.addEventListener('click', () => {
          if (this.state.region || index === 0) this.go(step.id);
        });
        item.appendChild(button);
        dots.appendChild(item);
      });

      const current = this.steps.find(step => step.id === this.current);
      const counted = this.steps.filter(step => !step.intro);
      document.getElementById('stepLabel').textContent = !current
        ? ''
        : current.intro
          ? current.label
          : t('Step {n} of {total}', { n: counted.indexOf(current) + 1, total: counted.length });
    }
  };
}