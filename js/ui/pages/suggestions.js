import { runChecks } from '../../model/checks.js';
import { buildSuggestionPlan } from '../../model/suggestions.js';
import { rankSources } from '../../model/sources.js';
import { screenSources } from '../../model/screening.js';
import { $, escapeHtml, formatDistance, formatValue } from './shared.js';
import { language, t } from '../i18n.js';

/**
 * Step 5 · Suggestions, NGF-guide chapters, water-source ranking and the solution database.
 * @param {{data: object, WW: object, weather: object}} context Datasets, router and shared climate loader
 * @returns {Function} renderSuggestions(state), the page entry handler
 */
export function setupSuggestions({ data, WW, weather }) {
const solutions = data.solutions.solutions;
const weights = data.weights;
const { loadWeatherSnapshot } = weather;

const SOL = solutions;

/* ---------- Step 5 · Suggestions ---------- */
const NGF = weights.ngfGuideUrl;
const CH = weights.suggestionChapters;
const FLAGTXT = weights.suggestionFlagLabels;
const host = u => { try { return new URL(u).hostname.replace(/^www\./,''); } catch(e){ return t('link'); } };
const chapterTitle = n => language() === 'nl' ? CH[n].nl : CH[n].en;
const ngfLink = n => `<a href="${NGF}/${n}" target="_blank" rel="noopener">${escapeHtml(t('chapter {n}, {title}', { n, title: chapterTitle(n) }))}</a>`;
function solBody(x){
  const row=(k,v)=>`<div><dt>${k}</dt><dd>${v||`<span class="na">${t('Not filled in yet')}</span>`}</dd></div>`;
  return `<dl class="sd">${row(t('Benefit'),x.benefit)}${row(t('Challenge'),x.challenge)}${row(t('Costs'),x.cost)}</dl>`
    +(x.ex.length?`<h6>${t('Examples')}</h6><ul class="ex">${x.ex.map(([t,l])=>`<li>${t}${l.map(u=>`<a href="${u}" target="_blank" rel="noopener">${host(u)}</a>`).join('')}</li>`).join('')}</ul>`:'')
    +`<p class="ngfl">${t('NGF guide')}: ${x.ngf.map(ngfLink).join(', ')}</p>`;
}
const streamName = x => x.stream==='use' ? t('Reduce water usage') : t('Change water source');
async function renderSuggestions(st){
  const answers=st.answers||{}, region=st.region||{};
  let climate=null;
  let climateSnapshot=null;
  let climateError=null;
  if(region.station){
    try{ climateSnapshot=await loadWeatherSnapshot(region.station); climate=climateSnapshot.data; }
    catch(error){ climateError=error; }
  }
  const checks=runChecks(answers,region,data,climate);
  const activeFlags=new Set(checks.flatMap(item=>item.flags));
  const plan=buildSuggestionPlan(activeFlags,SOL,weights.suggestions,FLAGTXT);
  const nFlag=activeFlags.size;
  const unassessed=checks.filter(item=>item.status==='notAssessed').length;
  const categoryItems=stream=>plan.fallback
    ? plan.generalPractices.filter(solution=>solution.stream===stream).map(solution=>({solution,general:true,addresses:[]}))
    : plan.categories[stream];
  const recIds=new Set([
    ...plan.categories.use.map(item=>item.solution.id),
    ...plan.categories.source.map(item=>item.solution.id),
    ...plan.generalPractices.map(solution=>solution.id)
  ]);
  const order=[4,2,5,3], chap=order.map((n,i)=>({
    n,i,hit:CH[n].flags.filter(key=>activeFlags.has(key))
  })).sort((a,b)=>b.hit.length-a.hit.length||a.i-b.i);
  const card=item=>{
    const solution=item.solution;
    const why=item.general
      ? t('General good practice; not a recommendation.')
      : t('Addresses: {labels}.', { labels: item.addresses.map(address=>`${address.label}${address.weight===null?` ${t('(weight pending)')}`:''}`).join(', ') });
    return `<article class="sc"><span class="stag">${streamName(solution)}</span><h4>${escapeHtml(solution.title)}</h4><p class="why"${item.score!==undefined&&!item.general?` title="${escapeHtml(t('Match score: {score}',{score:formatValue(item.score)}))}"`:''}>${escapeHtml(why)}</p>${solBody(solution)}</article>`;
  };
  const group=(title,stream,note)=>`<div class="grp"><h4>${title}</h4>`+(categoryItems(stream).length
    ? `<p class="fine">${note}</p><div class="cards">${categoryItems(stream).map(card).join('')}</div>`
    : `<p class="fine">${t('No weighted suggestion for this category yet.')}</p>`)+`</div>`;
  const openWeights=plan.openWeightDecisions.length
    ? `<section class="open-weight-decisions"><h4>${t('Open suggestion-weight decisions')}</h4><ul>${plan.openWeightDecisions.map(decision=>`<li>${escapeHtml(t('{flag}: weight to be agreed. Plausibly related solutions: {solutions}.', { flag: decision.label, solutions: decision.solutions.map(solution=>solution.title).join(', ') }))}</li>`).join('')}</ul></section>`
    : '';
  const sourceAssessment=rankSources(data.sources,weights);
  const sourceAssessmentMarkup=sourceAssessment.available
    ? `<p class="say">${sourceAssessment.sensitivity.topSourceMayChange?t('Ranking uses agreed values. Under ±25% changes to one criterion weight at a time, the top source can change.'):t('Ranking uses agreed values. Under ±25% changes to one criterion weight at a time, the top source remains stable.')}</p><ol class="source-ranking">${sourceAssessment.ranking.map(item=>`<li><strong>${escapeHtml(item.label)}</strong><span>${formatValue(item.score)}</span></li>`).join('')}</ol>`
    : `<p class="say">${escapeHtml(t(sourceAssessment.reason))}</p>`;
  const screen=screenSources(data.sources,answers,checks,(text,values)=>t(text,values));
  const STEP={ inUse:t('In use'), explore:t('Worth exploring'), needsWork:t('Needs work first'), notAdvised:t('Not advised') };
  const FIELDS=[['availability',t('Availability in dry months')],['permit',t('Permit')],['quality',t('Water quality')],['infrastructure',t('Infrastructure')],['cost',t('Cost')]];
  const volumeLine=screen.volume.needP90M3===null
    ? t('Complete the questionnaire to see how much water the course needs in a 1-in-10 dry year.')
    : screen.volume.storageShortfallP90M3===null
      ? t('In a 1-in-10 dry year the course needs about {need} m³. Any alternative source is measured against that volume.',{need:formatValue(Math.round(screen.volume.needP90M3/100)*100)})
      : t('In a 1-in-10 dry year the course needs about {need} m³, of which about {gap} m³ must come from outside your storage. That is the volume an alternative source would have to supply.',{need:formatValue(Math.round(screen.volume.needP90M3/100)*100),gap:formatValue(Math.round(screen.volume.storageShortfallP90M3/100)*100)});
  const screenRow=row=>`<details class="dbi screen-row"><summary><span class="stag step-${row.step}">${escapeHtml(STEP[row.step])}</span><b>${escapeHtml(row.label)}</b></summary><div class="dbody"><dl class="sd">${row.screening?FIELDS.map(([key,label])=>`<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(row.screening[key]??'')}</dd></div>`).join(''):''}</dl>${row.screening?.note?`<p class="say">${escapeHtml(row.screening.note)}</p>`:''}${row.notes.length?`<ul class="screen-notes">${row.notes.map(note=>`<li>${escapeHtml(note)}</li>`).join('')}</ul>`:''}</div></details>`;
  const screeningMarkup=`<p class="say">${escapeHtml(volumeLine)}</p><p class="fine">${t('A first screening, not a ranking: for each source, what to check before you talk to your water board or WaterBank. Your water board decides on permits.')}</p><div class="screen-list">${screen.rows.map(screenRow).join('')}</div>`;
  const intro=plan.fallback
    ? `${escapeHtml(t(plan.fallbackLabel))}${unassessed?` ${escapeHtml(unassessed===1?t('1 check was not assessed, so these do not rule out other issues'):t('{n} checks were not assessed, so these do not rule out other issues',{n:unassessed}))}`:''}.`
    : t(nFlag === 1 ? 'Your checks and questionnaire answers raise <strong>1 relevant signal</strong>.' : 'Your checks and questionnaire answers raise <strong>{n} relevant signals</strong>.', { n: nFlag });
  const recommendationNote=plan.fallback
    ? t('General starting points only; these are not recommendations.')
    : t('Top weighted matches for active flags.');
  const station=data.stations.stations[String(region.station)];
  $('sugBody').innerHTML=`
   <div class="rhead"><h2>${t('Suggested <em>next moves</em>')}</h2><div class="rmeta">${t('For a course in')}<strong>${escapeHtml(region.name)}</strong>${station?`${escapeHtml(station.name)}${Number.isFinite(region.stationDistanceKm)?`, ${escapeHtml(t('{distance} km away',{distance:formatDistance(region.stationDistanceKm)}))}`:''}<br>`:''}${t(nFlag===1?'1 relevant signal':'{n} relevant signals',{n:nFlag})}</div></div>
   ${climateSnapshot?.note?`<p class="say na" role="note">${escapeHtml(climateSnapshot.note)}</p>`:''}
   ${climateError?`<p class="say na" role="alert">${escapeHtml(t('Climate data could not be loaded: {message}. Model-based flags are not assessed.',{message:climateError.message}))}</p>`:''}
   <p class="sintro">${intro} ${t('Suggestions also point back to the NGF guide')} <a class="lnk" style="color:var(--ink);text-decoration:underline;text-decoration-color:var(--accent);text-underline-offset:3px" href="${NGF}" target="_blank" rel="noopener"><em>Duurzaam waterbeheer, een handreiking</em></a>.</p>
   <div class="sh"><h3>${t('Where to read in the NGF guide')}</h3><p>${t('Four parts of the guide, with the ones that match your flags first.')}</p></div>`
   +chap.map(chapter=>{const meta=CH[chapter.n]; return `<div class="ch5 ${chapter.hit.length?'on':''}"><span class="cn">${chapter.n}</span><div><h4>${escapeHtml(chapterTitle(chapter.n))}</h4>${language()==='nl'?'':`<p class="nl">${escapeHtml(meta.nl)}</p>`}<p class="fine">${escapeHtml(t(meta.sub))}</p></div><div>${chapter.hit.length?`<span class="tag start"><span aria-hidden="true">→ </span>${t('Start here')}</span><p>${escapeHtml(t('Relevant because of: {flags}.',{flags:chapter.hit.map(key=>FLAGTXT[key]??key).join(', ')}))}</p>`:`<span class="tag">${t('Nothing flagged here')}</span><p class="fine">${t('Still worth reading for context.')}</p>`}<a class="lnk" href="${NGF}/${chapter.n}" target="_blank" rel="noopener">${t('Read chapter {n} of the guide',{n:chapter.n})}</a></div></div>`}).join('')
   +`<div class="sh"><h3>${t('Suggested solutions')}</h3><p>${t('Up to three per category: the best matches for your flags, shown from the lowest to the highest cost.')}</p></div>`
   +group(t('Reduce water usage'),'use',recommendationNote)
   +group(t('Change water source'),'source',recommendationNote)
   +openWeights
   +`<section class="source-assessment"><div class="sh"><h3>${t('Alternative water sources')}</h3><p>${t('Screening per source')}</p></div>${screeningMarkup}<h4>${t('Water-source ranking')}</h4>${sourceAssessmentMarkup}</section>`
   +`<div class="sh"><h3>${t('Solution database')}</h3><p>${t('The full list, in two categories. Open any one for benefits, challenges, costs and examples.')}</p></div>
     <button class="btn ghost" id="dbToggle" aria-expanded="false" aria-controls="dbWrap" style="margin-top:22px">${t('Show the full solution database')}</button>
     <div id="dbWrap" hidden><div class="tabs" role="group" aria-label="${t('Filter solutions')}"><button class="on" data-f="all">${t('All {n}',{n:SOL.length})}</button><button data-f="use">${t('Reduce water usage')}</button><button data-f="source">${t('Change water source')}</button></div>
     <div id="db">${SOL.map(solution=>`<details class="dbi" data-stream="${solution.stream}"><summary><span class="stag">${streamName(solution)}</span><b>${solution.title}</b>${recIds.has(solution.id)?`<em class="rec">${t('Recommended for you')}</em>`:''}</summary><div class="dbody">${solBody(solution)}</div></details>`).join('')}</div></div>
     <div class="rfoot"><button class="btn ghost" id="sBack">${t('Back to the report')}</button><button class="btn" id="sPrint">${t('Print or save as PDF')}</button></div>`;
  const suggestionsHeading = $('sugBody').querySelector('h2');
  suggestionsHeading.tabIndex = -1;
  suggestionsHeading.focus({ preventScroll: true });
  document.querySelectorAll('.tabs button').forEach(button=>button.onclick=()=>{ document.querySelectorAll('.tabs button').forEach(item=>item.classList.toggle('on',item===button));
    document.querySelectorAll('.dbi').forEach(details=>details.hidden=button.dataset.f!=='all'&&details.dataset.stream!==button.dataset.f); });
  $('dbToggle').onclick=event=>{ const wrapper=$('dbWrap'),open=wrapper.hidden; wrapper.hidden=!open; event.currentTarget.setAttribute('aria-expanded',open); event.currentTarget.textContent=open?t('Hide the full solution database'):t('Show the full solution database'); };
  $('sBack').onclick=()=>WW.go('report'); $('sPrint').onclick=()=>window.print();
}

return renderSuggestions;
}
