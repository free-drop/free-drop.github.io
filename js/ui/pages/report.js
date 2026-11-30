import { basisLabel, runChecks } from '../../model/checks.js';
import { droughtFrequency } from '../../model/demand.js';
import { buildSuggestionPlan } from '../../model/suggestions.js';
import { buildInputsCsv, buildParametersCsv, buildResultsByYearCsv, buildResultsRows, parameterRecords } from '../csvExport.js';
import { renderDryYearChart, renderReportHeadline, renderStorageSummary } from '../reportSections.js';
import { $, escapeHtml, flagged, formatArea, formatDepth, formatDistance, formatPercent, formatRate, formatRatio, formatValue, formatVolume } from './shared.js';

/**
 * Step 4 · Situation report.
 * @param {{data: object, WW: object, weather: object}} context Datasets, router and shared climate loader
 * @returns {Function} renderReport(state), the page entry handler
 */
export function setupReport({ data, WW, weather }) {
const { parameters } = data;
const questions = data.questions.questions;
const solutions = data.solutions.solutions;
const weights = data.weights;
const { loadWeatherSnapshot, weatherProvenance } = weather;
const stationDistanceWarningKm = parameters.stationDistanceWarningKm.value;

/* ---------- Step 4 · Situation report ---------- */

const SURFACE_LABELS = { greens: 'Greens', tees: 'Tees', fairways: 'Fairways', other: 'Other' };

/** Plain-language status for a check or a surface row. */
const STATUS_LABELS = { ok: 'On target', above: 'Above', wellAbove: 'Well above', info: 'Context', notAssessed: 'Not assessed' };
const statusLabel = (status, surface = null) => surface === 'fairways' && status === 'info'
  ? 'Survival practice'
  : STATUS_LABELS[status] ?? status;

/** What each check does, shown beside its result; the result itself is on the right. */
const CHECK_DESCRIPTIONS = {
  totalUse: 'Compares your reported annual use with the modelled need for the same year.',
  surfaceUse: 'Splits your use over the surfaces with your distribution shares and compares each with its modelled need.',
  drought: 'How dry the seasons at your KNMI station have been: the April–September precipitation deficit.',
  sources: 'Which water sources you use, and how exposed each is to restrictions in dry periods.',
  storage: 'How much of your irrigation your pond can supply, simulated day by day for every season.',
  system: 'What your irrigation system and monitoring tell us. Context only: it does not change the model.',
  allowed: 'Your use compared with the volume your permit allows.'
};

/** A collapsed note with the full calculation text of a check. */
const LEAK_WARNING = 'You report that the pond leaks. Leakage is not in this estimate, so the pond covers less than shown. Measure the level drop over a dry week and add it to your answers.';

function seepageText(seepage) {
  if (!seepage) return 'not included';
  if (seepage.source === 'measured') return `${formatRate(seepage.mmPerDay)} mm per day, from your level-drop reading`;
  if (seepage.source === 'reportedNotMeasured') return 'reported, not measured — not included';
  return 'not included (none reported)';
}

const calcNote = item => item.explanation
  ? `<details class="calc"><summary>How this was calculated</summary><p>${escapeHtml(item.explanation)}</p></details>`
  : '';

function surfaceTable(item) {
  const visible = item.value.surfaces.filter(surface => !(Number.isFinite(surface.area) && surface.area <= 0));
  const rows = visible.map(surface => {
    const label = SURFACE_LABELS[surface.surface] ?? surface.surface;
    if (surface.status === 'notAssessed') {
      return `<tr><th scope="row">${escapeHtml(label)}</th><td colspan="4" class="na">Not assessed: ${escapeHtml(surface.reason)}</td></tr>`;
    }
    const area = Number.isFinite(surface.area) ? `<small>${formatArea(surface.area)} m²</small>` : '';
    return `<tr><th scope="row">${escapeHtml(label)}${area}</th>`
      + `<td class="col-num">${formatVolume(surface.value.useM3)} m³<small>${formatDepth(surface.value.useMm)} mm</small></td>`
      + `<td class="col-num">${formatVolume(surface.reference.selectedM3)} m³<small>${formatVolume(surface.range.low)}–${formatVolume(surface.range.high)} m³</small></td>`
      + `<td class="col-num">${formatRatio(surface.value.ratio)}</td>`
      + `<td><span class="tag${surface.status === 'above' || surface.status === 'wellAbove' ? ' bad' : ''}">${escapeHtml(statusLabel(surface.status, surface.surface))}</span></td></tr>`;
  }).join('');
  return `<div class="table-scroll"><table class="surface-table">
    <thead><tr><th scope="col">Surface</th><th scope="col" class="col-num">Use</th><th scope="col" class="col-num">Need<small>${escapeHtml(basisLabel(item.basis))}; range</small></th><th scope="col" class="col-num">Use ÷ need</th><th scope="col">Status</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function checkDetails(item) {
  const estimated = item.estimated ? '<span class="tag">Estimated</span>' : '';
  if (item.id === 'totalUse' && item.value) {
    return `<p class="big">${formatVolume(item.value.consumptionM3)}<small>m³ per year</small></p>
      <dl class="kv">
        <div><dt>Modelled need (${escapeHtml(basisLabel(item.basis))})</dt><dd>${formatVolume(item.reference.selectedM3)} m³ <small>range ${formatVolume(item.range.low)}–${formatVolume(item.range.high)} m³</small></dd></div>
        <div><dt>Normal year (P50) · dry year (P90)</dt><dd>${formatVolume(item.reference.P50M3)} m³ · ${formatVolume(item.reference.P90M3)} m³</dd></div>
        <div><dt>Gap · use ÷ need</dt><dd>${formatVolume(item.value.gapM3)} m³ · ${formatRatio(item.value.ratio)}</dd></div>
        <div><dt>Depth over the irrigated area</dt><dd>${formatDepth(item.value.consumptionMm)} mm</dd></div>
        ${item.value.consumptionKnownText ? `<div><dt>Figure source</dt><dd>${escapeHtml(item.value.consumptionKnownText)}</dd></div>` : ''}
      </dl>${estimated}${calcNote(item)}`;
  }
  if (item.id === 'surfaceUse' && item.value) {
    return `${estimated}${surfaceTable(item)}${calcNote(item)}`;
  }
  if (item.id === 'storage' && item.value) {
    const p50 = item.value.P50, p90 = item.value.P90;
    const needed = item.value.storageNeededForSelfSufficiencyM3;
    return `<div class="table-scroll"><table class="storage-table">
      <thead><tr><th scope="col">Season</th><th scope="col" class="col-num">Pond covers</th><th scope="col" class="col-num">From other sources</th></tr></thead>
      <tbody>
        <tr><th scope="row">Normal (median)</th><td class="col-num">${formatPercent(p50.selfSufficiencyPct)}%</td><td class="col-num">${formatVolume(p50.externalShortfallM3)} m³</td></tr>
        <tr><th scope="row">1-in-10 dry</th><td class="col-num">${formatPercent(p90.selfSufficiencyPct)}%</td><td class="col-num">${formatVolume(p90.externalShortfallM3)} m³</td></tr>
      </tbody></table></div>
      <dl class="kv">
        <div><dt>Pond capacity for 100% in a dry year</dt><dd>${needed === null ? 'not achievable with the modelled inflows' : `${formatVolume(needed)} m³`}</dd></div>
        <div><dt>Overflow lost · median · wet years (90th percentile)</dt><dd>${formatVolume(p50.overflowM3)} m³ · ${formatVolume(p90.overflowM3)} m³</dd></div>
        <div><dt>Leakage (seepage)</dt><dd>${seepageText(item.value.seepage)}</dd></div>
      </dl>${item.flags.includes('leakageNotMeasured') ? `<p class="distance-warning">${LEAK_WARNING}</p>` : ''}${estimated}${calcNote(item)}`;
  }
  if (item.id === 'sources' && item.value) {
    const rows = Object.entries(item.value).filter(([, share]) => share !== null)
      .map(([source, share]) => `<li>${escapeHtml(source)}: ${formatPercent(share)}%</li>`).join('');
    // The explanation starts by repeating the shares already listed; show only the rest.
    const context = String(item.explanation ?? '').replace(/^[^.]*%\.\s*/, '');
    return `${rows ? `<ul>${rows}</ul>` : ''}${item.reason ? `<p class="say na">Not assessed: ${escapeHtml(item.reason)}</p>` : context ? `<p class="say">${escapeHtml(context)}</p>` : ''}`;
  }
  if (item.value && item.id === 'allowed') {
    return `<p class="big">${formatVolume(item.value.consumptionM3)}<small>m³ per year</small></p><p class="say">${escapeHtml(item.explanation)}</p>`;
  }
  return `${estimated}<p class="say${item.status === 'notAssessed' ? ' na' : ''}">${escapeHtml(item.reason || item.explanation)}</p>`;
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
  return `<div class="gen"><div><h3>Model summary</h3><p class="lead">${escapeHtml(intro)}${notAssessed ? ` ${notAssessed} check${notAssessed === 1 ? ' is' : 's are'} not assessed; each gives its reason below.` : ''}</p></div><div class="gtxt"><div class="gb"><h5>Location basis</h5><span class="tag">${stationName ? escapeHtml(stationName) : 'No station assigned'}</span><p>${Number.isFinite(region?.stationDistanceKm) ? `${formatDistance(region.stationDistanceKm)} km from the course.` : 'Station distance is not available.'} ${soilText}</p>${distanceWarning?`<span class="tag bad">${escapeHtml(distanceWarning)}</span>`:''}</div><div class="gb"><h5>Assessment basis</h5><span class="tag">${escapeHtml(basisLabel(basis))}</span><p>The model compares with the year of your reported consumption when it is available; otherwise with the 1-in-10 dry year (P90), with the normal year (P50) alongside. No model equation or parameter is adjusted to change the result.</p></div></div></div>`;
}

function parameterRecordForPath(records, path) {
  return records.find(record => record.path === path);
}

function renderReportData(checks, region, totalUse, answers) {
  const records = parameterRecords(parameters, data.meta.sources);
  const placeholderPaths = [...new Set(checks.flatMap(item => item.placeholdersUsed ?? []))].sort();
  const placeholders = placeholderPaths.map(path => {
    const record = parameterRecordForPath(records, path);
    return `<li><code>${escapeHtml(path)}</code>${record ? ` — ${formatValue(record.value)} ${escapeHtml(record.unit)}. ${escapeHtml(record.note)}` : ''}</li>`;
  }).join('') || '<li>None reported for this run.</li>';
  const assumptions = records
    .filter(record => record.status === 'assumption' && !record.source)
    .map(record => `<li><code>${escapeHtml(record.path)}</code> — ${formatValue(record.value)} ${escapeHtml(record.unit)}. ${escapeHtml(record.note)}</li>`)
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
      : mappedSoil ? 'your questionnaire answer'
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
    ? `${formatDistance(region.stationDistanceKm)} km`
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
    ? `<p class="distance-warning">Station-distance warning: ${formatDistance(region.stationDistanceKm)} km exceeds ${formatDistance(stationDistanceWarningKm)} km; local rainfall may differ, so model-based checks are estimated.</p>`
    : '';
  const assumptionCount = records.filter(record => record.status === 'assumption' && !record.source).length;
  return `${warning}<details class="report-data"><summary><span class="rd-title">Data and assumptions</span><span class="rd-meta">Station, soil, parameter version, ${placeholderPaths.length} placeholder${placeholderPaths.length === 1 ? '' : 's'} and ${assumptionCount} team assumption${assumptionCount === 1 ? '' : 's'} used in this report</span></summary>${recordHtml}</details>
    <section class="report-print-assumptions" aria-hidden="true"><h3>Data and assumptions</h3><p>${escapeHtml(stationName)}; ${distance}; soil ${soilValue} (${escapeHtml(soilSource)}); parameter version ${escapeHtml(parameters._meta.version)}. ${placeholderPaths.length} placeholder parameter path(s) used. See full report for notes.</p></section>`;
}

function printSuggestionSummary(plan) {
  const grouped = ['use', 'source'].map(stream => {
    const items = plan.fallback
      ? plan.generalPractices.filter(solution => solution.stream === stream).map(solution => ({ solution, addresses: [] }))
      : plan.categories[stream];
    const heading = `<h4>${stream === 'use' ? 'Reduce water use' : 'Change water source'}</h4>`;
    if (!items.length) return `${heading}<p class="fine">No suggestions in this group for your answers.</p>`;
    return `${heading}<ul>${items.map(item => {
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
  performance.mark('freedrop-report-render-start');
  const answers = st.answers || {};
  const region = st.region || {};
  const body = $('repBody');
  body.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'say';
  loading.textContent = 'Calculating…';
  body.appendChild(loading);
  let climate = null;
  let climateSnapshot = null;
  let climateError = null;
  if (region.station) {
    try {
      climateSnapshot = await loadWeatherSnapshot(region.station);
      climate = climateSnapshot.data;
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
  const weather = weatherProvenance(region.station, climateSnapshot);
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
    <div class="rhead"><h2>Situation <em>report</em></h2><div class="rmeta">Course in<strong>${escapeHtml(region.name)}</strong>Postcode ${escapeHtml(region.postcode || region.pc4 || 'not available')}<br>${stationName ? `${escapeHtml(stationName)}${Number.isFinite(region.stationDistanceKm) ? `, ${formatDistance(region.stationDistanceKm)} km away` : ''}<br>` : 'No KNMI station assigned<br>'}${new Date().toLocaleDateString('en-GB', { day:'numeric', month:'long', year:'numeric' })}<br>Parameter version ${escapeHtml(parameters._meta.version)}<br>${escapeHtml(weather.text)}</div></div>
    ${region.example ? '<p class="example-note" role="note"><strong>Example course.</strong> These are made-up figures for a fictional 18-hole course near Enschede. Edit the answers or enter your own postcode to see your course.</p>' : ''}
    ${weather.note ? `<p class="say na" role="note">${escapeHtml(weather.note)}</p>` : ''}
    ${renderReportHeadline(totalUse)}
    ${renderDryYearChart(totalUse, surfaceUse)}
    ${renderStorageSummary(storage)}
    ${printSuggestionSummary(suggestionPlan)}
    ${climateError ? `<p class="say na" role="alert">Climate data could not be loaded: ${escapeHtml(climateError.message)}</p>` : ''}
    <section class="report-detailed" aria-labelledby="report-checks-title">
      <div class="rsum"><div><b>${assessed.length}</b><span>checks assessed</span></div><div class="hot"><b>${flaggedChecks.length}</b><span>above the selected-need bands</span></div><div><b>${checks.length - assessed.length}</b><span>not assessed, with reasons</span></div>${jumpLinks ? `<div><span>Jump to</span><div class="chips">${jumpLinks}</div></div>` : ''}</div>
      ${generalReport(checks, region, climate)}
      <h3 id="report-checks-title" class="report-checks-title">Detailed checks</h3>
      ${checks.map((item, index) => `<article class="f ${flagged(item) ? 'flag' : ''}" id="f-${escapeHtml(item.id)}"><span class="fnum">${String(index + 1).padStart(2, '0')}</span><div class="fl"><h4>${escapeHtml(item.title)}</h4><p class="rule">${escapeHtml(CHECK_DESCRIPTIONS[item.id] ?? item.explanation)}</p></div><div class="fr"><span class="tag ${flagged(item) ? 'bad' : ''}">${escapeHtml(statusLabel(item.status))}</span>${checkDetails(item)}</div></article>`).join('')}
    </section>
    ${renderReportData(checks, region, totalUse, answers)}
    <div class="report-actions"><button class="btn ghost" id="rEdit">Edit your answers</button><button class="btn ghost" id="rPrint">Print or save as PDF</button><button class="btn ghost" id="exportInputs">Export inputs.csv</button><button class="btn ghost" id="exportResults">Export results_by_year.csv</button><button class="btn ghost" id="exportParameters">Export parameters.csv</button><button class="btn" id="rNext">See suggestions</button></div>`;
  const reportHeading = body.querySelector('h2');
  reportHeading.tabIndex = -1;
  reportHeading.focus({ preventScroll: true });
  performance.mark('freedrop-report-render-end');
  performance.measure('freedrop-report-render', 'freedrop-report-render-start', 'freedrop-report-render-end');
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

return renderReport;
}
