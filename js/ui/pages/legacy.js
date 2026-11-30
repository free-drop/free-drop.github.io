import { createRouter } from '../../app/router.js';
import { save, state, stateNotice } from '../../app/state.js';
import { setupHome } from './home.js';
import { setupLocation } from './location.js';
import { setupQuestionnaire } from './questionnaire.js';
import { setupReport } from './report.js';
import { $, createWeather } from './shared.js';
import { t } from '../i18n.js';
import { setupSuggestions } from './suggestions.js';
import { EXAMPLE_POSTCODE, exampleAnswers } from '../../data/exampleCourse.js';

/**
 * Boot the app: create the router, wire each page module and register the steps.
 * Phase 10.4 split the former single-file prototype script into js/ui/pages/*.js without
 * behaviour changes; the function keeps its old name so main.js is unchanged.
 * @param {object} data Validated datasets from loadData()
 */
export function bootLegacyApp(data){

/* ---------- Programme shell: add pages by calling WW.register ---------- */
const WW = createRouter(state);
if(stateNotice){
  const notice = document.createElement('p');
  notice.className = 'state-notice';
  notice.setAttribute('role', 'status');
  notice.textContent = t(stateNotice);
  document.querySelector('#app')?.prepend(notice);
}

const weather = createWeather(data);
const context = { data, WW, weather };
const { placePostcode } = setupLocation(context);
const { quizEnter, renderReviewPage, loadAnswers } = setupQuestionnaire(context);
const renderReport = setupReport(context);
const renderSuggestions = setupSuggestions(context);

/* ---------- Register pages ---------- */
WW.register({ id:'home', label:t('Introduction'), intro:true });
WW.register({ id:'location', label:t('Location') });
WW.register({ id:'quiz', label:t('Your course'), onEnter:quizEnter });
WW.register({ id:'review', label:t('Review your answers'), onEnter:renderReviewPage });
WW.register({ id:'report', label:t('Situation report'), onEnter:renderReport });
WW.register({ id:'suggest', label:t('Suggestions'), onEnter:renderSuggestions });
WW.go('home');
$('start').addEventListener('click',()=>WW.go('location'));
$('toHome').addEventListener('click',()=>WW.go('home'));

setupHome();

// "Try an example course": a made-up course near Enschede, straight to its report.
$('tryExample')?.addEventListener('click', () => {
  if (!placePostcode(EXAMPLE_POSTCODE.pc4, EXAMPLE_POSTCODE.shown)) return;
  WW.state.region = { ...WW.state.region, example: true };
  loadAnswers(exampleAnswers());
  save();
  WW.go('report');
});

/* To add a page later:
   1. WW.register({ id:'soil', label:'Soil and turf', html:'<div class="wrap">…</div>', onEnter:(state)=>{ … state.region … } });
   2. The progress dots and the Continue button pick it up automatically. */
}
