import { createRouter } from '../../app/router.js';
import { save, state } from '../../app/state.js';
import { loadClimate } from '../../data/loadData.js';
import { nearestStation, searchAddressesOrKeepPostcode } from '../../data/location.js';
import { droughtCheck, runChecks } from '../../model/checks.js';
import { droughtFrequency } from '../../model/demand.js';
import { buildSuggestionPlan } from '../../model/suggestions.js';
import { rankSources } from '../../model/sources.js';
import { buildInputsCsv, buildParametersCsv, buildResultsByYearCsv, buildResultsRows, parameterRecords } from '../csvExport.js';
import { renderReview } from '../review.js';
import { renderDryYearChart, renderReportHeadline, renderStorageSummary } from '../reportSections.js';

export function bootLegacyApp(data){

/* ---------- Programme shell: add pages by calling WW.register ---------- */
const WW = createRouter(state);

/* ---------- Data ---------- */
const { waterschappen, coastline, postcodes, parameters } = data;
const questions = data.questions.questions;
const solutions = data.solutions.solutions;
const weights = data.weights;
const R = waterschappen.regions;
const WS = R.map(region => region.boundary);
const DROUGHT = R.map(region => region.drought);
const U = R.map((region, i) => ({...region, wi: i, ws: region.name, drought: DROUGHT[i], i}));
const PC = postcodes.pc4;
const LAND = coastline.land;
const ISLAND_OWNER = waterschappen.islandOwner;
const HOLE = coastline.hole;
const DIKES = coastline.dikes;

/* ---------- Map engine: nearest-centre territories on a canvas, warped by noise for an uneven hand-cut edge ---------- */
const S = 2, MW = 389, MH = 435, W = MW*S, H = MH*S;
const px = ([lo,la]) => [(lo-3.2)*95, (53.6-la)*150];
const cv = document.getElementById('map'), ctx = cv.getContext('2d', {willReadFrequently:true});
cv.width = W; cv.height = H;
const label = new Int8Array(W*H).fill(-1), edge = new Uint8Array(W*H), cells = U.map(()=>[]), CEN = U.map(()=>[0,0]);

(function build(){
  const o = document.createElement('canvas'); o.width = W; o.height = H; const c = o.getContext('2d', {willReadFrequently:true});
  const ring = f => { for(let k=0;k<f.length;k+=2){ const [x,y]=px([f[k],f[k+1]]); k?c.lineTo(x*S,y*S):c.moveTo(x*S,y*S);} c.closePath(); };
  const grab = draw => { c.clearRect(0,0,W,H); c.beginPath(); draw(); c.fillStyle=c.strokeStyle='#000'; c.lineWidth=1.5; c.fill('evenodd'); c.stroke(); return c.getImageData(0,0,W,H).data; };
  const mainland = grab(()=>[0,1,2].forEach(i=>ring(LAND[i])));
  c.clearRect(0,0,W,H); c.beginPath(); HOLE.forEach((p,k)=>{const [x,y]=px(p); k?c.lineTo(x*S,y*S):c.moveTo(x*S,y*S);}); c.closePath(); c.fillStyle='#000'; c.fill();
  const water = c.getImageData(0,0,W,H).data;
  const give = (i,k) => { label[k]=i; cells[i].push(k); CEN[i][0]+=(k%W)/S; CEN[i][1]+=Math.floor(k/W)/S; };
  // 1. official boundaries, trimmed to real land and cleared of open water
  WS.forEach((rings,i)=>{
    const a = grab(()=>rings.forEach(r=>{ let x=0,y=0; for(let k=0;k<r.length;k+=2){ x+=r[k]; y+=r[k+1]; const [u,v]=px([x/1000,y/1000]); k?c.lineTo(u*S,v*S):c.moveTo(u*S,v*S); } c.closePath(); }));
    for(let k=0;k<W*H;k++) if(a[k*4+3]>=128 && mainland[k*4+3]>=128 && water[k*4+3]<128 && label[k]<0) give(i,k);
  });
  // 2. close slivers where the coastline and the boundary file disagree by a pixel or two
  for(let pass=0;pass<3;pass++){ const add=[];
    for(let k=W;k<W*H-W;k++) if(label[k]<0 && mainland[k*4+3]>=128 && water[k*4+3]<128){ const n=label[k-1]>=0?label[k-1]:label[k+1]>=0?label[k+1]:label[k-W]>=0?label[k-W]:label[k+W]; if(n>=0)add.push([k,n]); }
    add.forEach(([k,n])=>{ if(label[k]<0) give(n,k); }); }
  // 3. Wadden islands, assigned to their owners
  Object.entries(ISLAND_OWNER).forEach(([ri,owner])=>{ const a=grab(()=>ring(LAND[ri]));
    for(let k=0;k<W*H;k++) if(a[k*4+3]>=128 && label[k]<0) give(owner,k); });
  CEN.forEach((c,i)=>{const n=cells[i].length||1; c[0]/=n; c[1]/=n;});
  const kind=(a,b)=> a===b?0:2;
  for(let y=0;y<H-1;y++)for(let x=0;x<W-1;x++){ const k=y*W+x, l=label[k];
    for(const n of [k+1,k+W]){ const m=label[n], t=kind(l,m); if(!t) continue; if(l>=0) edge[k]=Math.max(edge[k],t); if(m>=0) edge[n]=Math.max(edge[n],t); } }
})();

const img = ctx.createImageData(W,H); let pal = {}, hover=-1, sel=-1;
const rgb = h => { h=h.trim(); if(h[0]!=='#') return [0,0,0]; return [1,3,5].map(i=>parseInt(h.slice(i,i+2),16)); };
function readPalette(){ const cs=getComputedStyle(document.documentElement); const g=n=>rgb(cs.getPropertyValue(n));
  pal={tones:[1,2,3,4,5].map(n=>g('--r'+n)),ink:g('--ink'),accent:g('--accent')}; }
function paint(i){ if(i<0)return; const t = i===sel?pal.ink : i===hover?pal.accent : pal.tones[(i*7+Math.floor(i/3))%5];
  for(const k of cells[i]){ const e=edge[k], c=e?pal.ink:t, o=k*4; img.data[o]=c[0];img.data[o+1]=c[1];img.data[o+2]=c[2];img.data[o+3]=e?(i===sel?255:(e===2?150:70)):255; }}
function paintAll(){ readPalette(); U.forEach((_,i)=>paint(i)); ctx.putImageData(img,0,0); }
function set(h,s){ const a=[hover,sel]; hover=h; sel=s; a.concat([h,s]).forEach(paint); ctx.putImageData(img,0,0); }

/* ---------- UI wiring ---------- */
const $ = id => document.getElementById(id);
const tip=$('tip'), cta=$('cta'), note=$('note'), found=$('found'), pin=$('pin');
const numberFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
const formatNumber = value => Number.isFinite(value) ? numberFormat.format(value) : 'not available';

// Dikes drawn as lines across the open water, with a label set along each one
$('dikes').innerHTML = DIKES.map(d=>{ const [x1,y1]=px(d.a),[x2,y2]=px(d.b), ang=Math.atan2(y2-y1,x2-x1)*180/Math.PI, mx=(x1+x2)/2, my=(y1+y2)/2;
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="${d.w}" stroke-linecap="round"/>`+
         `<text transform="translate(${mx} ${my}) rotate(${ang})" text-anchor="middle" dy="${d.name==='Afsluitdijk'?-5:-4}" font-size="${d.size}">${d.name}</text>`; }).join('');

function readout(i){ $('readName').textContent = i<0?'':U[i].name; $('readType').textContent = i<0?'Enter a postcode to place your course':(U[i].hh?'Hoogheemraadschap':'Waterschap'); }
function hit(e){ const b=cv.getBoundingClientRect(), x=Math.floor((e.clientX-b.left)/b.width*W), y=Math.floor((e.clientY-b.top)/b.height*H);
  return x<0||y<0||x>=W||y>=H?-1:label[y*W+x]; }

let locationFactsRequest = 0;
const stationDistanceWarningKm = parameters.stationDistanceWarningKm.value;

function appendLocationFact(table, labelText, valueText, sourceText, warningText = null){
  const row=document.createElement('div'); row.setAttribute('role','row');
  const label=document.createElement('span'); label.className='fk'; label.setAttribute('role','rowheader'); label.textContent=labelText;
  const value=document.createElement('b'); value.setAttribute('role','cell'); value.textContent=valueText;
  const source=document.createElement('small'); source.textContent=sourceText;
  row.append(label,value,source);
  if(warningText){ const warning=document.createElement('span'); warning.className='tag bad'; warning.setAttribute('role','note'); warning.textContent=warningText; row.append(warning); }
  table.append(row);
  return value;
}

function droughtSummary(check){
  if(check.status!=='info'||!check.value) return check.reason||check.explanation;
  const value=check.value;
  const deficit2018=Number.isFinite(value.deficit2018Mm)
    ? `${formatNumber(value.deficit2018Mm)} mm`
    : 'not available for this station';
  return `Median year ${value.medianYear}: ${formatNumber(value.medianDeficitMm)} mm; 2018: ${deficit2018}; latest season ${value.mostRecentYear}: ${formatNumber(value.mostRecentDeficitMm)} mm; ≥ ${formatNumber(value.thresholdMm)} mm: ${value.yearsAtOrAboveThreshold} of ${value.yearsAssessed} years.`;
}

async function renderLocationFacts(region){
  const requestId=++locationFactsRequest;
  found.replaceChildren();
  const board=U[region.waterschap];
  const stationSummary=data.stations.stations[String(region.station)];
  const stationName=stationSummary?.name||`KNMI station ${region.station||'not assigned'}`;
  const stationDistance=Number.isFinite(region.stationDistanceKm)?`${formatNumber(region.stationDistanceKm)} km`:'distance not available';
  const distant=Number.isFinite(region.stationDistanceKm)&&region.stationDistanceKm>stationDistanceWarningKm;
  if(region.addressBased) appendLocationFact(found,'Location point','Based on your address',`PDOK Locatieserver; postcode ${region.postcode}.`);
  appendLocationFact(found,'Water board',`${board.name} — ${board.hh?'Hoogheemraadschap':'Waterschap'}`,'waterschappen.json');
  const stationFact=appendLocationFact(found,'KNMI station',`${stationName}; ${stationDistance}`,region.addressBased?'knmi; distance from address coordinates':'knmi; distance from postcode centre',distant?`Warning: beyond ${stationDistanceWarningKm} km; local rainfall may differ.`:null);
  const soil=region.soilUnit?data.soils.units[region.soilUnit]:null;
  const soilValue=soil
    ? `${region.soilUnit} — ${soil.name}${region.soilCheckedOn?`; checked ${region.soilCheckedOn}`:''}`
    : 'Not known yet — you can tell us in the questionnaire';
  appendLocationFact(found,'Soil',soilValue,soil?`staring2018; ${region.soilSource||'bro-soil-map'}`:'staring2018; bro-soil-map (not checked)');
  appendLocationFact(found,'Groundwater class',region.gt||'Not known',region.gt?'bro-soil-map (test-course check)':'bro-soil-map (not checked)');
  const droughtValue=appendLocationFact(found,'Drought at this station','Loading climate summary…','knmi; droughtThresholdMm');
  found.hidden=false;
  if(!region.station){
    droughtValue.textContent='No KNMI station is assigned.';
    return;
  }
  let summary=droughtCheck(region,data);
  if(!data.stations.stations[String(region.station)]?.deficitMm){
    try{
      const climate=await loadClimate(region.station,parameters.season);
      summary=droughtCheck(region,data,climate);
      if(!stationSummary?.name&&climate._meta?.stationName) stationFact.textContent=`${climate._meta.stationName}; ${stationDistance}`;
    }catch{
      if(requestId!==locationFactsRequest) return;
      droughtValue.textContent='Climate data for this station has not been built yet';
      return;
    }
  }
  if(requestId!==locationFactsRequest) return;
  droughtValue.textContent=droughtSummary(summary);
}

// Look a postcode up, show it on the map and store the region details for the rest of the tool.
function place(r,pc4,shown,addressSelection=null){
  const w=U[r.waterschap];
  const lat=addressSelection?.lat??r.lat, lon=addressSelection?.lon??r.lon;
  WW.state.region = {
    name:w.name, ws:w.name, hh:w.hh, postcode:shown, pc4, lat, lon, i:w.i,
    station:addressSelection?.station??r.station,
    stationDistanceKm:addressSelection?.distanceKm??r.stationDistanceKm,
    soilUnit:r.soilUnit, soilCheckedOn:r.soilCheckedOn, soilSource:r.soilSource,
    gt:r.gt, waterschap:r.waterschap, addressBased:Boolean(addressSelection)
  };
  save();
  set(-1,w.i); readout(w.i);
  const [x,y]=px([lon,lat]); pin.style.left=(x/MW*100)+'%'; pin.style.top=(y/MH*100)+'%';
  pin.classList.remove('show'); void pin.offsetWidth; pin.classList.add('show');
  renderLocationFacts(WW.state.region);
  cta.disabled=false; cta.textContent=`Continue with ${shown}`;
}
function findPostcode(raw){
  const m=/^([1-9]\d{3})\s*([A-Za-z]{2})?$/.exec(raw.trim());
  if(!m) return {err:'Enter a Dutch postcode, for example 1234 AB.'};
  const r=PC[m[1]]; if(!r) return {err:'We don’t recognise that postcode.'};
  return {r, pc4:m[1], shown:m[1]+(m[2]?' '+m[2].toUpperCase():'')};
}
$('pcForm').addEventListener('submit',e=>{ e.preventDefault(); const res=findPostcode($('pc').value), msg=$('pcMsg');
  if(res.err){ msg.textContent=res.err; found.hidden=true; cta.disabled=true; cta.textContent='Enter your postcode first'; WW.state.region=null; save(); set(-1,-1); pin.classList.remove('show'); readout(-1); return; }
  msg.textContent=''; $('pc').value=res.shown; place(res.r,res.pc4,res.shown); });

$('addressForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const suggestions=$('addressSuggestions'), status=$('addressMsg');
  suggestions.replaceChildren(); suggestions.hidden=true; status.textContent='Searching PDOK…';
  const result=await searchAddressesOrKeepPostcode($('address').value,WW.state.region);
  if(result.fallback){
    status.textContent=result.postcodeLocation
      ? 'Address search unavailable or unmatched; continuing with your postcode location.'
      : 'Address search unavailable or unmatched; enter your postcode to continue.';
    return;
  }
  status.textContent='Select an address to use its coordinates.';
  result.suggestions.forEach(item=>{
    const option=document.createElement('button'); option.type='button'; option.className='btn ghost'; option.setAttribute('role','option'); option.textContent=item.label;
    option.addEventListener('click',()=>{
      const postcode=findPostcode(item.postcode), nearest=nearestStation(item.lat,item.lon,data.stations,data.parameters);
      if(postcode.err||!nearest){
        status.textContent='This address cannot be matched to a postcode and eligible station; use the postcode search instead.';
        suggestions.hidden=true; return;
      }
      $('pc').value=item.postcode;
      $('pcMsg').textContent='';
      status.textContent='Based on your address.';
      place(postcode.r,postcode.pc4,item.postcode,{lat:item.lat,lon:item.lon,station:nearest.station,distanceKm:nearest.distanceKm});
      suggestions.hidden=true;
    });
    suggestions.append(option);
  });
  suggestions.hidden=result.suggestions.length===0;
});

cv.addEventListener('pointermove',e=>{ const i=hit(e); if(i!==hover){set(i,sel);} readout(i>=0?i:sel);
  if(i>=0){const b=cv.getBoundingClientRect(); tip.textContent=U[i].name; tip.style.left=(e.clientX-b.left)+'px'; tip.style.top=(e.clientY-b.top)+'px'; tip.classList.add('show');} else tip.classList.remove('show'); });
cv.addEventListener('pointerleave',()=>{set(-1,sel);tip.classList.remove('show');readout(sel);});
cta.addEventListener('click',()=>{ const n=WW.next(); if(n) WW.go(n.id); else note.textContent='The next page is still being drawn.'; });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',paintAll);
(document.fonts&&document.fonts.ready||Promise.resolve()).then(paintAll); paintAll();
if(WW.state.region && PC[WW.state.region.pc4]){
  const saved=WW.state.region;
  $('pc').value=saved.postcode||saved.pc4;
  const addressSelection=saved.addressBased
    ? {lat:saved.lat,lon:saved.lon,station:saved.station,distanceKm:saved.stationDistanceKm}
    : null;
  place(PC[saved.pc4],saved.pc4,$('pc').value,addressSelection);
}

/* ---------- Register pages ---------- */
WW.register({ id:'home', label:'Introduction', intro:true });
WW.register({ id:'location', label:'Location' });
WW.register({ id:'quiz', label:'Your course', onEnter:quizEnter });
WW.register({ id:'review', label:'Review your answers', onEnter:renderReviewPage });
WW.register({ id:'report', label:'Situation report', onEnter:renderReport });
WW.register({ id:'suggest', label:'Suggestions', onEnter:renderSuggestions });
WW.go('home');
$('start').addEventListener('click',()=>WW.go('location'));
$('toHome').addEventListener('click',()=>WW.go('home'));


/* ---------- Step 3 · Questionnaire ---------- */
const QS = questions.map(q=>({ch:q.chapter,id:q.id,t:q.text,type:q.type,unit:q.unit,opts:q.options,hint:q.hint,gate:q.gate,unl:q.unlimitedOption,year:q.year,showWhen:q.showWhen}));
const slug = x => x.toLowerCase().replace(/[^a-z]+/g,'');
const optionId = option => typeof option === 'string' ? slug(option) : option.id;
const optionLabel = option => typeof option === 'string' ? option : option.label;
function qField(q){
  if(q.type==='num') return `<label class="fld"><input class="line" type="number" min="${q.year?1991:0}" ${q.year?`max="${new Date().getFullYear()}" step="1" inputmode="numeric"`:'step="any" inputmode="decimal"'} name="${q.id}" aria-label="${q.t}"><span class="unit">${q.unit}</span></label>`+(q.unl?`<label class="chk"><input type="checkbox" name="${q.id}:unl"><span>Unlimited</span></label>`:'');
  if(q.type==='areas') return q.opts.map(o=>{const k=optionId(o),label=optionLabel(o); return `<div class="srow ar"><label class="plain"><span>${label}</span></label><span class="areaw"><input class="pct area" type="number" min="0" step="any" inputmode="decimal" name="${q.id}:${k}" aria-label="${label}, square metres"></span></div>`}).join('')
    +`<label class="chk"><input type="checkbox" name="${q.id}:unknown"><span>I don't know my areas – estimate them from the number of holes</span></label><p class="tot" aria-live="polite"></p>`;
  if(q.type==='split') return q.opts.map(o=>{const k=slug(o); return `<div class="srow"><label class="${q.gate?'chk':'plain'}">${q.gate?`<input type="checkbox" name="${q.id}:on:${k}">`:''}<span>${o}</span></label><span class="pctw"><input class="pct" type="number" min="0" max="100" step="1" inputmode="numeric" name="${q.id}:${k}" ${q.gate?'disabled':''} aria-label="${o}, percent"></span></div>`}).join('')
    +`<div class="sbar" aria-hidden="true">${q.opts.map((o,j)=>`<span class="s${j}"></span>`).join('')}</div><p class="tot" aria-live="polite"></p>`;
  if(q.type==='yni') return `<div class="yn"><label><input type="radio" name="${q.id}" value="yes"><span>Yes</span></label><label><input type="radio" name="${q.id}" value="no"><span>No</span></label><label><input type="radio" name="${q.id}" value="unknown"><span>Don't know</span></label></div>`;
  if(q.type==='choice') return `<div class="yn choice" role="group" aria-label="${q.t}">${q.opts.map(option=>`<label><input type="radio" name="${q.id}" value="${optionId(option)}"><span>${optionLabel(option)}</span></label>`).join('')}</div>`;
  return `<textarea class="ta" name="${q.id}" rows="3" aria-label="${q.t}"></textarea>`;
}
$('qform').innerHTML = QS.map((q,i)=>(q.ch?`<h3 class="ch">${q.ch}</h3>`:'')+`<div class="q" data-id="${q.id}"><span class="qn">${String(i+1).padStart(2,'0')}</span><div><h4>${q.t}</h4>${q.hint?`<p class="hint">${q.hint}</p>`:''}${qField(q)}${q.type!=='text'?`<button type="button" class="clr" data-clr="${q.id}" hidden>Clear answer</button>`:''}</div></div>`).join('')
  +`<div class="qgo"><button type="button" class="btn" id="qNext">Continue</button><span class="note" id="qNote" role="status"></span></div>`;

function readQ(q,fd){
  const g = n => fd.get(n);
  if(q.showWhen && g(q.showWhen.id)!==q.showWhen.answer) return {ok:true,blank:true,v:null};
  if(q.type==='num'){ if(q.unl && g(q.id+':unl')) return {ok:true,blank:false,v:'unlimited'}; const v=g(q.id), blank=v===''||v===null, parsed=blank?null:+v; const validYear=blank||!q.year||(Number.isInteger(parsed)&&parsed>=1991&&parsed<=new Date().getFullYear()); return {ok:(blank||parsed>=0)&&validYear, blank, v:parsed}; }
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
    if(q.type==='areas'){ const t=el.querySelector('.tot'); t.textContent=r.blank?'Optional: leave this empty to skip it.':r.v.unknown?'Areas will be estimated from the number of holes.':`Total: ${r.sum.toLocaleString('en-GB',{maximumFractionDigits:1})} m²`; t.classList.toggle('ok',!r.blank&&r.ok); }
    if(q.type==='split'){ q.opts.forEach((o,j)=>{ const v=r.v[o]||0; el.querySelectorAll('.sbar span')[j].style.width=Math.min(100,v)+'%'; });
      const t=el.querySelector('.tot'); t.textContent=r.blank?'Optional: leave this empty to skip it.':`Total: ${r.sum||0}% of 100%`; t.classList.toggle('ok',r.ok&&!r.blank); }
  });
  $('qCount').textContent=done; $('qBar').style.width=(done/QS.length*100)+'%';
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
function quizEnter(st){ restoreAnswers(st.answers||{}); const station=data.stations.stations[String(st.region?.station)]; $('qRegion').innerHTML = st.region ? `${st.region.name}<small style="display:block;margin-top:4px;font:400 .85rem var(--sans);color:var(--muted)">Postcode ${st.region.postcode}<br>${station?.name||'No KNMI station'}${Number.isFinite(st.region.stationDistanceKm)?`, ${st.region.stationDistanceKm} km away`:''}</small>` : ''; quizSync(); }
$('qform').addEventListener('input',quizSync); $('qform').addEventListener('change',quizSync);
$('qform').addEventListener('click',e=>{ const b=e.target.closest('.clr'); if(!b) return; const q=b.closest('.q'); q.querySelectorAll('input').forEach(i=>{ if(i.type==='checkbox'||i.type==='radio') i.checked=false; else i.value=''; }); q.querySelectorAll('select').forEach(x=>x.selectedIndex=0); quizSync(); });
let returnToReview = false;
$('qBack').addEventListener('click',()=>{ returnToReview=false; WW.go('location'); });
$('qNext').addEventListener('click',()=>{
  quizSync(); const bad=QS.find(q=>!QR[q.id].ok), note=$('qNote');
  if(bad){ const el=$('qform').querySelector(`[data-id="${bad.id}"]`); el.classList.add('bad'); el.scrollIntoView({behavior:'smooth',block:'center'}); note.textContent=bad.type==='split'?'The percentages in this question need to add up to 100. Fix them, or clear the question to skip it.':'Please enter a valid number, or clear the question to skip it.'; return; }
  if(returnToReview){ returnToReview=false; WW.go('review'); return; }
  const n=WW.next(); if(n) WW.go(n.id); else note.textContent='Thank you. Your answers are saved; the next step is still being drawn.';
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


/* ---------- Step 4 · Situation report ---------- */
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]);
const flagged = item => item.status === 'above' || item.status === 'wellAbove';

function checkDetails(item) {
  const estimated = item.estimated ? '<span class="tag">Estimated</span>' : '';
  if (item.id === 'totalUse' && item.value) {
    return `<p class="big">${formatNumber(item.value.consumptionM3)}<small>m³ per year</small></p>
      <p class="say">${formatNumber(item.value.consumptionMm)} mm over the irrigated area; ratio to selected need: ${item.value.ratio.toFixed(2)}; gap: ${formatNumber(item.value.gapM3)} m³.${item.value.consumptionKnownText?` Figure source: ${escapeHtml(item.value.consumptionKnownText)}.`:''}</p>
      <p class="rule">Need (${escapeHtml(item.basis)}): ${formatNumber(item.reference.selectedM3)} m³ (range ${formatNumber(item.range.low)}–${formatNumber(item.range.high)}); P50: ${formatNumber(item.reference.P50M3)} m³; P90: ${formatNumber(item.reference.P90M3)} m³.</p>`;
  }
  if (item.id === 'surfaceUse') {
    const rows = item.value.surfaces.map(surface => surface.status === 'notAssessed'
      ? `<tr><th>${escapeHtml(surface.surface)}</th><td colspan="3">Not assessed: ${escapeHtml(surface.reason)}</td></tr>`
      : `<tr><th>${escapeHtml(surface.surface)}</th><td>${formatNumber(surface.value.useM3)} m³ (${formatNumber(surface.value.useMm)} mm)</td><td>${formatNumber(surface.reference.selectedM3)} m³ (range ${formatNumber(surface.range.low)}–${formatNumber(surface.range.high)}); P50 ${formatNumber(surface.reference.P50Mm)} mm, P90 ${formatNumber(surface.reference.P90Mm)} mm</td><td>${escapeHtml(surface.status)}${surface.value.ratio!==undefined?` (ratio ${surface.value.ratio.toFixed(2)})`:''}</td></tr>`).join('');
    return `${estimated}<table><thead><tr><th>Surface</th><th>Use</th><th>Need and sensitivity range</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table><p class="say">Basis: ${escapeHtml(item.basis)}. ${escapeHtml(item.explanation)}</p>`;
  }
  if(item.id==='storage'&&item.value){
    const p50=item.value.P50,p90=item.value.P90;
    return `<p class="say">P50 self-sufficiency: ${formatNumber(p50.selfSufficiencyPct)}%; external shortfall ${formatNumber(p50.externalShortfallM3)} m³; overflow ${formatNumber(p50.overflowM3)} m³.</p>
      <p class="say">P90 self-sufficiency: ${formatNumber(p90.selfSufficiencyPct)}%; external shortfall ${formatNumber(p90.externalShortfallM3)} m³; overflow ${formatNumber(p90.overflowM3)} m³.</p>
      <p class="say">P90 capacity needed for 100% self-sufficiency: ${item.value.storageNeededForSelfSufficiencyM3===null?'not achievable':`${formatNumber(item.value.storageNeededForSelfSufficiencyM3)} m³`}.</p>${estimated}`;
  }
  if (item.id === 'sources' && item.value) {
    const rows = Object.entries(item.value).map(([source, share]) => `<li>${escapeHtml(source)}: ${share === null ? 'not provided' : `${formatNumber(share)}%`}</li>`).join('');
    return `<ul>${rows}</ul>${item.reason ? `<p class="say na">Not assessed: ${escapeHtml(item.reason)}</p>` : ''}<p class="say">${escapeHtml(item.explanation)}</p>`;
  }
  if (item.id === 'drought' && item.value) {
    return `<p class="say">${escapeHtml(item.explanation)}</p>`;
  }
  if (item.value && item.id === 'system') {
    return `<p class="say">${escapeHtml(item.explanation)}</p>`;
  }
  if (item.value && item.id === 'allowed') {
    return `<p class="big">${formatNumber(item.value.consumptionM3)}<small>m³ per year</small></p><p class="say">${escapeHtml(item.explanation)}</p>`;
  }
  return `${estimated}<p class="say">${escapeHtml(item.reason || item.explanation)}</p>`;
}

function generalReport(checks, region, climate) {
  const attention = checks.filter(flagged).length;
  const notAssessed = checks.filter(item => item.status === 'notAssessed').length;
  const station = data.stations.stations[String(region?.station)];
  const stationName = station?.name ?? climate?._meta?.stationName ?? (region?.station ? `KNMI station ${region.station}` : null);
  const total = checks.find(item => item.id === 'totalUse');
  const distanceWarning = Number.isFinite(region?.stationDistanceKm)
    && region.stationDistanceKm > stationDistanceWarningKm
    ? `The matched station is more than ${stationDistanceWarningKm} km away; local rainfall may differ, so model-based results are estimated.`
    : null;
  const soilUnits = total?.value?.soilUnits ?? [];
  const soilText = region?.soilUnit
    ? `Site soil unit ${escapeHtml(region.soilUnit)}.`
    : soilUnits.length === 1
      ? `Questionnaire maps the site to soil unit ${escapeHtml(soilUnits[0])}.`
      : 'Site soil is unknown; model results use the envelope across soil types.';
  const intro = attention
    ? `${attention} model-based use check${attention === 1 ? ' exceeds' : 's exceed'} the selected modelled-need bands. These bands are a team design choice, not a regulatory standard.`
    : 'No assessed model-based use check exceeds the selected modelled-need bands. These bands are a team design choice, not a regulatory standard.';
  const basis = total?.basis ?? 'P90';
  return `<div class="gen"><div><h3>Model summary</h3><p class="lead">${escapeHtml(intro)}${notAssessed ? ` ${notAssessed} check${notAssessed === 1 ? ' is' : 's are'} not assessed; each gives its reason below.` : ''}</p></div><div class="gtxt"><div class="gb"><h5>Location basis</h5><span class="tag">${stationName ? escapeHtml(stationName) : 'No station assigned'}</span><p>${Number.isFinite(region?.stationDistanceKm) ? `${formatNumber(region.stationDistanceKm)} km from the course.` : 'Station distance is not available.'} ${soilText}</p>${distanceWarning?`<span class="tag bad">${escapeHtml(distanceWarning)}</span>`:''}</div><div class="gb"><h5>Assessment basis</h5><span class="tag">${escapeHtml(basis)}</span><p>The model uses a matching consumption year when available; otherwise it compares with P90 and shows P50 alongside. No model equation or parameter is adjusted to change the result.</p></div></div></div>`;
}

function parameterRecordForPath(records, path) {
  return records.find(record => record.path === path);
}

function renderReportData(checks, region, totalUse, answers) {
  const records = parameterRecords(parameters, data.meta.sources);
  const placeholderPaths = [...new Set(checks.flatMap(item => item.placeholdersUsed ?? []))].sort();
  const placeholders = placeholderPaths.map(path => {
    const record = parameterRecordForPath(records, path);
    return `<li><code>${escapeHtml(path)}</code>${record ? ` — ${formatNumber(record.value)} ${escapeHtml(record.unit)}. ${escapeHtml(record.note)}` : ''}</li>`;
  }).join('') || '<li>None reported for this run.</li>';
  const assumptions = records
    .filter(record => record.status === 'assumption' && !record.source)
    .map(record => `<li><code>${escapeHtml(record.path)}</code> — ${formatNumber(record.value)} ${escapeHtml(record.unit)}. ${escapeHtml(record.note)}</li>`)
    .join('') || '<li>None.</li>';
  const station = data.stations.stations[String(region.station)];
  const stationName = station?.name ?? (region.station ? `KNMI station ${region.station}` : 'Not assigned');
  const questionnaireSoil = answers.soil?.answer ?? answers.soil ?? null;
  const mappedSoil = data.soils.questionnaireMap[questionnaireSoil] ?? null;
  const modelledSoils = totalUse?.value?.soilUnits ?? [];
  const soilUnit = region.soilUnit ?? mappedSoil;
  const soilDescription = soilUnit ? data.soils.units[soilUnit]?.name ?? '' : '';
  const soilSource = region.soilSource
    ? data.meta.sources[region.soilSource]?.title ?? region.soilSource
    : region.soilUnit ? 'Checked test-course record'
      : mappedSoil ? 'Questionnaire mapping in data/soils.json'
        : questionnaireSoil === 'clay' || questionnaireSoil === 'peat'
          ? 'Questionnaire answer; this soil type is not represented'
          : modelledSoils.length
            ? 'Site soil not known; model uses the available sandy soil units'
            : 'Site soil not known; no soil-based run is available';
  const soilValue = soilUnit
    ? `${escapeHtml(soilUnit)}${soilDescription ? ` — ${escapeHtml(soilDescription)}` : ''}`
    : questionnaireSoil === 'clay' || questionnaireSoil === 'peat'
      ? `${escapeHtml(questionnaireSoil)} (not modelled; ${modelledSoils.length ? 'sandy-soil envelope used' : 'no soil-based result available'})`
      : `Not known${modelledSoils.length ? `; modelled soils: ${modelledSoils.map(escapeHtml).join(', ')}` : ''}`;
  const groundwaterSource = data.meta.sources['bro-soil-map']?.title ?? 'bro-soil-map';
  const distance = Number.isFinite(region.stationDistanceKm)
    ? `${formatNumber(region.stationDistanceKm)} km`
    : 'not available';
  const recordHtml = `
    <dl class="provenance">
      <div><dt>KNMI station</dt><dd>${escapeHtml(stationName)} (${escapeHtml(String(region.station ?? ''))}); ${distance}. Source: KNMI station metadata.${region.addressBased ? ' Based on your address.' : ''}</dd></div>
      <div><dt>Soil</dt><dd>${soilValue}; ${escapeHtml(soilSource)}${region.soilCheckedOn ? `, checked ${escapeHtml(region.soilCheckedOn)}` : ''}.</dd></div>
      <div><dt>Groundwater class</dt><dd>${escapeHtml(region.gt || 'Not known')}${region.gt ? `; source: ${escapeHtml(groundwaterSource)}.` : '.'}</dd></div>
      <div><dt>Parameter version</dt><dd>${escapeHtml(parameters._meta.version)}.</dd></div>
    </dl>
    <h4>Placeholder parameters used</h4><ul>${placeholders}</ul>
    <h4>Team-choice assumptions (status “assumption”, no source)</h4><ul>${assumptions}</ul>`;
  const warning = Number.isFinite(region.stationDistanceKm) && region.stationDistanceKm > stationDistanceWarningKm
    ? `<p class="distance-warning">Station-distance warning: ${formatNumber(region.stationDistanceKm)} km exceeds ${formatNumber(stationDistanceWarningKm)} km; local rainfall may differ, so model-based checks are estimated.</p>`
    : '';
  return `<section class="report-data" aria-labelledby="report-data-title"><h3 id="report-data-title">Data and assumptions</h3>${warning}${recordHtml}</section>
    <section class="report-print-assumptions" aria-hidden="true"><h3>Data and assumptions</h3><p>${escapeHtml(stationName)}; ${distance}; soil ${soilValue} (${escapeHtml(soilSource)}); parameter version ${escapeHtml(parameters._meta.version)}. ${placeholderPaths.length} placeholder parameter path(s) used. See full report for notes.</p></section>`;
}

function printSuggestionSummary(plan) {
  const grouped = ['use', 'source'].map(stream => {
    const items = plan.fallback
      ? plan.generalPractices.filter(solution => solution.stream === stream).map(solution => ({ solution, addresses: [] }))
      : plan.categories[stream];
    return `<h4>${stream === 'use' ? 'Reduce water use' : 'Change water source'}</h4><ul>${items.map(item => {
      const solution = item.solution;
      const addresses = item.addresses.length
        ? ` — addresses: ${item.addresses.map(address => address.label).join(', ')}`
        : ' — general good practice';
      return `<li>${escapeHtml(solution.title)}${escapeHtml(addresses)}</li>`;
    }).join('')}</ul>`;
  }).join('');
  return `<section class="print-suggestions"><h3>Top suggestions</h3>${grouped}</section>`;
}

function downloadCsv(filename, contents) {
  const blob = new Blob([contents], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function renderReport(st) {
  const answers = st.answers || {};
  const region = st.region || {};
  const body = $('repBody');
  body.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'say';
  loading.textContent = 'Calculating…';
  body.appendChild(loading);
  let climate = null;
  let climateError = null;
  if (region.station) {
    try {
      climate = await loadClimate(region.station, parameters.season);
    } catch (error) {
      climateError = error;
    }
  }
  const checks = runChecks(answers, region, data, climate);
  const totalUse = checks.find(item => item.id === 'totalUse');
  const surfaceUse = checks.find(item => item.id === 'surfaceUse');
  const storage = checks.find(item => item.id === 'storage');
  const flaggedChecks = checks.filter(flagged);
  const assessed = checks.filter(item => item.status !== 'notAssessed');
  const station = data.stations.stations[String(region.station)];
  const stationName = station?.name ?? climate?._meta?.stationName ?? (region.station ? `KNMI station ${region.station}` : null);
  const activeFlags = new Set(checks.flatMap(item => item.flags));
  const suggestionPlan = buildSuggestionPlan(activeFlags, solutions, weights.suggestions, weights.suggestionFlagLabels);
  const jumpLinks = flaggedChecks.map(item => `<button data-go="f-${escapeHtml(item.id)}">${escapeHtml(item.title)}</button>`).join('');
  const validClimateDays = climate?.days?.filter(day => Number.isFinite(day.P_mm) && Number.isFinite(day.ETref_mm)) ?? [];
  const latestYear = validClimateDays.length
    ? Math.max(...validClimateDays.map(day => Number(day.date.slice(0, 4))))
    : null;
  const deficits = latestYear === null
    ? []
    : droughtFrequency(validClimateDays, parameters.droughtThresholdMm, latestYear, parameters.season).years;
  const resultRows = buildResultsRows(
    totalUse?.annualResults ?? [],
    deficits,
    answers.fairwayPractice?.answer ?? answers.fairwayPractice
  );
  body.innerHTML = `
    <div class="rhead"><h2>Situation <em>report</em></h2><div class="rmeta">Course in<strong>${escapeHtml(region.name)}</strong>Postcode ${escapeHtml(region.postcode || region.pc4 || 'not available')}<br>${stationName ? `${escapeHtml(stationName)}${Number.isFinite(region.stationDistanceKm) ? `, ${formatNumber(region.stationDistanceKm)} km away` : ''}<br>` : 'No KNMI station assigned<br>'}${new Date().toLocaleDateString('en-GB', { day:'numeric', month:'long', year:'numeric' })}<br>Parameter version ${escapeHtml(parameters._meta.version)}</div></div>
    ${renderReportHeadline(totalUse)}
    ${renderDryYearChart(totalUse, surfaceUse)}
    ${renderStorageSummary(storage)}
    ${printSuggestionSummary(suggestionPlan)}
    ${climateError ? `<p class="say na" role="alert">Climate data could not be loaded: ${escapeHtml(climateError.message)}</p>` : ''}
    <section class="report-detailed" aria-labelledby="report-checks-title">
      <div class="rsum"><div><b>${assessed.length}</b><span>checks assessed</span></div><div class="hot"><b>${flaggedChecks.length}</b><span>above the selected-need bands</span></div><div><b>${checks.length - assessed.length}</b><span>not assessed, with reasons</span></div>${jumpLinks ? `<div><span>Jump to</span><div class="chips">${jumpLinks}</div></div>` : ''}</div>
      ${generalReport(checks, region, climate)}
      <h3 id="report-checks-title" class="report-checks-title">Detailed checks</h3>
      ${checks.map((item, index) => `<article class="f ${flagged(item) ? 'flag' : ''}" id="f-${escapeHtml(item.id)}"><span class="fnum">${String(index + 1).padStart(2, '0')}</span><div class="fl"><h4>${escapeHtml(item.title)}</h4><p class="rule">${escapeHtml(item.explanation)}</p></div><div class="fr"><span class="tag ${flagged(item) ? 'bad' : ''}">${item.status === 'notAssessed' ? 'Not assessed' : item.status === 'info' ? 'Context' : item.status === 'wellAbove' ? 'Well above' : item.status === 'above' ? 'Above' : 'On target'}</span>${checkDetails(item)}</div></article>`).join('')}
    </section>
    ${renderReportData(checks, region, totalUse, answers)}
    <div class="report-actions"><button class="btn ghost" id="rEdit">Edit your answers</button><button class="btn ghost" id="rPrint">Print or save as PDF</button><button class="btn ghost" id="exportInputs">Export inputs.csv</button><button class="btn ghost" id="exportResults">Export results_by_year.csv</button><button class="btn ghost" id="exportParameters">Export parameters.csv</button><button class="btn" id="rNext">See suggestions</button></div>`;
  $('rEdit').onclick = () => WW.go('quiz');
  $('rPrint').onclick = () => window.print();
  $('rNext').onclick = () => { const next = WW.next(); if (next) WW.go(next.id); };
  $('exportInputs').onclick = () => downloadCsv('inputs.csv', buildInputsCsv(questions, answers));
  $('exportResults').onclick = () => downloadCsv('results_by_year.csv', buildResultsByYearCsv(resultRows));
  $('exportParameters').onclick = () => downloadCsv('parameters.csv', buildParametersCsv(parameters, data.meta.sources));
  document.querySelectorAll('[data-go]').forEach(button => button.onclick = () => $(button.dataset.go).scrollIntoView({ behavior:'smooth', block:'start' }));
  document.querySelectorAll('[data-go-question]').forEach(button => button.onclick = () => {
    WW.go('quiz');
    $('qform').querySelector(`[data-id="${button.dataset.goQuestion}"]`)?.scrollIntoView({ behavior:'smooth', block:'center' });
  });
}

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
  let climateError=null;
  if(region.station){
    try{ climate=await loadClimate(region.station,parameters.season); }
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
   <div class="rhead"><h2>Suggested <em>next moves</em></h2><div class="rmeta">For a course in<strong>${escapeHtml(region.name)}</strong>${station?`${escapeHtml(station.name)}${Number.isFinite(region.stationDistanceKm)?`, ${formatNumber(region.stationDistanceKm)} km away`:''}<br>`:''}${nFlag} relevant signal${nFlag===1?'':'s'}</div></div>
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
  document.querySelectorAll('.tabs button').forEach(button=>button.onclick=()=>{ document.querySelectorAll('.tabs button').forEach(item=>item.classList.toggle('on',item===button));
    document.querySelectorAll('.dbi').forEach(details=>details.hidden=button.dataset.f!=='all'&&details.dataset.stream!==button.dataset.f); });
  $('dbToggle').onclick=event=>{ const wrapper=$('dbWrap'),open=wrapper.hidden; wrapper.hidden=!open; event.currentTarget.setAttribute('aria-expanded',open); event.currentTarget.textContent=open?'Hide the full solution database':'Show the full solution database'; };
  $('sBack').onclick=()=>WW.go('report'); $('sPrint').onclick=()=>window.print();
}

// Hand-wobbled ripples behind the introduction
(function(){ let out=''; const cx=300, cy=300;
  for(let r=0;r<11;r++){ const R0=30+r*26; let d='';
    for(let i=0;i<=72;i++){ const t=i/72*Math.PI*2, k=1+.06*Math.sin(t*3+r*.7)+.04*Math.sin(t*5-r*1.3)+.02*Math.sin(t*9+r);
      d+=(i?'L':'M')+(cx+Math.cos(t)*R0*k+r*3).toFixed(1)+' '+(cy+Math.sin(t)*R0*k*.92).toFixed(1); }
    out+=`<path d="${d}Z" style="stroke:${r===6?'var(--accent)':'currentColor'}" stroke-width="${r===6?1.8:1}" opacity="${(.9-r*.05).toFixed(2)}"/>`; }
  $('ripples').innerHTML=out; })();
/* To add a page later:
   1. WW.register({ id:'soil', label:'Soil and turf', html:'<div class="wrap">…</div>', onEnter:(state)=>{ … state.region … } });
   2. The progress dots and the Continue button pick it up automatically. */
}
