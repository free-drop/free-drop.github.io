import { runChecks } from '../../model/checks.js';
import { buildSuggestionPlan } from '../../model/suggestions.js';
import { rankSources } from '../../model/sources.js';
import { $, escapeHtml, formatDistance } from './shared.js';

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
const host = u => { try { return new URL(u).hostname.replace(/^www\./,''); } catch(e){ return 'link'; } };
const ngfLink = n => `<a href="${NGF}/${n}" target="_blank" rel="noopener">chapter ${n}, ${CH[n].en}</a>`;
function solBody(x){
  const row=(k,v)=>`<div><dt>${k}</dt><dd>${v||'<span class="na">Not filled in yet</span>'}</dd></div>`;
  return `<dl class="sd">${row('Benefit',x.benefit)}${row('Challenge',x.challenge)}${row('Costs',x.cost)}</dl>`
    +(x.ex.length?`<h6>Examples</h6><ul class="ex">${x.ex.map(([t,l])=>`<li>${t}${l.map(u=>`<a href="${u}" target="_blank" rel="noopener">${host(u)}</a>`).join('')}</li>`).join('')}</ul>`:'')
    +`<p class="ngfl">NGF guide: ${x.ngf.map(ngfLink).join(', ')}</p>`;
}
const streamName = x => x.stream==='use' ? 'Reduce water usage' : 'Change water source';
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
      ? 'General good practice; not a recommendation.'
      : `Flag-match score: ${item.score}. Addresses: ${item.addresses.map(address=>`${address.label}${address.weight===null?' (weight pending)':''}`).join(', ')}.`;
    return `<article class="sc"><span class="stag">${streamName(solution)}</span><h4>${escapeHtml(solution.title)}</h4><p class="why">${escapeHtml(why)}</p>${solBody(solution)}</article>`;
  };
  const group=(title,stream,note)=>`<div class="grp"><h4>${title}</h4>`+(categoryItems(stream).length
    ? `<p class="fine">${note}</p><div class="cards">${categoryItems(stream).map(card).join('')}</div>`
    : '<p class="fine">No weighted suggestion for this category yet.</p>')+`</div>`;
  const openWeights=plan.openWeightDecisions.length
    ? `<section class="open-weight-decisions"><h4>Open suggestion-weight decisions</h4><ul>${plan.openWeightDecisions.map(decision=>`<li>${escapeHtml(decision.label)}: weight to be agreed. Plausibly related solutions: ${decision.solutions.map(solution=>escapeHtml(solution.title)).join(', ')}.</li>`).join('')}</ul></section>`
    : '';
  const sourceAssessment=rankSources(data.sources,weights);
  const sourceAssessmentMarkup=sourceAssessment.available
    ? `<p class="say">Ranking uses agreed values. Under ±25% changes to one criterion weight at a time, ${sourceAssessment.sensitivity.topSourceMayChange?'the top source can change':'the top source remains stable'}.</p><ol class="source-ranking">${sourceAssessment.ranking.map(item=>`<li><strong>${escapeHtml(item.label)}</strong><span>${item.score.toFixed(3)}</span></li>`).join('')}</ol>`
    : `<p class="say">${escapeHtml(sourceAssessment.reason)}</p>`;
  const sourceCriteria=`<ul>${sourceAssessment.criteria.map(criterion=>`<li>${escapeHtml(criterion.label)}</li>`).join('')}</ul>`;
  const sourceList=`<ul>${sourceAssessment.sources.map(source=>`<li>${escapeHtml(source.label)}</li>`).join('')}</ul>`;
  const intro=plan.fallback
    ? `${escapeHtml(plan.fallbackLabel)}${unassessed?` ${unassessed} check${unassessed===1?' was':'s were'} not assessed, so these do not rule out other issues`:''}.`
    : `Your checks and questionnaire answers raise <strong>${nFlag} relevant signal${nFlag===1?'':'s'}</strong>.`;
  const recommendationNote=plan.fallback
    ? 'General starting points only; these are not recommendations.'
    : 'Top weighted matches for active flags.';
  const station=data.stations.stations[String(region.station)];
  $('sugBody').innerHTML=`
   <div class="rhead"><h2>Suggested <em>next moves</em></h2><div class="rmeta">For a course in<strong>${escapeHtml(region.name)}</strong>${station?`${escapeHtml(station.name)}${Number.isFinite(region.stationDistanceKm)?`, ${formatDistance(region.stationDistanceKm)} km away`:''}<br>`:''}${nFlag} relevant signal${nFlag===1?'':'s'}</div></div>
   ${climateSnapshot?.note?`<p class="say na" role="note">${escapeHtml(climateSnapshot.note)}</p>`:''}
   ${climateError?`<p class="say na" role="alert">Climate data could not be loaded: ${escapeHtml(climateError.message)}. Model-based flags are not assessed.</p>`:''}
   <p class="sintro">${intro} Suggestions also point back to the NGF guide <a class="lnk" style="color:var(--ink);text-decoration:underline;text-decoration-color:var(--accent);text-underline-offset:3px" href="${NGF}" target="_blank" rel="noopener"><em>Duurzaam waterbeheer, een handreiking</em></a>.</p>
   <div class="sh"><h3>Where to read in the NGF guide</h3><p>Four parts of the guide, with the ones that match your flags first.</p></div>`
   +chap.map(chapter=>{const meta=CH[chapter.n]; return `<div class="ch5 ${chapter.hit.length?'on':''}"><span class="cn">${chapter.n}</span><div><h4>${escapeHtml(meta.en)}</h4><p class="nl">${escapeHtml(meta.nl)}</p><p class="fine">${escapeHtml(meta.sub)}</p></div><div>${chapter.hit.length?`<span class="tag bad">Start here</span><p>Relevant because of: ${chapter.hit.map(key=>escapeHtml(FLAGTXT[key]??key)).join(', ')}.</p>`:'<span class="tag">Nothing flagged here</span><p class="fine">Still worth reading for context.</p>'}<a class="lnk" href="${NGF}/${chapter.n}" target="_blank" rel="noopener">Read chapter ${chapter.n} of the guide</a></div></div>`}).join('')
   +`<div class="sh"><h3>Suggested solutions</h3><p>Up to the top three per category, ranked by configured weights for active flags.</p></div>`
   +group('Reduce water usage','use',recommendationNote)
   +group('Change water source','source',recommendationNote)
   +openWeights
   +`<section class="source-assessment"><div class="sh"><h3>Water-source ranking</h3><p>Multi-criteria assessment (MCDA)</p></div>${sourceAssessmentMarkup}<div class="source-reference-lists"><div><h4>Criteria</h4>${sourceCriteria}</div><div><h4>Water sources</h4>${sourceList}</div></div></section>`
   +`<div class="sh"><h3>Solution database</h3><p>The full list, in two categories. Open any one for benefits, challenges, costs and examples.</p></div>
     <button class="btn ghost" id="dbToggle" aria-expanded="false" aria-controls="dbWrap" style="margin-top:22px">Show the full solution database</button>
     <div id="dbWrap" hidden><div class="tabs" role="group" aria-label="Filter solutions"><button class="on" data-f="all">All ${SOL.length}</button><button data-f="use">Reduce water usage</button><button data-f="source">Change water source</button></div>
     <div id="db">${SOL.map(solution=>`<details class="dbi" data-stream="${solution.stream}"><summary><span class="stag">${streamName(solution)}</span><b>${solution.title}</b>${recIds.has(solution.id)?'<em class="rec">Recommended for you</em>':''}</summary><div class="dbody">${solBody(solution)}</div></details>`).join('')}</div></div>
     <div class="rfoot"><button class="btn ghost" id="sBack">Back to the report</button><button class="btn" id="sPrint">Print or save as PDF</button></div>`;
  const suggestionsHeading = $('sugBody').querySelector('h2');
  suggestionsHeading.tabIndex = -1;
  suggestionsHeading.focus({ preventScroll: true });
  document.querySelectorAll('.tabs button').forEach(button=>button.onclick=()=>{ document.querySelectorAll('.tabs button').forEach(item=>item.classList.toggle('on',item===button));
    document.querySelectorAll('.dbi').forEach(details=>details.hidden=button.dataset.f!=='all'&&details.dataset.stream!==button.dataset.f); });
  $('dbToggle').onclick=event=>{ const wrapper=$('dbWrap'),open=wrapper.hidden; wrapper.hidden=!open; event.currentTarget.setAttribute('aria-expanded',open); event.currentTarget.textContent=open?'Hide the full solution database':'Show the full solution database'; };
  $('sBack').onclick=()=>WW.go('report'); $('sPrint').onclick=()=>window.print();
}

return renderSuggestions;
}
