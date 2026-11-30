import { basisLabel, runChecks } from '../../model/checks.js';
import { droughtFrequency } from '../../model/demand.js';
import { buildSuggestionPlan } from '../../model/suggestions.js';
import { buildInputsCsv, buildParametersCsv, buildResultsByYearCsv, buildResultsRows, parameterRecords } from '../csvExport.js';
import { renderDryYearChart, renderReportHeadline, renderStorageSummary } from '../reportSections.js';
import { t, language } from '../i18n.js';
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

const SURFACE_LABELS = { greens: t('Greens'), tees: t('Tees'), fairways: t('Fairways'), other: t('Other') };

/** Plain-language status for a check or a surface row. */
const STATUS_LABELS = { ok: t('On target'), above: t('Above'), wellAbove: t('Well above'), info: t('Context'), notAssessed: t('Not assessed') };
const statusLabel = (status, surface = null) => surface === 'fairways' && status === 'info'
  ? t('Survival practice')
  : STATUS_LABELS[status] ?? status;

/** 9. Status badge: one colour and one icon per status, so the status never relies on colour alone. */
const STATUS_ICONS = { ok: '✓', above: '▲', wellAbove: '▲▲', info: 'i', notAssessed: '–' };
const statusTag = (status, surface = null) => `<span class="tag st st-${escapeHtml(status)}"><span class="st-icon" aria-hidden="true">${STATUS_ICONS[status] ?? ''}</span>${escapeHtml(statusLabel(status, surface))}</span>`;

/** 10. The one figure that sums up a check, shown in its collapsed row on phones. */
function keyFigure(item) {
  const value = item.value ?? {};
  if (item.status === 'notAssessed') return '';
  if (item.id === 'totalUse') return `${formatVolume(value.consumptionM3)} m³ · ${formatRatio(value.ratio)}`;
  if (item.id === 'surfaceUse') {
    const above = (value.surfaces ?? []).filter(surface => surface.status === 'above' || surface.status === 'wellAbove').length;
    const assessed = (value.surfaces ?? []).filter(surface => surface.status !== 'notAssessed').length;
    return t('{above} of {assessed} above', { above, assessed });
  }
  if (item.id === 'drought') return `${formatDepth(value.medianDeficitMm)} mm`;
  if (item.id === 'sources') {
    const [source, share] = Object.entries(value).filter(([, amount]) => Number.isFinite(amount) && amount > 0).sort((a, b) => b[1] - a[1])[0] ?? [];
    return source ? `${escapeHtml(t(source))} ${formatPercent(share)}%` : '';
  }
  if (item.id === 'storage') return `${formatPercent(value.P90?.selfSufficiencyPct)}%`;
  if (item.id === 'allowed' && Number.isFinite(value.allowedM3)) return `${formatVolume(value.consumptionM3)} / ${formatVolume(value.allowedM3)} m³`;
  return '';
}

/** What each check does, shown beside its result; the result itself is on the right. */
const CHECK_DESCRIPTIONS = {
  totalUse: t('Compares your reported annual use with the modelled need for the same year.'),
  surfaceUse: t('Splits your use over the surfaces with your distribution shares and compares each with its modelled need.'),
  drought: t('How dry the seasons at your KNMI station have been: the April–September precipitation deficit.'),
  sources: t('Which water sources you use, and how exposed each is to restrictions in dry periods.'),
  storage: t('How much of your irrigation your pond can supply, simulated day by day for every season.'),
  system: t('What your irrigation system and monitoring tell us. Context only: it does not change the model.'),
  allowed: t('Your use compared with the volume your permit allows.')
};

/** A collapsed note with the full calculation text of a check. */
const LEAK_WARNING = t('You report that the pond leaks. Leakage is not in this estimate, so the pond covers less than shown. Measure the level drop over a dry week and add it to your answers.');

function seepageText(seepage) {
  if (!seepage) return t('not included');
  if (seepage.source === 'measured') return t('{rate} mm per day, from your level-drop reading', { rate: formatRate(seepage.mmPerDay) });
  if (seepage.source === 'reportedNotMeasured') return t('reported, not measured — not included');
  return t('not included (none reported)');
}

const calcNote = item => item.explanation
  ? `<details class="calc"><summary>${t('How this was calculated')}</summary><p>${escapeHtml(item.explanation)}</p></details>`
  : '';

function surfaceTable(item) {
  const visible = item.value.surfaces.filter(surface => !(Number.isFinite(surface.area) && surface.area <= 0));
  const rows = visible.map(surface => {
    const label = SURFACE_LABELS[surface.surface] ?? surface.surface;
    if (surface.status === 'notAssessed') {
      return `<tr><th scope="row">${escapeHtml(label)}</th><td colspan="4" class="na">${escapeHtml(t('Not assessed: {reason}', { reason: surface.reason }))}</td></tr>`;
    }
    const area = Number.isFinite(surface.area) ? `<small>${formatArea(surface.area)} m²</small>` : '';
    return `<tr><th scope="row">${escapeHtml(label)}${area}</th>`
      + `<td class="col-num">${formatVolume(surface.value.useM3)} m³<small>${formatDepth(surface.value.useMm)} mm</small></td>`
      + `<td class="col-num">${formatVolume(surface.reference.selectedM3)} m³<small>${formatVolume(surface.range.low)}–${formatVolume(surface.range.high)} m³</small></td>`
      + `<td class="col-num">${formatRatio(surface.value.ratio)}</td>`
      + `<td>${statusTag(surface.status, surface.surface)}</td></tr>`;
  }).join('');
  return `<div class="table-scroll"><table class="surface-table">
    <thead><tr><th scope="col">${t('Surface')}</th><th scope="col" class="col-num">${t('Use')}</th><th scope="col" class="col-num">${t('Need')}<small>${escapeHtml(t('{basis}; range', { basis: basisLabel(item.basis, language()) }))}</small></th><th scope="col" class="col-num">${t('Use ÷ need')}</th><th scope="col">${t('Status')}</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function checkDetails(item) {
  const estimated = item.estimated ? `<span class="tag">${t('Estimated')}</span>` : '';
  if (item.id === 'totalUse' && item.value) {
    return `<p class="big">${formatVolume(item.value.consumptionM3)}<small>${t('m³ per year')}</small></p>
      <dl class="kv">
        <div><dt>${escapeHtml(t('Modelled need ({basis})', { basis: basisLabel(item.basis, language()) }))}</dt><dd>${formatVolume(item.reference.selectedM3)} m³ <small>${t('range {low}–{high} m³', { low: formatVolume(item.range.low), high: formatVolume(item.range.high) })}</small></dd></div>
        <div><dt>${t('Normal year (P50) · dry year (P90)')}</dt><dd>${formatVolume(item.reference.P50M3)} m³ · ${formatVolume(item.reference.P90M3)} m³</dd></div>
        <div><dt>${t('Gap · use ÷ need')}</dt><dd>${formatVolume(item.value.gapM3)} m³ · ${formatRatio(item.value.ratio)}</dd></div>
        <div><dt>${t('Depth over the irrigated area')}</dt><dd>${formatDepth(item.value.consumptionMm)} mm</dd></div>
        ${item.value.consumptionKnownText ? `<div><dt>${t('Figure source')}</dt><dd>${escapeHtml(item.value.consumptionKnownText)}</dd></div>` : ''}
      </dl>${estimated}${calcNote(item)}`;
  }
  if (item.id === 'surfaceUse' && item.value) {
    return `${estimated}${surfaceTable(item)}${calcNote(item)}`;
  }
  if (item.id === 'storage' && item.value) {
    const p50 = item.value.P50, p90 = item.value.P90;
    const needed = item.value.storageNeededForSelfSufficiencyM3;
    return `<div class="table-scroll"><table class="storage-table">
      <thead><tr><th scope="col">${t('Season')}</th><th scope="col" class="col-num">${t('Pond covers')}</th><th scope="col" class="col-num">${t('From other sources')}</th></tr></thead>
      <tbody>
        <tr><th scope="row">${t('Normal (median)')}</th><td class="col-num">${formatPercent(p50.selfSufficiencyPct)}%</td><td class="col-num">${formatVolume(p50.externalShortfallM3)} m³</td></tr>
        <tr><th scope="row">${t('1-in-10 dry')}</th><td class="col-num">${formatPercent(p90.selfSufficiencyPct)}%</td><td class="col-num">${formatVolume(p90.externalShortfallM3)} m³</td></tr>
      </tbody></table></div>
      <dl class="kv">
        <div><dt>${t('Pond capacity for 100% in a dry year')}</dt><dd>${needed === null ? t('not achievable with the modelled inflows') : `${formatVolume(needed)} m³`}</dd></div>
        <div><dt>${t('Overflow lost · median · wet years (90th percentile)')}</dt><dd>${formatVolume(p50.overflowM3)} m³ · ${formatVolume(p90.overflowM3)} m³</dd></div>
        <div><dt>${t('Leakage (seepage)')}</dt><dd>${seepageText(item.value.seepage)}</dd></div>
      </dl>${item.flags.includes('leakageNotMeasured') ? `<p class="distance-warning">${LEAK_WARNING}</p>` : ''}${estimated}${calcNote(item)}`;
  }
  if (item.id === 'sources' && item.value) {
    const rows = Object.entries(item.value).filter(([, share]) => share !== null)
      .map(([source, share]) => `<li>${escapeHtml(t(source))}: ${formatPercent(share)}%</li>`).join('');
    // The explanation starts by repeating the shares already listed; show only the rest.
    const context = String(item.explanation ?? '').replace(/^[^.]*%\.\s*/, '');
    return `${rows ? `<ul>${rows}</ul>` : ''}${item.reason ? `<p class="say na">${escapeHtml(t('Not assessed: {reason}', { reason: item.reason }))}</p>` : context ? `<p class="say">${escapeHtml(context)}</p>` : ''}`;
  }
  if (item.value && item.id === 'allowed') {
    return `<p class="big">${formatVolume(item.value.consumptionM3)}<small>${t('m³ per year')}</small></p><p class="say">${escapeHtml(item.explanation)}</p>`;
  }
  return `${estimated}<p class="say${item.status === 'notAssessed' ? ' na' : ''}">${escapeHtml(item.reason || item.explanation)}</p>`;
}

function generalReport(checks, region, climate) {
  const attention = checks.filter(flagged).length;
  const notAssessed = checks.filter(item => item.status === 'notAssessed').length;
  const station = data.stations.stations[String(region?.station)];
  const stationName = station?.name ?? climate?._meta?.stationName ?? (region?.station ? t('KNMI station {station}', { station: region.station }) : null);
  const total = checks.find(item => item.id === 'totalUse');
  const distanceWarning = Number.isFinite(region?.stationDistanceKm)
    && region.stationDistanceKm > stationDistanceWarningKm
    ? t('The matched station is more than {distance} km away; local rainfall may differ, so model-based results are estimated.', { distance: formatDistance(stationDistanceWarningKm) })
    : null;
  const soilUnits = total?.value?.soilUnits ?? [];
  const soilText = region?.soilUnit
    ? escapeHtml(t('Site soil unit {unit}.', { unit: region.soilUnit }))
    : soilUnits.length === 1
      ? escapeHtml(t('Questionnaire maps the site to soil unit {unit}.', { unit: soilUnits[0] }))
      : t('Site soil is unknown; model results use the envelope across soil types.');
  const bandsNote = t('These bands are a team design choice, not a regulatory standard.');
  const intro = attention
    ? `${attention === 1 ? t('1 model-based use check exceeds the selected modelled-need bands.') : t('{n} model-based use checks exceed the selected modelled-need bands.', { n: attention })} ${bandsNote}`
    : `${t('No assessed model-based use check exceeds the selected modelled-need bands.')} ${bandsNote}`;
  const notAssessedText = notAssessed === 1
    ? t('1 check is not assessed; each gives its reason below.')
    : t('{n} checks are not assessed; each gives its reason below.', { n: notAssessed });
  const basis = total?.basis ?? 'P90';
  return `<div class="gen"><div><h3>${t('Model summary')}</h3><p class="lead">${escapeHtml(intro)}${notAssessed ? ` ${escapeHtml(notAssessedText)}` : ''}</p></div><div class="gtxt"><div class="gb"><h5>${t('Location basis')}</h5><span class="tag">${stationName ? escapeHtml(stationName) : t('No station assigned')}</span><p>${Number.isFinite(region?.stationDistanceKm) ? t('{distance} km from the course.', { distance: formatDistance(region.stationDistanceKm) }) : t('Station distance is not available.')} ${soilText}</p>${distanceWarning?`<span class="tag bad">${escapeHtml(distanceWarning)}</span>`:''}</div><div class="gb"><h5>${t('Assessment basis')}</h5><span class="tag">${escapeHtml(basisLabel(basis, language()))}</span><p>${t('The model compares with the year of your reported consumption when it is available; otherwise with the 1-in-10 dry year (P90), with the normal year (P50) alongside. No model equation or parameter is adjusted to change the result.')}</p></div></div></div>`;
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
  }).join('') || `<li>${t('None reported for this run.')}</li>`;
  const assumptions = records
    .filter(record => record.status === 'assumption' && !record.source)
    .map(record => `<li><code>${escapeHtml(record.path)}</code> — ${formatValue(record.value)} ${escapeHtml(record.unit)}. ${escapeHtml(record.note)}</li>`)
    .join('') || `<li>${t('None.')}</li>`;
  const station = data.stations.stations[String(region.station)];
  const stationName = station?.name ?? (region.station ? t('KNMI station {station}', { station: region.station }) : t('Not assigned'));
  const questionnaireSoil = answers.soil?.answer ?? answers.soil ?? null;
  const mappedSoil = data.soils.questionnaireMap[questionnaireSoil] ?? null;
  const modelledSoils = totalUse?.value?.soilUnits ?? [];
  const soilUnit = region.soilUnit ?? mappedSoil;
  const soilDescription = soilUnit ? data.soils.units[soilUnit]?.name ?? '' : '';
  const soilSource = region.soilSource
    ? data.meta.sources[region.soilSource]?.title ?? region.soilSource
    : region.soilUnit ? t('Checked test-course record')
      : mappedSoil ? t('your questionnaire answer')
        : questionnaireSoil === 'clay' || questionnaireSoil === 'peat'
          ? t('Questionnaire answer; this soil type is not represented')
          : modelledSoils.length
            ? t('Site soil not known; model uses the available sandy soil units')
            : t('Site soil not known; no soil-based run is available');
  const soilValue = soilUnit
    ? `${escapeHtml(soilUnit)}${soilDescription ? ` — ${escapeHtml(soilDescription)}` : ''}`
    : questionnaireSoil === 'clay' || questionnaireSoil === 'peat'
      ? escapeHtml(modelledSoils.length
        ? t('{soil} (not modelled; sandy-soil envelope used)', { soil: t(questionnaireSoil === 'clay' ? 'Clay' : 'Peat') })
        : t('{soil} (not modelled; no soil-based result available)', { soil: t(questionnaireSoil === 'clay' ? 'Clay' : 'Peat') }))
      : modelledSoils.length
        ? escapeHtml(t('Not known; modelled soils: {soils}', { soils: modelledSoils.join(', ') }))
        : t('Not known');
  const groundwaterSource = data.meta.sources['bro-soil-map']?.title ?? 'bro-soil-map';
  const distance = Number.isFinite(region.stationDistanceKm)
    ? `${formatDistance(region.stationDistanceKm)} km`
    : t('not available');
  const recordHtml = `
    <dl class="provenance">
      <div><dt>${t('KNMI station')}</dt><dd>${escapeHtml(stationName)} (${escapeHtml(String(region.station ?? ''))}); ${distance}. ${t('Source: KNMI station metadata.')}${region.addressBased ? ` ${t('Based on your address.')}` : ''}</dd></div>
      <div><dt>${t('Soil')}</dt><dd>${soilValue}; ${escapeHtml(soilSource)}${region.soilCheckedOn ? `, ${escapeHtml(t('checked {date}', { date: region.soilCheckedOn }))}` : ''}.</dd></div>
      <div><dt>${t('Groundwater class')}</dt><dd>${escapeHtml(region.gt || t('Not known'))}${region.gt ? `; ${escapeHtml(t('source: {source}', { source: groundwaterSource }))}.` : '.'}</dd></div>
      <div><dt>${t('Parameter version')}</dt><dd>${escapeHtml(parameters._meta.version)}.</dd></div>
    </dl>
    <h4>${t('Placeholder parameters used')}</h4><ul>${placeholders}</ul>
    <h4>${t('Team-choice assumptions (status “assumption”, no source)')}</h4><ul>${assumptions}</ul>
    ${language() === 'nl' ? `<p class="fine">${t('Parameter notes are in English: they are technical notes for the project team.')}</p>` : ''}`;
  const warning = Number.isFinite(region.stationDistanceKm) && region.stationDistanceKm > stationDistanceWarningKm
    ? `<p class="distance-warning">${t('Station-distance warning: {distance} km exceeds {limit} km; local rainfall may differ, so model-based checks are estimated.', { distance: formatDistance(region.stationDistanceKm), limit: formatDistance(stationDistanceWarningKm) })}</p>`
    : '';
  const assumptionCount = records.filter(record => record.status === 'assumption' && !record.source).length;
  return `${warning}<details class="report-data"><summary><span class="rd-title">${t('Data and assumptions')}</span><span class="rd-meta">${t('Station, soil, parameter version, placeholders ({placeholders}) and team assumptions ({assumptions}) used in this report', { placeholders: placeholderPaths.length, assumptions: assumptionCount })}</span></summary>${recordHtml}</details>
    <section class="report-print-assumptions" aria-hidden="true"><h3>${t('Data and assumptions')}</h3><p>${escapeHtml(stationName)}; ${distance}; ${t('soil')} ${soilValue} (${escapeHtml(soilSource)}); ${t('parameter version')} ${escapeHtml(parameters._meta.version)}. ${t('Placeholder parameters used: {n}. See the full report for notes.', { n: placeholderPaths.length })}</p></section>`;
}

function printSuggestionSummary(plan) {
  const grouped = ['use', 'source'].map(stream => {
    const items = plan.fallback
      ? plan.generalPractices.filter(solution => solution.stream === stream).map(solution => ({ solution, addresses: [] }))
      : plan.categories[stream];
    const heading = `<h4>${stream === 'use' ? t('Reduce water use') : t('Change water source')}</h4>`;
    if (!items.length) return `${heading}<p class="fine">${t('No suggestions in this group for your answers.')}</p>`;
    return `${heading}<ul>${items.map(item => {
      const solution = item.solution;
      const addresses = item.addresses.length
        ? ` — ${t('addresses: {labels}', { labels: item.addresses.map(address => address.label).join(', ') })}`
        : ` — ${t('general good practice')}`;
      return `<li>${escapeHtml(solution.title)}${escapeHtml(addresses)}</li>`;
    }).join('')}</ul>`;
  }).join('');
  return `<section class="print-suggestions"><h3>${t('Top suggestions')}</h3>${grouped}</section>`;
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
  loading.textContent = t('Calculating…');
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
  const stationName = station?.name ?? climate?._meta?.stationName ?? (region.station ? t('KNMI station {station}', { station: region.station }) : null);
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
    <div class="rhead"><h2>${t('Situation <em>report</em>')}</h2><div class="rmeta">${t('Course in')}<strong>${escapeHtml(region.name)}</strong>${t('Postcode')} ${escapeHtml(region.postcode || region.pc4 || t('not available'))}<br>${stationName ? `${escapeHtml(stationName)}${Number.isFinite(region.stationDistanceKm) ? `, ${escapeHtml(t('{distance} km away', { distance: formatDistance(region.stationDistanceKm) }))}` : ''}<br>` : `${t('No KNMI station assigned')}<br>`}${new Date().toLocaleDateString(language() === 'nl' ? 'nl-NL' : 'en-GB', { day:'numeric', month:'long', year:'numeric' })}<br>${t('Parameter version')} ${escapeHtml(parameters._meta.version)}<br>${escapeHtml(weather.text)}</div></div>
    ${region.example ? `<p class="example-note" role="note">${t('<strong>Example course.</strong> These are made-up figures for a fictional 18-hole course near Enschede. Edit the answers or enter your own postcode to see your course.')}</p>` : ''}
    ${weather.note ? `<p class="say na" role="note">${escapeHtml(weather.note)}</p>` : ''}
    ${renderReportHeadline(totalUse, parameters.useBands)}
    <div class="rsum rsum-top"><div><b>${assessed.length}</b><span>${t('checks assessed')}</span></div><div class="hot"><b>${flaggedChecks.length}</b><span>${t('above the selected-need bands')}</span></div><div><b>${checks.length - assessed.length}</b><span>${t('not assessed, with reasons')}</span></div>${jumpLinks ? `<div><span>${t('Jump to')}</span><div class="chips">${jumpLinks}</div></div>` : ''}</div>
    ${renderDryYearChart(totalUse, surfaceUse)}
    ${renderStorageSummary(storage)}
    ${printSuggestionSummary(suggestionPlan)}
    ${climateError ? `<p class="say na" role="alert">${escapeHtml(t('Climate data could not be loaded: {message}', { message: climateError.message }))}</p>` : ''}
    <section class="report-detailed" aria-labelledby="report-checks-title">
      ${generalReport(checks, region, climate)}
      <h3 id="report-checks-title" class="report-checks-title">${t('Detailed checks')}</h3>
      ${checks.map((item, index) => `<article class="f ${flagged(item) ? 'flag' : ''}" id="f-${escapeHtml(item.id)}"><span class="fnum">${String(index + 1).padStart(2, '0')}</span><div class="fl"><h4><button type="button" class="f-toggle" aria-expanded="true" aria-controls="fbody-${escapeHtml(item.id)}"><span class="f-title">${escapeHtml(item.title)}</span><span class="f-sum">${statusTag(item.status)}<span class="f-key">${keyFigure(item)}</span></span></button></h4><p class="rule">${escapeHtml(CHECK_DESCRIPTIONS[item.id] ?? item.explanation)}</p></div><div class="fr" id="fbody-${escapeHtml(item.id)}">${statusTag(item.status)}${checkDetails(item)}</div></article>`).join('')}
    </section>
    ${renderReportData(checks, region, totalUse, answers)}
    <div class="report-actions"><button class="btn ghost" id="rEdit">${t('Edit your answers')}</button><button class="btn ghost" id="rPrint">${t('Print or save as PDF')}</button><button class="btn ghost" id="exportInputs">${t('Export {file}', { file: 'inputs.csv' })}</button><button class="btn ghost" id="exportResults">${t('Export {file}', { file: 'results_by_year.csv' })}</button><button class="btn ghost" id="exportParameters">${t('Export {file}', { file: 'parameters.csv' })}</button><button class="btn" id="rNext">${t('See suggestions')}</button></div>`;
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
  // 10. On phones each check starts as one line (title, status, key figure); tap to open it.
  const setOpen = (article, open) => {
    article.classList.toggle('collapsed', !open);
    article.querySelector('.f-toggle').setAttribute('aria-expanded', String(open));
  };
  const collapseOnPhone = matchMedia('(max-width: 720px)').matches;
  body.querySelectorAll('article.f').forEach(article => {
    setOpen(article, !collapseOnPhone);
    article.querySelector('.f-toggle').onclick = () => setOpen(article, article.classList.contains('collapsed'));
  });
  document.querySelectorAll('[data-go]').forEach(button => button.onclick = () => {
    const target = $(button.dataset.go);
    if (target.matches('article.f')) setOpen(target, true);
    target.scrollIntoView({ behavior:'smooth', block:'start' });
  });
  document.querySelectorAll('[data-go-question]').forEach(button => button.onclick = () => {
    WW.go('quiz');
    $('qform').querySelector(`[data-id="${button.dataset.goQuestion}"]`)?.scrollIntoView({ behavior:'smooth', block:'center' });
  });
}

return renderReport;
}
