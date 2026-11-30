// Prints the "every placeholder and assumption, with its effect" table for docs/assumptions.md.
// Usage, from the repository root: node pipeline/06_assumptions_table.mjs > /tmp/table.md
// then paste it over the matching section of docs/assumptions.md.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const j = async p => JSON.parse(await readFile(`${root}/${p}`, 'utf8'));
const { expandClimate } = await import(`${root}/js/data/climateFormat.js`);
const { sensitivity, runCourse, summarise } = await import(`${root}/js/model/demand.js`);
const [parameters, soils] = await Promise.all([j('data/parameters.json'), j('data/soils.json')]);
const climate = expandClimate(await j('data/climate/290.json'), { station: '290', season: parameters.season }).days;
const areas = { greens: parameters.typicalAreasPerHoleM2.greens.value * 18, tees: parameters.typicalAreasPerHoleM2.tees.value * 18, fairways: parameters.typicalAreasPerHoleM2.fairways.value * 18, other: 0 };
const course = { areasM2: areas, soilUnit: 'B01' };
const base = summarise(runCourse(climate, course, parameters, soils));
const s = sensitivity(climate, course, parameters, soils, 'P90');
const years = [...new Set(climate.map(d => d.date.slice(0, 4)))].sort();
const fmt = n => Math.round(n).toLocaleString('en-GB');
const rows = [];
function walk(o, path = '') {
  if (o && typeof o === 'object' && 'status' in o && 'value' in o) return void rows.push([path, o]);
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (k !== '_meta') walk(v, path ? `${path}.${k}` : k);
}
walk(parameters);
const effectFor = path => {
  const m = /^surfaces\.(greens|tees|fairways|other)\.(DU|Zr|p|MAD|Kc)$/.exec(path);
  if (!m) return null;
  const r = s.surfaces[m[1]].parameterRanges[m[2]];
  const m3 = (r.highMm - r.lowMm) * areas[m[1]] / 1000;
  return `P90 ${fmt(r.lowMm)} mm at low, ${fmt(r.highMm)} mm at high${areas[m[1]] ? `; ${m3 >= 0 ? '+' : '−'}${fmt(Math.abs(m3))} m³` : ' (no area on the typical course)'}`;
};
const otherEffects = {
  'season.initialDepletionMm': 'Not varied; a dry start would raise early-season need.',
  'capillaryRiseMmPerDay': 'Not varied; on shallow groundwater (flagged in output) need is overestimated.',
  'stationDistanceWarningKm': 'Only changes when the distance warning and "estimated" label appear.',
  'stationMinSeasons': 'Changes which stations are eligible, not results at an eligible station.',
  'stationMaxGapSeasons': 'Changes which stations are eligible, not results at an eligible station.',
  'useBands.onTargetMax': 'Moves the on-target/above boundary of the use checks; need itself is unchanged.',
  'useBands.aboveMax': 'Moves the above/well-above boundary of the use checks; need itself is unchanged.',
  'selfSufficiencyLowThreshold': 'Decides when the low-self-sufficiency flag is raised.',
  'seepageMmPerDay': 'At 0 the pond never leaks, so self-sufficiency is optimistic.',
  'surfaces.greens.refillTarget': 'Used; not in the one-at-a-time set. 0.8 (deficit irrigation) would lower need.',
  'surfaces.tees.refillTarget': 'Used; not in the one-at-a-time set. 0.8 (deficit irrigation) would lower need.',
  'surfaces.fairways.refillTarget': 'Used; not in the one-at-a-time set. 0.8 (deficit irrigation) would lower need.',
  'surfaces.other.refillTarget': 'Used; not in the one-at-a-time set. 0.8 (deficit irrigation) would lower need.',
  'sandRootzone.thetaWP': 'Changes TAW of sand-based greens and tees; not in the one-at-a-time set.',
  'soilWaterReference.fieldCapacityPF': 'Convention; pF 2.5 would lower TAW on all native soils.',
  'soilWaterReference.wiltingPointPF': 'Convention.'
};
const lines = [
  '## Release 3.0.0-rc.1: every placeholder and assumption, with its effect',
  '',
  `Effect is measured with \`demand.sensitivity()\` (one parameter at a time, low and high bound, all other values at baseline) on a typical 18-hole course: KNMI station 290 (Twenthe), Staringreeks soil B01, seasons ${years[0]}–${years.at(-1)}, areas from \`typicalAreasPerHoleM2\` × 18 (greens ${fmt(areas.greens)} m², tees ${fmt(areas.tees)} m², fairways ${fmt(areas.fairways)} m², other 0 m²). Baseline course need: P50 ${fmt(base.surfaces.total.P50.grossM3)} m³, P90 ${fmt(base.surfaces.total.P90.grossM3)} m³. Effects are on the P90 need of that surface. Regenerate with \`node pipeline/06_assumptions_table.mjs\` after any parameter or climate change (see \`docs/handover.md\`).`,
  '',
  '| Path | Value (range) | Status | Source or decision | Effect on the typical course |',
  '|---|---|---|---|---|'
];
for (const [path, o] of rows.filter(([, o]) => o.status !== 'sourced')) {
  const range = o.low === o.high ? `${o.value}` : `${o.value} (${o.low}–${o.high})`;
  const src = o.source ? `\`${o.source}\` (informed by)` : o.status === 'placeholder' ? 'TODO(team): source needed' : 'Team choice';
  lines.push(`| \`${path}\` | ${range} ${o.unit ?? ''} | ${o.status} | ${src} | ${effectFor(path) ?? otherEffects[path] ?? 'Not used in the current calculation (placeholder).'} |`);
}
lines.push('', 'Sourced uncertain parameters, for comparison (same course):', '', '| Path | Value (range) | Effect |', '|---|---|---|');
for (const [path, o] of rows.filter(([p, o]) => o.status === 'sourced' && effectFor(p))) lines.push(`| \`${path}\` | ${o.value} (${o.low}–${o.high}) | ${effectFor(path)} |`);
const ranked = ['greens', 'tees', 'fairways'].flatMap(surface => Object.entries(s.surfaces[surface].parameterRanges).map(([p, r]) => [`${surface}.${p}`, Math.abs((r.highMm - r.lowMm) * areas[surface] / 1000)])).sort((a, b) => b[1] - a[1]).slice(0, 4);
lines.push('', `Largest effects on course volume: ${ranked.map(([k, v]) => `\`${k}\` (${fmt(v)} m³)`).join(', ')}. Fairway DU and Kc dominate because fairways are about four-fifths of the irrigated area; these are the first values to measure at a course visit.`);
console.log(lines.join('\n'));
