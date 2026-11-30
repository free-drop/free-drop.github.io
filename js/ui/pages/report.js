import { runChecks } from '../../model/checks.js';
import { droughtFrequency } from '../../model/demand.js';
import { buildSuggestionPlan } from '../../model/suggestions.js';
import { buildInputsCsv, buildParametersCsv, buildResultsByYearCsv, buildResultsRows, parameterRecords } from '../csvExport.js';
import { renderDryYearChart, renderReportHeadline, renderStorageSummary } from '../reportSections.js';
import { $, escapeHtml, flagged, formatNumber, formatVolume } from './shared.js';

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

function checkDetails(item) {
  const estimated = item.estimated ? '<span class="tag">Estimated</span>' : '';
  if (item.id === 'totalUse' && item.value) {
    return `<p class="big">${formatVolume(item.value.consumptionM3)}<small>m³ per year</small></p>
      <p class="say">${formatNumber(item.value.consumptionMm)} mm over the irrigated area; ratio to selected need: ${item.value.ratio.toFixed(2)}; gap: ${formatVolume(item.value.gapM3)} m³.${item.value.consumptionKnownText?` Figure source: ${escapeHtml(item.value.consumptionKnownText)}.`:''}</p>
      <p class="rule">Need (${escapeHtml(item.basis)}): ${formatVolume(item.reference.selectedM3)} m³ (range ${formatVolume(item.range.low)}–${formatVolume(item.range.high)}); P50: ${formatVolume(item.reference.P50M3)} m³; P90: ${formatVolume(item.reference.P90M3)} m³.</p>`;
  }
  if (item.id === 'surfaceUse') {
    const rows = item.value.surfaces.map(surface => surface.status === 'notAssessed'
      ? `<tr><th>${escapeHtml(surface.surface)}</th><td colspan="3">Not assessed: ${escapeHtml(surface.reason)}</td></tr>`
      : `<tr><th>${escapeHtml(surface.surface)}</th><td>${formatVolume(surface.value.useM3)} m³ (${formatNumber(surface.value.useMm)} mm)</td><td>${formatVolume(surface.reference.selectedM3)} m³ (range ${formatVolume(surface.range.low)}–${formatVolume(surface.range.high)}); P50 ${formatNumber(surface.reference.P50Mm)} mm, P90 ${formatNumber(surface.reference.P90Mm)} mm</td><td>${escapeHtml(surface.status)}${surface.value.ratio!==undefined?` (ratio ${surface.value.ratio.toFixed(2)})`:''}</td></tr>`).join('');
    return `${estimated}<table><thead><tr><th>Surface</th><th>Use</th><th>Need and sensitivity range</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table><p class="say">Basis: ${escapeHtml(item.basis)}. ${escapeHtml(item.explanation)}</p>`;
  }
  if(item.id==='storage'&&item.value){
    const p50=item.value.P50,p90=item.value.P90;
    return `<p class="say">P50 self-sufficiency: ${formatNumber(p50.selfSufficiencyPct)}%; external shortfall ${formatVolume(p50.externalShortfallM3)} m³; overflow ${formatVolume(p50.overflowM3)} m³.</p>
      <p class="say">P90 self-sufficiency: ${formatNumber(p90.selfSufficiencyPct)}%; external shortfall ${formatVolume(p90.externalShortfallM3)} m³; overflow ${formatVolume(p90.overflowM3)} m³.</p>
      <p class="say">P90 capacity needed for 100% self-sufficiency: ${item.value.storageNeededForSelfSufficiencyM3===null?'not achievable':`${formatVolume(item.value.storageNeededForSelfSufficiencyM3)} m³`}.</p>${estimated}`;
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
    return `<p class="big">${formatVolume(item.value.consumptionM3)}<small>m³ per year</small></p><p class="say">${escapeHtml(item.explanation)}</p>`;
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
    <div class="rhead"><h2>Situation <em>report</em></h2><div class="rmeta">Course in<strong>${escapeHtml(region.name)}</strong>Postcode ${escapeHtml(region.postcode || region.pc4 || 'not available')}<br>${stationName ? `${escapeHtml(stationName)}${Number.isFinite(region.stationDistanceKm) ? `, ${formatNumber(region.stationDistanceKm)} km away` : ''}<br>` : 'No KNMI station assigned<br>'}${new Date().toLocaleDateString('en-GB', { day:'numeric', month:'long', year:'numeric' })}<br>Parameter version ${escapeHtml(parameters._meta.version)}<br>${escapeHtml(weather.text)}</div></div>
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
      ${checks.map((item, index) => `<article class="f ${flagged(item) ? 'flag' : ''}" id="f-${escapeHtml(item.id)}"><span class="fnum">${String(index + 1).padStart(2, '0')}</span><div class="fl"><h4>${escapeHtml(item.title)}</h4><p class="rule">${escapeHtml(item.explanation)}</p></div><div class="fr"><span class="tag ${flagged(item) ? 'bad' : ''}">${item.status === 'notAssessed' ? 'Not assessed' : item.status === 'info' ? 'Context' : item.status === 'wellAbove' ? 'Well above' : item.status === 'above' ? 'Above' : 'On target'}</span>${checkDetails(item)}</div></article>`).join('')}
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
