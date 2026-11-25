import { createRouter } from '../../app/router.js';
import { renderWarningBanner } from '../components/warning.js';
import { save, state } from '../../app/state.js';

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
const SOILNAME = postcodes.soilLetters;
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

// Dikes drawn as lines across the open water, with a label set along each one
$('dikes').innerHTML = DIKES.map(d=>{ const [x1,y1]=px(d.a),[x2,y2]=px(d.b), ang=Math.atan2(y2-y1,x2-x1)*180/Math.PI, mx=(x1+x2)/2, my=(y1+y2)/2;
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="${d.w}" stroke-linecap="round"/>`+
         `<text transform="translate(${mx} ${my}) rotate(${ang})" text-anchor="middle" dy="${d.name==='Afsluitdijk'?-5:-4}" font-size="${d.size}">${d.name}</text>`; }).join('');

function readout(i){ $('readName').textContent = i<0?'':U[i].name; $('readType').textContent = i<0?'Enter a postcode to place your course':(U[i].hh?'Hoogheemraadschap':'Waterschap'); }
function hit(e){ const b=cv.getBoundingClientRect(), x=Math.floor((e.clientX-b.left)/b.width*W), y=Math.floor((e.clientY-b.top)/b.height*H);
  return x<0||y<0||x>=W||y>=H?-1:label[y*W+x]; }

// Look a postcode up, show it on the map and store the region details for the rest of the tool
function place(r,pc4,shown){
  const w=U[r.waterschap], soil=SOILNAME[r.soilLetter];
  WW.state.region = {name:w.name, ws:w.name, hh:w.hh, drought:w.drought, soil, soilEstimate:postcodes._meta.soilEstimate, postcode:shown, pc4, lat:r.lat, lon:r.lon, i:w.i};
  save();
  set(-1,w.i); readout(w.i);
  const [x,y]=px([r.lon,r.lat]); pin.style.left=(x/MW*100)+'%'; pin.style.top=(y/MH*100)+'%';
  pin.classList.remove('show'); void pin.offsetWidth; pin.classList.add('show');
  $('fWs').textContent=w.name; $('fWsT').textContent=w.hh?'Hoogheemraadschap':'Waterschap';
  $('fSoil').textContent=soil; $('fSoilT').textContent=postcodes._meta.soilEstimate?'Regional estimate':'Bodemkaart (BRO)';
  $('fDry').textContent=w.drought; found.hidden=false;
  cta.disabled=false; cta.textContent=`Continue with ${shown}`; note.textContent='';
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

cv.addEventListener('pointermove',e=>{ const i=hit(e); if(i!==hover){set(i,sel);} readout(i>=0?i:sel);
  if(i>=0){const b=cv.getBoundingClientRect(); tip.textContent=U[i].name; tip.style.left=(e.clientX-b.left)+'px'; tip.style.top=(e.clientY-b.top)+'px'; tip.classList.add('show');} else tip.classList.remove('show'); });
cv.addEventListener('pointerleave',()=>{set(-1,sel);tip.classList.remove('show');readout(sel);});
cta.addEventListener('click',()=>{ const n=WW.next(); if(n) WW.go(n.id); else note.textContent='The next page is still being drawn.'; });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',paintAll);
(document.fonts&&document.fonts.ready||Promise.resolve()).then(paintAll); paintAll();
if(WW.state.region && PC[WW.state.region.pc4]){ const saved=WW.state.region; $('pc').value=saved.postcode||saved.pc4; place(PC[saved.pc4],saved.pc4,$('pc').value); }

/* ---------- Register pages ---------- */
WW.register({ id:'home', label:'Introduction', intro:true });
WW.register({ id:'location', label:'Location' });
WW.register({ id:'quiz', label:'Your course', onEnter:quizEnter });
WW.register({ id:'report', label:'Situation report', onEnter:renderReport });
WW.register({ id:'suggest', label:'Suggestions', onEnter:renderSuggestions });
WW.go('home');
$('start').addEventListener('click',()=>WW.go('location'));
$('toHome').addEventListener('click',()=>WW.go('home'));


/* ---------- Step 3 · Questionnaire ---------- */
const QS = questions.map(q=>({ch:q.chapter,id:q.id,t:q.text,type:q.type,unit:q.unit,opts:q.options,hint:q.hint,gate:q.gate,unl:q.unlimitedOption,sub:q.suboptions}));
const slug = x => x.toLowerCase().replace(/[^a-z]+/g,'');
function qField(q){
  if(q.type==='num') return `<label class="fld"><input class="line" type="number" min="0" step="any" inputmode="decimal" name="${q.id}" aria-label="${q.t}"><span class="unit">${q.unit}</span></label>`+(q.unl?`<label class="chk"><input type="checkbox" name="${q.id}:unl"><span>Unlimited</span></label>`:'');
  if(q.type==='areas') return q.opts.map(o=>{const k=slug(o); return `<div class="srow ar"><label class="plain"><span>${o}</span></label><span class="areaw"><input class="pct area" type="number" min="0" step="any" inputmode="decimal" name="${q.id}:${k}" aria-label="${o}, square metres"></span></div>`}).join('')+`<p class="tot" aria-live="polite"></p>`;
  if(q.type==='split') return q.opts.map(o=>{const k=slug(o); return `<div class="srow"><label class="${q.gate?'chk':'plain'}">${q.gate?`<input type="checkbox" name="${q.id}:on:${k}">`:''}<span>${o}</span></label><span class="pctw"><input class="pct" type="number" min="0" max="100" step="1" inputmode="numeric" name="${q.id}:${k}" ${q.gate?'disabled':''} aria-label="${o}, percent"></span></div>`}).join('')
    +`<div class="sbar" aria-hidden="true">${q.opts.map((o,j)=>`<span class="s${j}"></span>`).join('')}</div><p class="tot" aria-live="polite"></p>`;
  if(q.type==='yn') return `<div class="yn"><label><input type="radio" name="${q.id}" value="yes"><span>Yes</span></label><label><input type="radio" name="${q.id}" value="no"><span>No</span></label></div>`
    +(q.sub?`<div class="sub" hidden><select class="sel" name="${q.id}:type" aria-label="Type of storage buffer"><option value="">Choose a type</option>${q.sub.map(o=>`<option>${o}</option>`).join('')}</select></div>`:'');
  return `<textarea class="ta" name="${q.id}" rows="3" aria-label="${q.t}"></textarea>`;
}
$('qform').innerHTML = QS.map((q,i)=>(q.ch?`<h3 class="ch">${q.ch}</h3>`:'')+`<div class="q" data-id="${q.id}"><span class="qn">${String(i+1).padStart(2,'0')}</span><div><h4>${q.t}</h4>${q.hint?`<p class="hint">${q.hint}</p>`:''}${qField(q)}${q.type!=='text'?`<button type="button" class="clr" data-clr="${q.id}" hidden>Clear answer</button>`:''}</div></div>`).join('')
  +`<div class="qgo"><button type="button" class="btn" id="qNext">Continue</button><span class="note" id="qNote" role="status"></span></div>`;

function readQ(q,fd){
  const g = n => fd.get(n);
  if(q.type==='num'){ if(q.unl && g(q.id+':unl')) return {ok:true,blank:false,v:'unlimited'}; const v=g(q.id), blank=v===''||v===null; return {ok:blank||+v>=0, blank, v:blank?null:+v}; }
  if(q.type==='split'){ const v={}; let sum=0,n=0,any=false;
    q.opts.forEach(o=>{ const k=slug(o); if(q.gate && !g(`${q.id}:on:${k}`)) return; const p=g(`${q.id}:${k}`), has=p!==''&&p!==null; if(has) any=true; v[o]=has?+p:0; sum+=v[o]; n++; });
    if(q.gate ? n===0 : !any) return {ok:true,blank:true,v:{},sum:0};
    return {ok:Math.abs(sum-100)<.01, blank:false, v, sum}; }
  if(q.type==='areas'){ const v={}; let sum=0,any=false,ok=true;
    q.opts.forEach(o=>{ const p=g(`${q.id}:${slug(o)}`), has=p!==''&&p!==null; v[o]=has?+p:null; if(has){ any=true; sum+=+p; if(+p<0) ok=false; } });
    return {ok, blank:!any, v, sum}; }
  if(q.type==='yn'){ const a=g(q.id), t=g(q.id+':type'); return {ok:true, blank:!a, v:{answer:a||null, type:a==='yes'?(t||null):null}}; }
  const v=(g(q.id)||'').trim(); return {ok:true, blank:!v, v, filled:!!v};
}
let QR = {};
function quizSync(){
  const f=$('qform'), E=f.elements;
  QS.filter(q=>q.gate).forEach(q=>{
    const boxes=q.opts.map(o=>E[`${q.id}:on:${slug(o)}`]), on=boxes.filter(b=>b.checked);
    q.opts.forEach((o,j)=>{ const p=E[`${q.id}:${slug(o)}`]; p.disabled=!boxes[j].checked; if(!boxes[j].checked) p.value=''; });
    if(on.length===1){ const p=E[on[0].name.replace(':on:',':')]; if(!p.value) p.value=100; }
  });
  QS.filter(q=>q.unl).forEach(q=>{ E[q.id].disabled = E[q.id+':unl'].checked; });
  QS.filter(q=>q.sub).forEach(q=>{ f.querySelector(`[data-id="${q.id}"] .sub`).hidden = E[q.id].value!=='yes'; });
  const fd=new FormData(f); let done=0; QR={};
  QS.forEach(q=>{ const r=readQ(q,fd); QR[q.id]=r; const el=f.querySelector(`[data-id="${q.id}"]`); const d=q.type==='text'?r.filled:!r.blank;
    el.classList.toggle('done',!!d&&r.ok); if(d) done++; if(r.ok) el.classList.remove('bad'); const cb=el.querySelector('.clr'); if(cb) cb.hidden=!d;
    if(q.type==='areas'){ const t=el.querySelector('.tot'); t.textContent=r.blank?'Optional: leave this empty to skip it.':`Total: ${r.sum.toLocaleString('en-GB',{maximumFractionDigits:1})} m²`; t.classList.toggle('ok',!r.blank&&r.ok); }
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
    } else if(q.type==='areas' || q.type==='split'){
      q.opts.forEach(option=>{
        const key=slug(option), optionValue=value[option];
        if(q.gate){
          const checked=optionValue!==undefined;
          elements[`${q.id}:on:${key}`].checked=checked;
          elements[`${q.id}:${key}`].disabled=!checked;
        }
        if(optionValue!==undefined && optionValue!==null) elements[`${q.id}:${key}`].value=String(optionValue);
      });
    } else if(q.type==='yn'){
      const answer=value.answer;
      if(answer) elements[`${q.id}`].value=answer;
      if(value.type && q.sub) elements[`${q.id}:type`].value=value.type;
    } else if(q.type==='text') elements[q.id].value=String(value);
  });
  answersRestored=true;
}
function quizEnter(st){ restoreAnswers(st.answers||{}); $('qRegion').innerHTML = st.region ? `${st.region.name}<small style="display:block;margin-top:4px;font:400 .85rem var(--sans);color:var(--muted)">Postcode ${st.region.postcode}<br>${st.region.soil} soil, ${st.region.drought.toLowerCase()} drought risk</small>` : ''; quizSync(); }
$('qform').addEventListener('input',quizSync); $('qform').addEventListener('change',quizSync);
$('qform').addEventListener('click',e=>{ const b=e.target.closest('.clr'); if(!b) return; const q=b.closest('.q'); q.querySelectorAll('input').forEach(i=>{ if(i.type==='checkbox'||i.type==='radio') i.checked=false; else i.value=''; }); q.querySelectorAll('select').forEach(x=>x.selectedIndex=0); quizSync(); });
$('qBack').addEventListener('click',()=>WW.go('location'));
$('qNext').addEventListener('click',()=>{
  quizSync(); const bad=QS.find(q=>!QR[q.id].ok), note=$('qNote');
  if(bad){ const el=$('qform').querySelector(`[data-id="${bad.id}"]`); el.classList.add('bad'); el.scrollIntoView({behavior:'smooth',block:'center'}); note.textContent=bad.type==='split'?'The percentages in this question need to add up to 100. Fix them, or clear the question to skip it.':'Please enter a valid number, or clear the question to skip it.'; return; }
  const n=WW.next(); if(n) WW.go(n.id); else note.textContent='Thank you. Your answers are saved; the next step is still being drawn.';
});


/* ---------- Step 4 · Situation report ---------- */
// Reference values. Water is measured in mm per year: 1 mm = 1 litre per m² = 1 m³ per 1,000 m².
// No margin is applied to the three per-area references; a course is flagged when it is above the reference.
const legacyReferences = parameters.legacyReferences;
const REF = { usage:{ref:legacyReferences.usage.ref.value}, spph:{ref:legacyReferences.sprayersPerHectare.ref.value}, spray:{ref:legacyReferences.sprayingDays.ref.value,tol:legacyReferences.sprayingDays.tolerance.value}, age:{ref:legacyReferences.systemAge.ref.value}, dist:Object.fromEntries(Object.entries(legacyReferences.distributionMmPerYear).map(([name,value])=>[name,value.value])) };
// Sandy soil holds less water, so courses on sand are allowed more: the usage and distribution references are raised by 1600/1100 (the earlier 1,100 to 1,600 m³ per hole step).
// Buffer: a course is only flagged once it is more than 10% above the reference for water usage (total and per surface).
const BUF = legacyReferences.bufferFactor.value;
const SAND_FACTOR = legacyReferences.sandReferenceFactor.value;
function refsFor(region){ const sand=!!region&&/sand/i.test(region.soil||''), k=sand?SAND_FACTOR:1;
  return { sand, k, usage:{ref:REF.usage.ref*k}, dist:Object.fromEntries(Object.entries(REF.dist).map(([n,v])=>[n,v*k])) }; }
const DROUGHT_TXT = 'Your course is situated in an area at higher risk of droughts. Make sure your course is prepared for longer periods of drought. This risk also means that your Waterschap is more likely to restrict your water usage.';
const SRC_RANK = legacyReferences.sourceRank;
const nfmt = new Intl.NumberFormat('en-GB',{maximumFractionDigits:1}), nf = v => nfmt.format(v), nf0 = v => Math.round(v).toLocaleString('en-GB');
function gauge(v,ref,lim,flag){ const max=(Math.max(v,lim||ref)*1.25)||1;
  return `<div class="gauge"><i class="${flag?'bad':''}" style="width:${Math.min(100,v/max*100)}%"></i><b style="left:${ref/max*100}%"></b>${lim?`<b class="lim" style="left:${lim/max*100}%"></b>`:''}</div>`; }
const has = v => v!==null && v!==undefined && v!=='' && !Number.isNaN(v);
const metric = (v,unit,ref,lim,flag,say) => v===null
  ? `<p class="say">This can’t be calculated yet.</p>`
  : `<p class="big">${nf(v)}<small>${unit}</small></p>${gauge(v,ref,lim,flag)}<p class="say ${flag?'hit':''}">${say}</p>`;

const SURF = [['Greens','Greens'],['Tees','Tees'],['Fairways','Fairways'],['Other','Other']];
// Surface areas in m². Tees, fairways and greens are needed for a total; "Other" counts as 0 when left empty.
function areasOf(A){ const a=A.areas||{}, g=k=>has(a[k])&&+a[k]>0?+a[k]:null;
  const known=!!(g('Greens')&&g('Tees')&&g('Fairways'));
  return { a:Object.fromEntries(SURF.map(([k])=>[k,g(k)])), total:known?SURF.reduce((t,[k])=>t+(g(k)||0),0):null }; }
function makeReport(A,region){
  const ar=areasOf(A), ha=ar.total?ar.total/10000:null, cons=has(A.consumption)?+A.consumption:null, D=A.distribution||{}, S = A.sources||{}, F = [], RF=refsFor(region), sandNote=RF.sand?` Sandy soil: the reference is raised by ${Math.round((SAND_FACTOR-1)*100)}% (×${SAND_FACTOR.toFixed(2)}).`:'';
  // 1 · water use per m² (mm per year)
  { const r=RF.usage, lim=r.ref*BUF, v=ar.total&&cons!==null?cons/ar.total*1000:null, flag=v!==null&&v>lim;
  F.push({id:'usage', name:'Water usage per m²', val:v, flag, rule:`Reference: ${nf0(r.ref)} mm of water per m² per year (1 mm = 1 litre per m²).${sandNote} Flagged when your course is more than ${Math.round((BUF-1)*100)}% above it (over ${nf0(lim)} mm).`,
      body:metric(v,'mm per m² per year',r.ref,lim,flag, v===null?'':`Based on ${nf(cons)} m³ over ${nf(ha)} ha. `+(flag?`That is ${nf0(v-r.ref)} mm (${nf0((v/r.ref-1)*100)}%) above the reference, beyond the 10% buffer. <strong>Overall water usage should be lowered.</strong>`:(v>r.ref?`Slightly above the reference, but within the 10% buffer (up to ${nf0(lim)} mm). Water usage is in good shape.`:'At or below the reference. Water usage is in good shape.')))}); }
  // 2 · sprayers per hectare
  { const r=REF.spph, v=ha&&has(A.sprayers)?A.sprayers/ha:null, flag=v!==null&&v>r.ref;
    F.push({id:'spph', name:'Sprayers per hectare', val:v, flag, rule:`Reference: ${r.ref} sprayers per hectare. Flagged when your course has more.`,
      body:metric(v,'sprayers per hectare',r.ref,null,flag, flag?'The number of sprayers points to an <strong>inefficient system</strong>.':'The number of sprayers is in line with the reference.')}); }
  // 3 · amount of spraying
  { const r=REF.spray, v=+A.sprayDays, flag=v>r.ref+r.tol;
    F.push({id:'spray', name:'How much spraying', flag, rule:`Reference: ${r.ref} days and nights of spraying per year. Flagged when more than ${r.tol} above it (over ${r.ref+r.tol}).`,
      body:metric(v,'days and nights',r.ref,r.ref+r.tol,flag, flag?'The quantity of spraying points to an <strong>inefficient system</strong>.':'The quantity of spraying is in line with the reference.')}); }
  // 4 · system age
  { const r=REF.age, v=+A.age, flag=v>r.ref;
    F.push({id:'age', name:'Age of pumps and pipes', flag, rule:`Reference: ${r.ref} years. Flagged when the system is older.`,
      body:metric(v,'years old',r.ref,null,flag, flag?'System age is a <strong>limiting factor</strong>, and the system might need replacing.':'The system is within the reference age.')}); }
  // 5 · spraying distribution: water per surface in mm per year = share of the water x consumption / area of that surface
  { const R=RF.dist, mm={}, bad={}, msgs=[]; let any=false;
    SURF.forEach(([k])=>{ const area=ar.a[k], p=D[k], v=cons!==null&&area&&has(p)?cons*(p/100)/area*1000:null; mm[k]=v; if(v!==null){ any=true; if(v>R[k]*BUF) bad[k]=true; } });
    const MSG={Greens:'Greens are being sprayed too much.',Tees:'Tees are being sprayed too much.',Fairways:'Fairways are being sprayed too much.',Other:'Too much water is being used for miscellaneous purposes.'};
    ['Fairways','Greens','Tees','Other'].forEach(k=>{ if(bad[k]) msgs.push(MSG[k]); });
    const flag=msgs.length>0, vals=SURF.map(([k])=>mm[k]).filter(v=>v!==null), max=Math.max(...vals,...Object.values(R).map(v=>v*BUF))*1.15;
    F.push({id:'dist', name:'Spraying distribution', mm, bad, flag, rule:`Reference, in mm per year: greens ${nf0(R.Greens)}, tees ${nf0(R.Tees)}, fairways ${nf0(R.Fairways)}, other ${nf0(R.Other)}. ${sandNote} Flagged when a surface receives more than 10% above its reference.`,
      body:SURF.map(([k,l])=>`<div class="drow ${bad[k]?'bad':''}"><span>${l}</span><div class="gauge"><i class="${bad[k]?'bad':''}" style="width:${mm[k]===null?0:mm[k]/max*100}%"></i><b style="left:${R[k]/max*100}%"></b><b class="lim" style="left:${R[k]*BUF/max*100}%"></b></div><span>${mm[k]===null?'not given':nf0(mm[k])+' mm'} <small>(ref ${nf0(R[k])}, flag over ${nf0(R[k]*BUF)})</small></span></div>`).join('')
        +(flag?msgs.map(m=>`<p class="say hit">${m}</p>`).join(''):'<p class="say">The distribution is in line with the reference.</p>')
        +(vals.length<4?'<p class="say na">A surface without an area, or without a share of the water, is not compared.</p>':'')}); }
  // 6 · water sources
  { const used=SRC_RANK.filter(x=>S[x]!==undefined), drink=used.includes('Drinking water'), surf=used.includes('Surface water'), flag=drink||surf, say=[];
    if(drink) say.push('Drinking water is used. This is <strong>highly wasteful</strong>, and a change in the system is required.');
    if(surf) say.push('Surface water is used. This <strong>could be harmful to the environment</strong>, and it is highly subject to restrictions.');
    if(!flag&&used.length) say.push(`Only ${used.map(x=>x.toLowerCase()).join(' and ')} ${used.length>1?'are':'is'} used: the water source being used is <strong>good</strong>.`);
    F.push({id:'src', name:'Water sources', flag, rule:'Ranked best to worst: treated effluent, groundwater, surface water, drinking water. Any use of drinking or surface water is flagged.',
      body:`<ol class="ladder">${SRC_RANK.map((x,i)=>`<li class="${S[x]!==undefined?'use':''} ${S[x]!==undefined&&(x==='Drinking water'||x==='Surface water')?'bad':''}"><span>${i+1}</span><b>${x}</b><em>${S[x]!==undefined?S[x]+'% of supply':'Not used'}</em></li>`).join('')}</ol>`+say.map(m=>`<p class="say ${flag?'hit':''}">${m}</p>`).join('')}); }
  // 7 · data-driven irrigation
  { const yes=A.smart&&A.smart.answer==='yes', flag=!yes;
    F.push({id:'smart', name:'Data-driven irrigation', flag, rule:'Reference: yes. Flagged when no smart, data-driven system decides sprinkler use.',
      body:`<p class="big">${yes?'Yes':'No'}</p><p class="say ${flag?'hit':''}" style="margin-top:14px">${yes?'Sprinkler use is decided by a smart, data-driven system. This matches the reference.':'This needs to be <strong>addressed to improve the efficiency</strong> of the irrigation.'}</p>`}); }
  // anything that depends on an unanswered question is left out of the comparison
  const NA={usage:!(ar.total&&cons!==null), spph:!(ha&&has(A.sprayers)), spray:!has(A.sprayDays), age:!has(A.age), dist:!Object.values(F.find(f=>f.id==='dist').mm).some(v=>v!==null), src:!Object.keys(S).length, smart:!(A.smart&&A.smart.answer)};
  const WHY={usage:'water use per m² needs the yearly consumption and the surface areas of tees, fairways and greens, and one of them was left blank.', spph:'sprayers per hectare needs the number of sprayers and the surface areas of tees, fairways and greens, and one of them was left blank.', spray:'the number of days and nights of spraying was left blank.', age:'the age of the pumps and pipes was left blank.', dist:'it needs the yearly consumption, the distribution of water and the surface areas, and too much of that was left blank.', src:'no water sources were given.', smart:'this question was left blank.'};
  F.forEach(f=>{ f.na=NA[f.id]; if(f.na){ f.flag=false; f.bad={}; f.body=`<p class="say na">Not assessed: ${WHY[f.id]}</p>`; } });
  return F;
}
function generalReport(A,F,region){
  const by=id=>F.find(f=>f.id===id), fl=id=>by(id).flag, S=A.sources||{}, R=Object.assign({},REF,refsFor(region)), ar=areasOf(A), ha=ar.total?ar.total/10000:null;
  const eff=[], use=[], src=[];
  // efficiency
  if(fl('spph')) eff.push(`With ${nf(by('spph').val)} sprayers per hectare against a reference of ${R.spph.ref}, the layout points to an inefficient system. Check whether every sprayer is needed and whether coverage overlaps.`);
  if(fl('spray')) eff.push(`Sprayers were active on ${nf(A.sprayDays)} days and nights, ${nf(A.sprayDays-R.spray.ref)} more than the reference of ${R.spray.ref}. That quantity of spraying also points to an inefficient system.`);
  if(fl('age')) eff.push(`At ${nf(A.age)} years old the pumps and pipes are past the ${R.age.ref}-year reference. System age is now a limiting factor, and replacement should be planned.`);
  if(fl('dist')){ const d=by('dist'), lab={Greens:'Greens',Tees:'Tees',Fairways:'Fairways'};
    ['Fairways','Greens','Tees'].forEach(k=>{ if(d.bad[k]) eff.push(`${lab[k]} receive ${nf0(d.mm[k])} mm of water a year against a reference of ${nf0(R.dist[k])} mm, so they are being sprayed too much.`); });
    if(d.bad.Other) eff.push(`Other areas receive ${nf0(d.mm.Other)} mm of water a year, where the reference is ${nf0(R.dist.Other)} mm. Too much water is being used outside greens, tees and fairways.`); }
  if(fl('smart')) eff.push('There is no smart, data-driven control of the sprinklers. Without it, irrigation can’t follow actual need, so adding it would improve irrigation efficiency.');
  // total use
  const u=by('usage');
  if(u.na) use.push('Total use can’t be compared with the reference because the yearly consumption or the surface areas were left blank.');
  else if(u.flag) use.push(`The course uses ${nf(u.val)} mm of water per m² a year (${nf(A.consumption)} m³ over ${nf(ha)} ha), ${nf0(u.val-R.usage.ref)} mm above the reference of ${nf0(R.usage.ref)} mm${refsFor(region).sand?' (raised for sandy soil)':''}. Overall water usage should be lowered${eff.length?'. The efficiency measures above are the natural place to start':''}.`);
  else use.push(`At ${nf(u.val)} mm per m² a year (${nf(A.consumption)} m³ in total), use is within the 10% buffer around the reference of ${nf0(R.usage.ref)} mm${refsFor(region).sand?' (raised for sandy soil)':''}. The aim here is to hold that level.`);
  if(typeof A.allowed==='number' && A.consumption>A.allowed) use.push(`Annual consumption is also above the ${nf(A.allowed)} m³ you are currently allowed to extract. Check this with ${region?region.ws:'your waterschap'}.`);
  // sources
  const dw=S['Drinking water']!==undefined, sw=S['Surface water']!==undefined;
  if(dw) src.push(`Drinking water makes up ${S['Drinking water']}% of supply. This is highly wasteful, and a change in the system is required.`);
  if(sw) src.push(`Surface water makes up ${S['Surface water']}% of supply. It could be harmful to the environment and is highly subject to restrictions.`);
  if(dw||sw) src.push('The preferred sources, in order, are treated effluent and then groundwater. Shifting the supply towards them is the improvement to aim for.');
  else if(Object.keys(S).length) src.push(`The supply comes only from ${Object.keys(S).map(x=>x.toLowerCase()).join(' and ')}, ${Object.keys(S).length>1?'which are the two best-ranked sources':'one of the two best-ranked sources'}. The water source being used is good.`);
  else src.push('No water sources were given, so this area couldn’t be assessed.');
  const bad=[fl('spph')||fl('spray')||fl('age')||fl('dist')||fl('smart')?'efficiency':null, fl('usage')?'total use':null, fl('src')?'water sources':null].filter(Boolean);
  const lead0=bad.length?`The course needs improvement in ${bad.length>1?bad.slice(0,-1).join(', ')+' and '+bad.slice(-1):bad[0]}. Each is covered below. Because rules are set per waterschap, confirm any change with ${region?region.ws:'your waterschap'} first.`
    :'On every measure compared, the course is in line with the reference. The points below are about holding that position.';
  const nas=F.filter(f=>f.na).length, lead=lead0+(nas?` ${nas} area${nas>1?'s were':' was'} not assessed because the question${nas>1?'s were':' was'} left blank.`:'');
  const blk=(t,flag,arr,ok,na)=>`<div class="gb"><h5>${t}</h5><span class="tag ${flag?'bad':''}">${na?'Not assessed':flag?'Needs improvement':'In good shape'}</span>${(arr.length?arr:[ok]).map(x=>`<p>${x}</p>`).join('')}</div>`;
  const effIds=['spph','spray','age','dist','smart'], effNa=effIds.filter(id=>by(id).na).length, effFlag=eff.length>0;
  const effOk=effNa===effIds.length?'None of the efficiency questions were answered, so this area couldn’t be assessed.':effNa?'Everything that was answered sits within the reference. Keep monitoring it so it stays there.':'Sprayers, spraying, system age, distribution and control all sit within the reference. Keep monitoring them so they stay there.';
  const overAllowed=typeof A.allowed==='number'&&A.consumption>A.allowed;
  return `<div class="gen"><div><h3>General report</h3><p class="lead">${lead}</p></div><div class="gtxt">`
    +blk('Efficiency',effFlag,eff,effOk,!effFlag&&effNa===effIds.length)
    +blk('Total use',fl('usage')||overAllowed,use,'',u.na&&!overAllowed)
    +blk('Water sources',fl('src'),src,'',by('src').na)+`</div></div>`;
}
function renderReport(st){
  const A=st.answers||{}, F=makeReport(A,st.region), hot=F.filter(f=>f.flag), rg=st.region||{}, sand=/sand/i.test(rg.soil||''), dry=rg.drought==='High', nas=F.filter(f=>f.na).length, cmp=F.length-nas;
  const usedLegacy = [
    ['usage reference', legacyReferences.usage.ref],
    ['sprayers-per-hectare reference', legacyReferences.sprayersPerHectare.ref],
    ['irrigation-days reference and tolerance', legacyReferences.sprayingDays.ref],
    ['system-age reference', legacyReferences.systemAge.ref],
    ...Object.entries(legacyReferences.distributionMmPerYear).map(([name, value]) => [`${name} distribution reference`, value]),
    ['comparison buffer', legacyReferences.bufferFactor],
    ['sand reference factor', legacyReferences.sandReferenceFactor]
  ].map(([label, parameter]) => `${label}: ${parameter.value} ${parameter.unit} (${parameter.status})`);
  $('repBody').replaceChildren();
  $('repBody').appendChild(renderWarningBanner({
    title: 'Prototype reference values are provisional',
    message: 'This report still uses unsourced assumptions from the prototype; physical model placeholders are not used in these results.',
    items: usedLegacy
  }));
  $('repBody').insertAdjacentHTML('beforeend', `
   <div class="rhead"><h2>Situation <em>report</em></h2><div class="rmeta">Course in<strong>${st.region?st.region.name:''}</strong>${st.region?`${st.region.soil} soil, ${st.region.drought.toLowerCase()} drought risk<br>`:''}${new Date().toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})}</div></div>
   <div class="rsum"><div><b>${cmp}</b><span>areas compared with the reference</span></div><div class="hot"><b>${hot.length}</b><span>need attention</span></div><div><b>${cmp-hot.length}</b><span>on target</span></div>${nas?`<div><b>${nas}</b><span>not assessed, left blank</span></div>`:''}
     <div><b class="sm">${rg.soil||''}</b><span>soil type${rg.soilEstimate?' (regional estimate)':''}</span></div><div class="${dry?'hot':''}"><b class="sm">${rg.drought||''}</b><span>drought risk</span></div>
     ${hot.length?`<div><span>Jump to</span><div class="chips">${hot.map(f=>`<button data-go="f-${f.id}">${f.name}</button>`).join('')}</div></div>`:''}</div>`
   +(dry?`<div class="drought"><span class="tag bad">Higher drought risk</span><p>${DROUGHT_TXT}</p></div>`:'')
   +generalReport(A,F,st.region)
   +F.map((f,i)=>`<article class="f ${f.flag?'flag':''}" id="f-${f.id}"><span class="fnum">${String(i+1).padStart(2,'0')}</span><div class="fl"><h4>${f.name}</h4><p class="rule">${f.rule}</p></div><div class="fr"><span class="tag ${f.flag?'bad':''}">${f.na?'Not assessed':f.flag?'Needs attention':'On target'}</span>${f.body}</div></article>`).join('')
   +`<div class="rfoot"><button class="btn ghost" id="rEdit">Edit your answers</button><button class="btn ghost" id="rPrint">Print or save as PDF</button><button class="btn" id="rNext">See suggestions</button></div>`);
  $('rEdit').onclick=()=>WW.go('quiz'); $('rPrint').onclick=()=>window.print(); $('rNext').onclick=()=>{const n=WW.next(); if(n) WW.go(n.id);};
  document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>$(b.dataset.go).scrollIntoView({behavior:'smooth',block:'start'}));
}

const SOL = solutions;

/* ---------- Step 5 · Suggestions ---------- */
const NGF = weights.ngfGuideUrl;
const CH = weights.suggestionChapters;
const FLAGTXT = weights.suggestionFlagLabels;
// How strongly each solution addresses each flag (0 = not at all, 3 = directly)
// An ageing system (older than the reference age) always puts leak detection and flow metering (u12) first, hence its very high weight for 'age'.
const WGT = weights.legacySuggestions;
const host = u => { try { return new URL(u).hostname.replace(/^www\./,''); } catch(e){ return 'link'; } };
const ngfLink = n => `<a href="${NGF}/${n}" target="_blank" rel="noopener">chapter ${n}, ${CH[n].en}</a>`;
function solBody(x){
  const row=(k,v)=>`<div><dt>${k}</dt><dd>${v||'<span class="na">Not filled in yet</span>'}</dd></div>`;
  return `<dl class="sd">${row('Benefit',x.benefit)}${row('Challenge',x.challenge)}${row('Costs',x.cost)}</dl>`
    +(x.ex.length?`<h6>Examples</h6><ul class="ex">${x.ex.map(([t,l])=>`<li>${t}${l.map(u=>`<a href="${u}" target="_blank" rel="noopener">${host(u)}</a>`).join('')}</li>`).join('')}</ul>`:'')
    +`<p class="ngfl">NGF guide: ${x.ngf.map(ngfLink).join(', ')}</p>`;
}
const streamName = x => x.stream==='use' ? 'Reduce water usage' : 'Change water source';
function renderSuggestions(st){
  const A=st.answers||{}, F=makeReport(A,st.region), by=id=>F.find(f=>f.id===id).flag, D=A.distribution||{}, S=A.sources||{};
  const by2=k=>(F.find(f=>f.id==='dist').bad||{})[k];
  const on={usage:by('usage'),spph:by('spph'),spray:by('spray'),age:by('age'),distF:!!by2('Fairways'),distG:!!by2('Greens'),distT:!!by2('Tees'),distO:!!by2('Other'),smart:by('smart'),srcD:S['Drinking water']!==undefined,srcS:S['Surface water']!==undefined};
  // signals read straight from the questionnaire answers (not part of the report comparison)
  const yn=id=>A[id]&&A[id].answer, txt=id=>typeof A[id]==='string'?A[id].trim():'';
  on.noBuf = yn('buffers')==='no';
  on.day = yn('dayspray')==='yes';
  on.over = typeof A.allowed==='number' && has(A.consumption) && +A.consumption>A.allowed;
  on.altNo = /^(no|not|cannot|can’t|can't|unable|nee)\b/i.test(txt('alt'));
  on.noTrack = /^(none|no|nothing|n\/?a|geen|-+)\W*$/i.test(txt('tracking'));
  const SRCK=['srcD','srcS','noBuf'], MODK=['altNo','noTrack'];
  const nAns=['noBuf','day','over','noTrack'].filter(k=>on[k]).length, active=Object.keys(on).filter(k=>on[k]), nFlag=F.filter(f=>f.flag).length;
  const score=x=>Object.entries(WGT[x.id]).reduce((a,[k,w])=>a+(on[k]?w:0),0);
  const why=x=>Object.keys(WGT[x.id]).filter(k=>on[k]).map(k=>FLAGTXT[k]);
  const pick=stream=>SOL.filter(x=>x.stream===stream).map(x=>({x,sc:score(x)})).filter(o=>o.sc>0).sort((a,b)=>b.sc-a.sc).slice(0,1);
  let useP = active.some(k=>![...SRCK,...MODK].includes(k)) ? pick('use') : [], srcP = (on.srcD||on.srcS||on.noBuf||on.over) ? pick('source') : [];
  const nothing = !useP.length && !srcP.length;
  if(nothing){ useP=[{x:SOL.find(x=>x.id==='u4'),sc:0,fb:1}]; srcP=[{x:SOL.find(x=>x.id==='s4'),sc:0,fb:1}]; }
  const recIds = new Set([...useP,...srcP].map(o=>o.x.id));
  // NGF chapters, most relevant first
  const order=[4,2,5,3], chap=order.map((n,i)=>({n,i,hit:CH[n].flags.filter(k=>on[k])})).sort((a,b)=>b.hit.length-a.hit.length||a.i-b.i);
  const card=o=>`<article class="sc"><span class="stag">${streamName(o.x)}</span><h4>${o.x.title}</h4><p class="why">${o.fb?'A simple, low-cost way to keep improving.':'Addresses: '+why(o.x).join(', ')+'.'}</p>${solBody(o.x)}</article>`;
  const group=(t,note,arr,empty)=>`<div class="grp"><h4>${t}</h4>`+(arr.length?`<p class="fine">${note}</p><div class="cards">${arr.map(card).join('')}</div>`:`<p class="fine">${empty}</p>`)+`</div>`;
  $('sugBody').innerHTML=`
   <div class="rhead"><h2>Suggested <em>next moves</em></h2><div class="rmeta">For a course in<strong>${st.region?st.region.name:''}</strong>${nFlag} area${nFlag===1?'':'s'} flagged</div></div>
   <p class="sintro">${nothing?'Nothing was flagged, so these are ways to keep improving.':`Your situation report flagged <strong>${nFlag} area${nFlag===1?'':'s'}</strong>${nAns?`, and your questionnaire answers add <strong>${nAns} more point${nAns===1?'':'s'}</strong>`:''}.`} Every suggestion below points back to the NGF guide <a class="lnk" style="color:var(--ink);text-decoration:underline;text-decoration-color:var(--accent);text-underline-offset:3px" href="${NGF}" target="_blank" rel="noopener"><em>Duurzaam waterbeheer, een handreiking</em></a>, followed by solutions from the database that match what was flagged.</p>
   <div class="sh"><h3>Where to read in the NGF guide</h3><p>Four parts of the guide, with the ones that match your flags first.</p></div>`
   +chap.map(c=>{const m=CH[c.n]; return `<div class="ch5 ${c.hit.length?'on':''}"><span class="cn">${c.n}</span><div><h4>${m.en}</h4><p class="nl">${m.nl}</p><p class="fine">${m.sub}</p></div><div>${c.hit.length?`<span class="tag bad">Start here</span><p>Relevant because of: ${c.hit.map(k=>FLAGTXT[k]).join(', ')}.</p>`:'<span class="tag">Nothing flagged here</span><p class="fine">Still worth reading for context.</p>'}<a class="lnk" href="${NGF}/${c.n}" target="_blank" rel="noopener">Read chapter ${c.n} of the guide</a></div></div>`}).join('')
   +`<div class="sh"><h3>Recommended solutions</h3><p>The single most applicable solution from each category of the database below, matched to what was flagged in the report and to your questionnaire answers, such as having no water storage buffers.</p></div>`
   +group('Reduce water usage','For the efficiency and usage points in your report.',useP,'Nothing in your report calls for a reduction in usage right now.')
   +group('Change water source','For the water-source points in your report.',srcP,'Your water sources are in good shape, so a change of source isn’t recommended. All options remain in the database below.')
   +`<div class="sh"><h3>Solution database</h3><p>The full list, in two categories. Open any one for benefits, challenges, costs and examples.</p></div>
     <button class="btn ghost" id="dbToggle" aria-expanded="false" aria-controls="dbWrap" style="margin-top:22px">Show the full solution database</button>
     <div id="dbWrap" hidden><div class="tabs" role="group" aria-label="Filter solutions"><button class="on" data-f="all">All ${SOL.length}</button><button data-f="use">Reduce water usage</button><button data-f="source">Change water source</button></div>
     <div id="db">${SOL.map(x=>`<details class="dbi" data-stream="${x.stream}"><summary><span class="stag">${streamName(x)}</span><b>${x.title}</b>${recIds.has(x.id)?'<em class="rec">Recommended for you</em>':''}</summary><div class="dbody">${solBody(x)}</div></details>`).join('')}</div></div>
     <div class="rfoot"><button class="btn ghost" id="sBack">Back to the report</button><button class="btn" id="sPrint">Print or save as PDF</button></div>`;
  document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{ document.querySelectorAll('.tabs button').forEach(x=>x.classList.toggle('on',x===b));
    document.querySelectorAll('.dbi').forEach(d=>d.hidden = b.dataset.f!=='all' && d.dataset.stream!==b.dataset.f); });
  $('dbToggle').onclick=e=>{ const w=$('dbWrap'), open=w.hidden; w.hidden=!open; e.currentTarget.setAttribute('aria-expanded',open); e.currentTarget.textContent=open?'Hide the full solution database':'Show the full solution database'; };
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
