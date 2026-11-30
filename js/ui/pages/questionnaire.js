import { save } from '../../app/state.js';
import { renderReview } from '../review.js';
import { $, formatArea, formatDistance } from './shared.js';
import { stationYearRange } from '../../data/stationEligibility.js';
import { t } from '../i18n.js';

/**
 * Step 3 · Questionnaire and the review page that sends edits back to it.
 * @param {{data: object, WW: object}} context Validated datasets and the page router
 * @returns {{quizEnter: Function, renderReviewPage: Function}} Page entry handlers
 */
export function setupQuestionnaire({ data, WW }) {
const questions = data.questions.questions;

/* ---------- Step 3 · Questionnaire ---------- */
// Consumption-year bounds follow the climate seasons of the course's station (set on entry).
const yearRangeFor = station => stationYearRange(data.stations, station, new Date().getFullYear())
  ?? { firstYear: 0, lastYear: new Date().getFullYear(), stationSpecific: false };
let yearRange = yearRangeFor(null);
const QS = questions.map(q=>({ch:q.chapter,id:q.id,t:q.text,type:q.type,unit:q.unit,opts:q.options,hint:q.hint,link:q.link,gate:q.gate,unl:q.unlimitedOption,year:q.year,showWhen:q.showWhen}));
const slug = x => x.toLowerCase().replace(/[^a-z]+/g,'');
const optionId = option => typeof option === 'string' ? slug(option) : option.id;
const optionLabel = option => typeof option === 'string' ? option : option.label;
function qField(q){
  if(q.type==='num') return `<label class="fld"><input class="line" type="number" min="${q.year?yearRange.firstYear:0}" ${q.year?`max="${yearRange.lastYear}" step="1" inputmode="numeric"`:'step="any" inputmode="decimal"'} name="${q.id}" aria-label="${q.t}"><span class="unit">${q.unit}</span></label>`+(q.unl?`<label class="chk"><input type="checkbox" name="${q.id}:unl"><span>${t('Unlimited')}</span></label>`:'');
  if(q.type==='areas') return q.opts.map(o=>{const k=optionId(o),label=optionLabel(o); return `<div class="srow ar"><label class="plain"><span>${label}</span></label><span class="areaw"><input class="pct area" type="number" min="0" step="any" inputmode="decimal" name="${q.id}:${k}" aria-label="${t('{label}, square metres',{label})}"></span></div>`}).join('')
    +`<label class="chk"><input type="checkbox" name="${q.id}:unknown"><span>${t("I don't know my areas – estimate them from the number of holes")}</span></label><p class="tot" aria-live="polite"></p>`;
  if(q.type==='split') return q.opts.map(o=>{const k=slug(o); return `<div class="srow"><label class="${q.gate?'chk':'plain'}">${q.gate?`<input type="checkbox" name="${q.id}:on:${k}">`:''}<span>${t(o)}</span></label><span class="pctw"><input class="pct" type="number" min="0" max="100" step="1" inputmode="numeric" name="${q.id}:${k}" ${q.gate?'disabled':''} aria-label="${t('{label}, percent',{label:t(o)})}"></span></div>`}).join('')
    +`<div class="sbar" aria-hidden="true">${q.opts.map((o,j)=>`<span class="s${j}"></span>`).join('')}</div><p class="tot" aria-live="polite"></p>`;
  if(q.type==='yni') return `<div class="yn"><label><input type="radio" name="${q.id}" value="yes"><span>${t('Yes')}</span></label><label><input type="radio" name="${q.id}" value="no"><span>${t('No')}</span></label><label><input type="radio" name="${q.id}" value="unknown"><span>${t("Don't know")}</span></label></div>`;
  if(q.type==='choice') return `<div class="yn choice" role="group" aria-label="${q.t}">${q.opts.map(option=>`<label><input type="radio" name="${q.id}" value="${optionId(option)}"><span>${optionLabel(option)}</span></label>`).join('')}</div>`;
  return `<textarea class="ta" name="${q.id}" rows="3" aria-label="${q.t}"></textarea>`;
}
// Chapters: a heading where a chapter starts (not above every question), and a section list in the side panel.
const CHAPTERS = [];
QS.forEach(q=>{ const last=CHAPTERS[CHAPTERS.length-1]; if(q.ch&&(!last||last.title!==q.ch)) CHAPTERS.push({title:q.ch,index:CHAPTERS.length,ids:[]}); CHAPTERS[CHAPTERS.length-1]?.ids.push(q.id); });
const chapterOf = id => CHAPTERS.find(chapter=>chapter.ids.includes(id));
$('qform').innerHTML = QS.map((q,i)=>(chapterOf(q.id)?.ids[0]===q.id?`<h3 class="ch" id="qch-${chapterOf(q.id).index}" tabindex="-1">${q.ch}</h3>`:'')+`<div class="q" data-id="${q.id}"><span class="qn"><span class="qnum">${String(i+1).padStart(2,'0')}</span><span class="qtick" aria-hidden="true"></span><span class="visually-hidden qstate"></span></span><div><h4>${q.t}</h4>${q.hint?`<p class="hint">${q.hint}${q.year?' <span class="year-range"></span>':''}${q.link?` <a class="inline-link" href="${q.link.href}" target="_blank" rel="noopener">${q.link.label}</a>`:''}</p>`:''}${qField(q)}${q.type!=='text'?`<button type="button" class="clr" data-clr="${q.id}" hidden>${t('Clear answer')}</button>`:''}</div></div>`).join('')
  +`<div class="qgo"><button type="button" class="btn" id="qNext">${t('Continue')}</button><span class="note" id="qNote" role="status"></span></div>`;
$('qTotal').textContent = t('of {n} answered', { n: QS.length });
$('qsections').innerHTML = CHAPTERS.map(chapter=>`<li><a href="#qch-${chapter.index}" data-chapter="${chapter.index}"><span class="qs-title">${chapter.title}</span><span class="qs-count"></span></a></li>`).join('');
$('qsections').addEventListener('click', event=>{
  const link=event.target.closest('a[data-chapter]'); if(!link) return;
  event.preventDefault();
  const heading=$(`qch-${link.dataset.chapter}`);
  heading.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block:'start'});
  heading.focus({preventScroll:true});
});

function readQ(q,fd){
  const g = n => fd.get(n);
  if(q.showWhen && g(q.showWhen.id)!==q.showWhen.answer) return {ok:true,blank:true,v:null};
  if(q.type==='num'){ if(q.unl && g(q.id+':unl')) return {ok:true,blank:false,v:'unlimited'}; const v=g(q.id), blank=v===''||v===null, parsed=blank?null:+v; const validYear=blank||!q.year||(Number.isInteger(parsed)&&parsed>=yearRange.firstYear&&parsed<=yearRange.lastYear); return {ok:(blank||parsed>=0)&&validYear, blank, v:parsed}; }
  if(q.type==='split'){ const v={}; let sum=0,n=0,any=false;
    q.opts.forEach(o=>{ const k=slug(o); if(q.gate && !g(`${q.id}:on:${k}`)) return; const p=g(`${q.id}:${k}`), has=p!==''&&p!==null; if(has) any=true; v[o]=has?+p:0; sum+=v[o]; n++; });
    if(q.gate ? n===0 : !any) return {ok:true,blank:true,v:{},sum:0};
    return {ok:Math.abs(sum-100)<.01, blank:false, v, sum}; }
  if(q.type==='areas'){ const v={}; let sum=0,any=false,ok=true;
    if(g(`${q.id}:unknown`)) return {ok:true,blank:false,v:{unknown:true},sum:0};
    q.opts.forEach(o=>{ const key=optionId(o),label=optionLabel(o),p=g(`${q.id}:${key}`), has=p!==''&&p!==null; v[key]=has?+p:null; if(has){ any=true; sum+=+p; if(+p<0) ok=false; } });
    return {ok, blank:!any, v, sum}; }
  if(q.type==='yni'||q.type==='choice'){ const a=g(q.id); return {ok:true, blank:!a, v:{answer:a||null}}; }
  const v=(g(q.id)||'').trim(); return {ok:true, blank:!v, v:v||null, filled:!!v};
}
let QR = {};
function quizSync(){
  const f=$('qform'), E=f.elements;
  QS.filter(q=>q.showWhen).forEach(q=>{
    const visible=E[q.showWhen.id].value===q.showWhen.answer, el=f.querySelector(`[data-id="${q.id}"]`);
    el.hidden=!visible;
    if(!visible) el.querySelectorAll('input,select,textarea').forEach(control=>{
      if(control.type==='radio'||control.type==='checkbox') control.checked=false;
      else control.value='';
    });
  });
  QS.filter(q=>q.gate).forEach(q=>{
    const boxes=q.opts.map(o=>E[`${q.id}:on:${slug(o)}`]), on=boxes.filter(b=>b.checked);
    q.opts.forEach((o,j)=>{ const p=E[`${q.id}:${slug(o)}`]; p.disabled=!boxes[j].checked; if(!boxes[j].checked) p.value=''; });
    if(on.length===1){ const p=E[on[0].name.replace(':on:',':')]; if(!p.value) p.value=100; }
  });
  QS.filter(q=>q.unl).forEach(q=>{ E[q.id].disabled = E[q.id+':unl'].checked; });
  QS.filter(q=>q.type==='areas').forEach(q=>{ const unknown=E[`${q.id}:unknown`].checked; q.opts.forEach(o=>{ const p=E[`${q.id}:${optionId(o)}`]; p.disabled=unknown; if(unknown) p.value=''; }); });
  const fd=new FormData(f); let done=0; QR={};
  QS.forEach(q=>{ const r=readQ(q,fd); QR[q.id]=r; const el=f.querySelector(`[data-id="${q.id}"]`); const d=q.type==='text'?r.filled:!r.blank;
    el.classList.toggle('done',!!d&&r.ok); if(d) done++; if(r.ok) el.classList.remove('bad'); const cb=el.querySelector('.clr'); if(cb) cb.hidden=!d;
    if(q.type==='areas'){ const total=el.querySelector('.tot'); total.textContent=r.blank?t('Optional: leave this empty to skip it.'):r.v.unknown?t('Areas will be estimated from the number of holes.'):t('Total: {area} m²',{area:formatArea(r.sum)}); total.classList.toggle('ok',!r.blank&&r.ok); }
    if(q.type==='split'){ q.opts.forEach((o,j)=>{ const v=r.v[o]||0; el.querySelectorAll('.sbar span')[j].style.width=Math.min(100,v)+'%'; });
      const total=el.querySelector('.tot'); total.textContent=r.blank?t('Optional: leave this empty to skip it.'):t('Total: {sum}% of 100%',{sum:r.sum||0}); total.classList.toggle('ok',r.ok&&!r.blank); }
  });
  $('qCount').textContent=done; $('qBar').style.width=(done/QS.length*100)+'%';
  CHAPTERS.forEach(chapter=>{
    const visible=chapter.ids.filter(id=>!f.querySelector(`[data-id="${id}"]`).hidden);
    const answered=visible.filter(id=>f.querySelector(`[data-id="${id}"]`).classList.contains('done')).length;
    const link=$('qsections').querySelector(`[data-chapter="${chapter.index}"]`);
    link.querySelector('.qs-count').textContent=`${answered}/${visible.length}`;
    link.classList.toggle('complete', answered===visible.length);
  });
  f.querySelectorAll('.q').forEach(el=>{ el.querySelector('.qstate').textContent=el.classList.contains('done')?t('answered'):''; });
  WW.state.answers = Object.fromEntries(QS.map(q=>[q.id,QR[q.id].v]));
  save();
}
let answersRestored = false;
function restoreAnswers(answers){
  if(answersRestored) return;
  const elements = $('qform').elements;
  QS.forEach(q=>{
    const value = answers[q.id];
    if(value === undefined || value === null) return;
    if(q.type==='num'){
      if(value==='unlimited' && q.unl) elements[`${q.id}:unl`].checked=true;
      else if(value!=='unlimited') elements[q.id].value=String(value);
    } else if(q.type==='areas'){
      const unknown=value.unknown===true;
      elements[`${q.id}:unknown`].checked=unknown;
      q.opts.forEach(option=>{
        const key=optionId(option), optionValue=value[key]??value[optionLabel(option)];
        elements[`${q.id}:${key}`].disabled=unknown;
        if(unknown) return;
        if(optionValue!==undefined && optionValue!==null) elements[`${q.id}:${key}`].value=String(optionValue);
      });
    } else if(q.type==='split'){
      q.opts.forEach(option=>{
        const key=slug(option), optionValue=value[option];
        if(q.gate){
          const checked=optionValue!==undefined;
          elements[`${q.id}:on:${key}`].checked=checked;
          elements[`${q.id}:${key}`].disabled=!checked;
        }
        if(optionValue!==undefined && optionValue!==null) elements[`${q.id}:${key}`].value=String(optionValue);
      });
    } else if(q.type==='yni'){
      const saved=value.answer??value;
      if(['yes','no','unknown'].includes(saved)) elements[`${q.id}`].value=saved;
    } else if(q.type==='choice'){
      const saved=value&&typeof value==='object'?value.answer:value;
      if(q.opts.some(option=>optionId(option)===saved)) elements[`${q.id}`].value=saved;
    } else if(q.type==='text') elements[q.id].value=String(value);
  });
  answersRestored=true;
}
function applyYearRange(region){
  yearRange = yearRangeFor(region?.station);
  QS.filter(q=>q.year).forEach(q=>{
    const input=$('qform').elements[q.id];
    input.min=yearRange.firstYear; input.max=yearRange.lastYear;
    const note=$('qform').querySelector(`[data-id="${q.id}"] .year-range`);
    if(note) note.textContent=t(yearRange.stationSpecific?'Weather data for your station covers {first}–{last}; pick a year in that range.':'Weather data covers {first}–{last}; pick a year in that range.',{first:yearRange.firstYear,last:yearRange.lastYear});
  });
}
function quizEnter(st){ restoreAnswers(st.answers||{}); applyYearRange(st.region); const station=data.stations.stations[String(st.region?.station)]; $('qRegion').innerHTML = st.region ? `${st.region.name}<small style="display:block;margin-top:4px;font:400 .85rem var(--sans);color:var(--muted)">${t('Postcode')} ${st.region.postcode}<br>${station?.name||t('No KNMI station')}${Number.isFinite(st.region.stationDistanceKm)?`, ${t('{distance} km away',{distance:formatDistance(st.region.stationDistanceKm)})}`:''}</small>` : ''; quizSync(); }
$('qform').addEventListener('input',quizSync); $('qform').addEventListener('change',quizSync);
$('qform').addEventListener('click',e=>{ const b=e.target.closest('.clr'); if(!b) return; const q=b.closest('.q'); q.querySelectorAll('input').forEach(i=>{ if(i.type==='checkbox'||i.type==='radio') i.checked=false; else i.value=''; }); q.querySelectorAll('select').forEach(x=>x.selectedIndex=0); quizSync(); });
let returnToReview = false;
$('qBack').addEventListener('click',()=>{ returnToReview=false; WW.go('location'); });
$('qNext').addEventListener('click',()=>{
  quizSync(); const bad=QS.find(q=>!QR[q.id].ok), note=$('qNote');
  if(bad){ const el=$('qform').querySelector(`[data-id="${bad.id}"]`); el.classList.add('bad'); el.scrollIntoView({behavior:'smooth',block:'center'}); note.textContent=bad.year?t('Enter a year between {first} and {last}, or clear the question to skip it.',{first:yearRange.firstYear,last:yearRange.lastYear}):bad.type==='split'?t('The percentages in this question need to add up to 100. Fix them, or clear the question to skip it.'):t('Please enter a valid number, or clear the question to skip it.'); return; }
  if(returnToReview){ returnToReview=false; WW.go('review'); return; }
  const n=WW.next(); if(n) WW.go(n.id); else note.textContent=t('Thank you. Your answers are saved; the next step is still being drawn.');
});

function renderReviewPage(st) {
  $('reviewBody').innerHTML = renderReview(questions, st.answers || {});
  $('reviewBody').querySelectorAll('[data-review-edit]').forEach(button => {
    button.addEventListener('click', () => {
      returnToReview = true;
      WW.go('quiz');
      $('qform').querySelector(`[data-id="${button.dataset.reviewEdit}"]`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });
    });
  });
  $('reviewBack').onclick = () => {
    returnToReview = true;
    WW.go('quiz');
  };
  $('reviewContinue').onclick = () => WW.go('report');
}

/** Replace all answers (example course): clear the form, store them, restore on next entry. */
function loadAnswers(answers) {
  $('qform').reset();
  answersRestored = false;
  returnToReview = false;
  WW.state.answers = answers;
  save();
}

return { quizEnter, renderReviewPage, loadAnswers };
}
