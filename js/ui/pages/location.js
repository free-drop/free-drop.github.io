import { save } from '../../app/state.js';
import { loadClimate } from '../../data/loadData.js';
import { nearestStation, searchAddressesOrKeepPostcode } from '../../data/location.js';
import { droughtCheck } from '../../model/checks.js';
import { $, formatDepth, formatDistance } from './shared.js';
import { t } from '../i18n.js';

/**
 * Step 2 · Location: the water-board map, postcode and address search, and location facts.
 * Restores a saved location on boot. Choosing a location starts the station's climate download,
 * so the report also works if the connection drops after this step.
 * @param {{data: object, WW: object, weather: object}} context Datasets, page router and shared climate loader
 */
export function setupLocation({ data, WW, weather }) {
const { waterschappen, coastline, postcodes, parameters } = data;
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
performance.mark('freedrop-map-build-start');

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
performance.mark('freedrop-map-build-end');
performance.measure('freedrop-map-build', 'freedrop-map-build-start', 'freedrop-map-build-end');

const img = ctx.createImageData(W,H); let pal = {}, hover=-1, sel=-1;
const rgb = h => { h=h.trim(); if(h[0]!=='#') return [0,0,0]; return [1,3,5].map(i=>parseInt(h.slice(i,i+2),16)); };
function readPalette(){ const cs=getComputedStyle(document.documentElement); const g=n=>rgb(cs.getPropertyValue(n));
  pal={tones:[1,2,3,4,5].map(n=>g('--r'+n)),ink:g('--ink'),accent:g('--accent')}; }
function paint(i){ if(i<0)return; const t = i===sel?pal.ink : i===hover?pal.accent : pal.tones[(i*7+Math.floor(i/3))%5];
  for(const k of cells[i]){ const e=edge[k], c=e?pal.ink:t, o=k*4; img.data[o]=c[0];img.data[o+1]=c[1];img.data[o+2]=c[2];img.data[o+3]=e?(i===sel?255:(e===2?150:70)):255; }}
function paintAll(){ readPalette(); U.forEach((_,i)=>paint(i)); ctx.putImageData(img,0,0); }
function set(h,s){ const a=[hover,sel]; hover=h; sel=s; a.concat([h,s]).forEach(paint); ctx.putImageData(img,0,0); }

/* ---------- UI wiring ---------- */
const tip=$('tip'), cta=$('cta'), note=$('note'), found=$('found'), pin=$('pin');

// Dikes drawn as lines across the open water, with a label set along each one
$('dikes').innerHTML = DIKES.map(d=>{ const [x1,y1]=px(d.a),[x2,y2]=px(d.b), ang=Math.atan2(y2-y1,x2-x1)*180/Math.PI, mx=(x1+x2)/2, my=(y1+y2)/2;
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="${d.w}" stroke-linecap="round"/>`+
         `<text transform="translate(${mx} ${my}) rotate(${ang})" text-anchor="middle" dy="${d.name==='Afsluitdijk'?-5:-4}" font-size="${d.size}">${d.name}</text>`; }).join('');

function readout(i){ $('readName').textContent = i<0?'':U[i].name; $('readType').textContent = i<0?t('Enter a postcode to place your course'):(U[i].hh?'Hoogheemraadschap':'Waterschap'); }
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

// 5. Drought at the station: three figures side by side and a strip of every season's deficit.
function renderDrought(cell, check){
  if(check.status!=='info'||!check.value){ cell.textContent=check.reason||check.explanation; return; }
  const value=check.value;
  const stats=[
    [t('Median year ({year})',{year:value.medianYear}), value.medianDeficitMm],
    ['2018', value.deficit2018Mm],
    [t('Latest season ({year})',{year:value.mostRecentYear}), value.mostRecentDeficitMm]
  ];
  const list=document.createElement('dl'); list.className='dstats';
  stats.forEach(([label,mm])=>{
    const item=document.createElement('div'); const dt=document.createElement('dt'); const dd=document.createElement('dd');
    dt.textContent=label; dd.textContent=Number.isFinite(mm)?`${formatDepth(mm)} mm`:t('not available');
    item.append(dt,dd); list.append(item);
  });
  const years=Object.entries(value.deficitsByYear||{}).map(([year,mm])=>[Number(year),mm]);
  const nodes=[list];
  if(years.length){
    const max=Math.max(value.thresholdMm,...years.map(([,mm])=>mm)); const height=44; const step=6;
    const bars=years.map(([year,mm],index)=>{
      const h=Math.max(1,mm/max*height); const cls=year===value.mostRecentYear?'latest':year===2018?'y2018':mm>=value.thresholdMm?'dry':'';
      return `<rect x="${index*step}" y="${height-h}" width="${step-2}" height="${h}" class="${cls}"><title>${year}: ${formatDepth(mm)} mm</title></rect>`;
    }).join('');
    const ty=height-value.thresholdMm/max*height;
    const figure=document.createElement('figure'); figure.className='dstrip';
    figure.innerHTML=`<svg viewBox="0 0 ${years.length*step} ${height}" preserveAspectRatio="none" aria-hidden="true">${bars}<line x1="0" x2="${years.length*step}" y1="${ty}" y2="${ty}" class="threshold"/></svg><figcaption><span>${years[0][0]}</span><span>${escapeText(t('Dashed line: {threshold} mm, reached in {count} of {years} years',{threshold:formatDepth(value.thresholdMm),count:value.yearsAtOrAboveThreshold,years:value.yearsAssessed}))}</span><span>${years.at(-1)[0]}</span></figcaption>`;
    nodes.push(figure);
  }
  const summary=document.createElement('p'); summary.className='visually-hidden'; summary.textContent=droughtSummary(check);
  nodes.push(summary);
  cell.replaceChildren(...nodes);
}
const escapeText = text => String(text).replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]);

function droughtSummary(check){
  if(check.status!=='info'||!check.value) return check.reason||check.explanation;
  const value=check.value;
  const deficit2018=Number.isFinite(value.deficit2018Mm)
    ? `${formatDepth(value.deficit2018Mm)} mm`
    : t('not available for this station');
  return t('Median year {medianYear}: {median} mm; 2018: {deficit2018}; latest season {recentYear}: {recent} mm; ≥ {threshold} mm: {count} of {years} years.', {
    medianYear: value.medianYear, median: formatDepth(value.medianDeficitMm), deficit2018,
    recentYear: value.mostRecentYear, recent: formatDepth(value.mostRecentDeficitMm),
    threshold: formatDepth(value.thresholdMm), count: value.yearsAtOrAboveThreshold, years: value.yearsAssessed
  });
}

async function renderLocationFacts(region){
  const requestId=++locationFactsRequest;
  found.replaceChildren();
  const board=U[region.waterschap];
  const stationSummary=data.stations.stations[String(region.station)];
  const stationName=stationSummary?.name||t('KNMI station {station}',{station:region.station||t('not assigned')});
  const stationDistance=Number.isFinite(region.stationDistanceKm)?`${formatDistance(region.stationDistanceKm)} km`:t('distance not available');
  const distant=Number.isFinite(region.stationDistanceKm)&&region.stationDistanceKm>stationDistanceWarningKm;
  if(region.addressBased) appendLocationFact(found,t('Location point'),t('Based on your address'),t('Source: PDOK Locatieserver (postcode {postcode})',{postcode:region.postcode}));
  appendLocationFact(found,t('Water board'),`${board.name} – ${board.hh?'Hoogheemraadschap':'Waterschap'}`,t('Source: Unie van Waterschappen'));
  const stationFact=appendLocationFact(found,t('KNMI station'),`${stationName}; ${stationDistance}`,region.addressBased?t('Source: KNMI; distance from your address'):t('Source: KNMI; distance from the centre of your postcode'),distant?t('Warning: beyond {distance} km; local rainfall may differ.',{distance:formatDistance(stationDistanceWarningKm)}):null);
  const soil=region.soilUnit?data.soils.units[region.soilUnit]:null;
  const soilValue=soil
    ? `${region.soilUnit} – ${soil.name}${region.soilCheckedOn?`; ${t('checked {date}',{date:region.soilCheckedOn})}`:''}`
    : t('Not known yet – you can tell us in the questionnaire');
  appendLocationFact(found,t('Soil'),soilValue,soil?t('Source: BRO soil map and Staringreeks (2018)'):t('Source: BRO soil map (not checked for this course)'));
  $('soilHelp').hidden=!!soil;
  appendLocationFact(found,t('Groundwater class'),region.gt||t('Not known'),region.gt?t('Source: BRO soil map (checked for the test course)'):t('Source: BRO soil map (not checked for this course)'));
  const droughtLabel=appendLocationFact(found,t('Drought at this station'),t('Loading climate summary…'),t('Source: KNMI; precipitation deficit April–September'));
  const droughtValue=document.createElement('div'); droughtValue.className='drought-cell'; droughtValue.setAttribute('role','cell'); droughtValue.textContent=droughtLabel.textContent; droughtLabel.replaceWith(droughtValue);
  found.hidden=false;
  if(!region.station){
    droughtValue.textContent=t('No KNMI station is assigned.');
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
      droughtValue.textContent=t('Climate data for this station has not been built yet');
      return;
    }
  }
  if(requestId!==locationFactsRequest) return;
  renderDrought(droughtValue,summary);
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
  if(WW.state.region.station) weather.loadWeatherSnapshot(WW.state.region.station).catch(()=>{});
  cta.disabled=false; cta.textContent=t('Continue with {postcode}',{postcode:shown});
}
function findPostcode(raw){
  const m=/^([1-9]\d{3})\s*([A-Za-z]{2})?$/.exec(raw.trim());
  if(!m) return {err:t('Enter a Dutch postcode, for example 1234 AB.')};
  const r=PC[m[1]]; if(!r) return {err:t('We don’t recognise that postcode.')};
  return {r, pc4:m[1], shown:m[1]+(m[2]?' '+m[2].toUpperCase():'')};
}
$('pcForm').addEventListener('submit',e=>{ e.preventDefault(); const res=findPostcode($('pc').value), msg=$('pcMsg');
  if(res.err){ msg.textContent=res.err; found.hidden=true; $('soilHelp').hidden=true; cta.disabled=true; cta.textContent=t('Enter your postcode first'); WW.state.region=null; save(); set(-1,-1); pin.classList.remove('show'); readout(-1); return; }
  msg.textContent=''; $('pc').value=res.shown; place(res.r,res.pc4,res.shown); });

$('addressForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const suggestions=$('addressSuggestions'), status=$('addressMsg');
  suggestions.replaceChildren(); suggestions.hidden=true; status.textContent=t('Searching PDOK…');
  const result=await searchAddressesOrKeepPostcode($('address').value,WW.state.region);
  if(result.fallback){
    status.textContent=result.postcodeLocation
      ? t('Address search unavailable or unmatched; continuing with your postcode location.')
      : t('Address search unavailable or unmatched; enter your postcode to continue.');
    return;
  }
  status.textContent=t('Select an address to use its coordinates.');
  result.suggestions.forEach(item=>{
    const option=document.createElement('button'); option.type='button'; option.className='btn ghost'; option.setAttribute('role','option'); option.textContent=item.label;
    option.addEventListener('click',()=>{
      const postcode=findPostcode(item.postcode), nearest=nearestStation(item.lat,item.lon,data.stations,data.parameters);
      if(postcode.err||!nearest){
        status.textContent=t('This address cannot be matched to a postcode and eligible station; use the postcode search instead.');
        suggestions.hidden=true; return;
      }
      $('pc').value=item.postcode;
      $('pcMsg').textContent='';
      status.textContent=t('Based on your address.');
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
cta.addEventListener('click',()=>{ const n=WW.next(); if(n) WW.go(n.id); else note.textContent=t('The next page is still being drawn.'); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',paintAll);
(document.fonts&&document.fonts.ready||Promise.resolve()).then(paintAll); paintAll();
if(WW.state.region && PC[WW.state.region.pc4]){
  const saved=WW.state.region;
  $('pc').value=saved.postcode||saved.pc4;
  const addressSelection=saved.addressBased
    ? {lat:saved.lat,lon:saved.lon,station:saved.station,distanceKm:saved.stationDistanceKm}
    : null;
  place(PC[saved.pc4],saved.pc4,$('pc').value,addressSelection);
  if(saved.example){ WW.state.region={...WW.state.region,example:true}; save(); }
}

/** Place the course at a known four-digit postcode, as if the user had entered it (used by the example course). */
function placePostcode(pc4, shown) {
  if (!PC[pc4]) return false;
  $('pc').value = shown;
  $('pcMsg').textContent = '';
  place(PC[pc4], pc4, shown);
  return true;
}

return { placePostcode };
}
