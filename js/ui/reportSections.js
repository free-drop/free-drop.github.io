import { formatDepth, formatPercent, formatVolume } from './format.js';
import { t } from './i18n.js';

const SURFACES = [
  ['greens', 'Greens'],
  ['tees', 'Tees'],
  ['fairways', 'Fairways'],
  ['other', 'Other']
].map(([id, label]) => [id, t(label)]);

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
function assessed(item) {
  return item && item.status !== 'notAssessed';
}

// Plain-language note on the headline range (methods.md, "Ranges"): one-at-a-time parameter envelope, not year-to-year weather.
const rangeNote = () => `<details class="calc range-note"><summary>${t('What does the range mean?')}</summary>
      <p>${t('Some values in the model are not known exactly: how evenly the sprinklers water, how deep the roots go, how dry the soil may get before you irrigate, and how much water the grass uses. The range shows the need when each of these is set to the low or the high end of what the literature reports, one value at a time. If your soil type is not known, it also covers the sandy soil types.')}</p>
      <p>${t('The range is not about the weather: the difference between a normal and a dry year is shown separately below. If your use is inside the range, the gap may come from these uncertainties. If it is well above the top, these uncertainties are less likely to explain it on their own.')}</p>
    </details>`;

/**
 * 7. The headline as a picture: one bar from 0 m³, with the status zones (on target ≤ onTargetMax × need,
 * above ≤ aboveMax × need, well above beyond), the need range as a shaded band, and markers for the
 * modelled need and the course's use. Decorative: the sentence above it carries the same numbers.
 */
function useBar(totalUse, useBands) {
  const need = totalUse.reference?.selectedM3;
  const use = totalUse.value?.consumptionM3;
  const low = totalUse.range?.low;
  const high = totalUse.range?.high;
  const onTarget = useBands?.onTargetMax?.value;
  const above = useBands?.aboveMax?.value;
  if (![need, use, low, high, onTarget, above].every(Number.isFinite) || need <= 0) return '';
  const max = Math.max(high, use, need * above) * 1.1;
  const pct = value => Math.min(100, Math.max(0, value / max * 100));
  const labelAt = value => Math.min(86, Math.max(14, pct(value)));
  const okEnd = pct(need * onTarget);
  const aboveEnd = pct(need * above);
  return `<figure class="usebar" aria-hidden="true">
      <div class="ub-label ub-label-need" style="left:${labelAt(need)}%">${t('Modelled need')} <b>${formatVolume(need)} m³</b></div>
      <div class="ub-track">
        <span class="ub-zone ub-ok" style="left:0;width:${okEnd}%"></span>
        <span class="ub-zone ub-above" style="left:${okEnd}%;width:${aboveEnd - okEnd}%"></span>
        <span class="ub-zone ub-well" style="left:${aboveEnd}%;width:${100 - aboveEnd}%"></span>
        <span class="ub-range" style="left:${pct(low)}%;width:${pct(high) - pct(low)}%"></span>
        <span class="ub-need" style="left:${pct(need)}%"></span>
        <span class="ub-use" style="left:${pct(use)}%"></span>
      </div>
      <div class="ub-label ub-label-use" style="left:${labelAt(use)}%">${t('Your use')} <b>${formatVolume(use)} m³</b></div>
      <figcaption class="ub-legend"><span class="ub-key ub-key-ok">${t('On target')}</span><span class="ub-key ub-key-above">${t('Above')}</span><span class="ub-key ub-key-well">${t('Well above')}</span><span class="ub-key ub-key-range">${t('Range of the modelled need')}</span></figcaption>
    </figure>`;
}

function statusSentence(status, useBands) {
  if (!['ok', 'above', 'wellAbove'].includes(status) || !Number.isFinite(useBands?.aboveMax?.value)) return '';
  const percent = formatPercent((useBands.aboveMax.value - 1) * 100);
  const text = t(status === 'ok'
    ? 'Your use is on target: at or below the modelled need.'
    : status === 'above'
      ? 'Your use is above the modelled need, by at most {percent}%.'
      : 'Your use is well above the modelled need: more than {percent}% over it.', { percent });
  return `<p class="ub-status ub-status-${status}">${text}</p>`;
}

export function renderReportHeadline(totalUse, useBands = null) {
  if (!assessed(totalUse) || !totalUse.value) {
    const reason = (totalUse?.reason || t('Course use and modelled need could not be compared.'))
      .replace(/[.!?\s]+$/, '');
    const question = /consumption|verbruik/i.test(reason) ? 'consumption'
      : /area|hole|oppervlak|holes/i.test(reason) ? 'areas'
        : /climate|station|klimaat/i.test(reason) ? 'location' : 'consumption';
    return `<section class="report-headline" aria-labelledby="headline-title"><h3 id="headline-title">${t('At a glance')}</h3>
      <p>${escapeHtml(t('Modelled need versus actual use is not assessed: {reason}', { reason }))} <button type="button" class="inline-link" data-go-question="${question}">${t('Go to the relevant question')}</button>.</p></section>`;
  }
  const value = totalUse.value;
  const basis = totalUse.basis === 'P90' ? t('the 1-in-10 dry year') : totalUse.basis?.startsWith('y')
    ? t('the {year} basis year', { year: totalUse.basis.slice(1) }) : t('the selected basis year');
  const gapPercent = Number.isFinite(totalUse.reference?.selectedM3) && totalUse.reference.selectedM3 !== 0
    ? value.gapM3 / totalUse.reference.selectedM3 * 100
    : null;
  return `<section class="report-headline" aria-labelledby="headline-title"><h3 id="headline-title">${t('At a glance')}</h3>
    <p>${t('For {basis}, modelled need is <strong>{need} m³</strong> (range {low}–{high} m³); actual use is <strong>{use} m³</strong>; the gap is <strong>{gap}</strong>.', {
      basis: escapeHtml(basis),
      need: formatVolume(totalUse.reference?.selectedM3),
      low: formatVolume(totalUse.range?.low),
      high: formatVolume(totalUse.range?.high),
      use: formatVolume(value.consumptionM3),
      gap: `${formatVolume(value.gapM3)} m³${gapPercent === null ? '' : ` (${formatPercent(gapPercent)}%)`}`
    })}</p>
    ${statusSentence(totalUse.status, useBands)}
    ${useBar(totalUse, useBands)}
    ${rangeNote()}</section>`;
}

function annualSurfaceValue(annualResults, year, surface, key) {
  const values = annualResults.flatMap(result => {
    const annual = result.years.find(item => item.year === year);
    const value = annual?.surfaces?.[surface]?.[key];
    return Number.isFinite(value) ? [value] : [];
  }).sort((left, right) => left - right);
  if (!values.length) return null;
  const middle = (values.length - 1) / 2;
  const lower = Math.floor(middle);
  return values[lower] + (values[Math.ceil(middle)] - values[lower]) * (middle - lower);
}

function surfaceActual(surfaceUse, id) {
  const item = surfaceUse?.value?.surfaces?.find(surface => surface.surface === id);
  return Number.isFinite(item?.value?.useMm) ? item.value.useMm : null;
}

export function renderDryYearChart(totalUse, surfaceUse) {
  const demand = totalUse?.demandBySurface;
  if (!demand || !totalUse.annualResults?.length) {
    return `<section class="dry-year-chart"><h3>${t('Seasonal need by surface')}</h3><p class="say na">${t('The modelled surface series is not available for this location.')}</p></section>`;
  }
  const areas = totalUse.value?.areasM2;
  const surfaces = SURFACES.filter(([id]) => !areas || !(Number.isFinite(areas[id]) && areas[id] <= 0)).map(([id, label]) => {
    const normal = demand[id]?.P50Mm ?? null;
    const dry = demand[id]?.P90Mm ?? null;
    const y2018 = annualSurfaceValue(totalUse.annualResults, 2018, id, 'igrossMm');
    const actual = surfaceActual(surfaceUse, id);
    return { id, label, normal, dry, y2018, actual };
  });
  const values = surfaces.flatMap(surface => [surface.normal, surface.dry, surface.y2018, surface.actual])
    .filter(Number.isFinite);
  const maximum = Math.max(1, ...values);
  const axisMaximum = Math.ceil(maximum / 50) * 50 || 50;
  const chartWidth = 630;
  const scale = value => value === null ? 0 : Math.max(0, Math.min(chartWidth, value / axisMaximum * chartWidth));
  const tickValues = [0, 0.25, 0.5, 0.75, 1].map(fraction => axisMaximum * fraction);
  const svgRows = surfaces.map((surface, index) => {
    const y = 53 + index * 64;
    const bars = [
      [t('P50 normal year'), surface.normal, 'bar-p50', y],
      [t('P90 1-in-10 dry year'), surface.dry, 'bar-p90', y + 15],
      ['2018', surface.y2018, 'bar-2018', y + 30]
    ];
    const barSvg = bars.map(([label, value, className, top]) => value === null
      ? `<text x="168" y="${top + 10}" class="chart-na">${label}: ${t('not available')}</text>`
      : `<rect class="${className}" x="168" y="${top}" width="${scale(value)}" height="10" rx="3"><title>${label}: ${formatDepth(value)} mm</title></rect>`).join('');
    const marker = surface.actual === null ? ''
      : `<path class="chart-actual" d="M ${168 + scale(surface.actual)} ${y - 2} v 46"><title>${t('Actual use')}: ${formatDepth(surface.actual)} mm</title></path>`;
    return `<text class="chart-surface" x="0" y="${y + 22}">${surface.label}</text>${barSvg}${marker}`;
  }).join('');
  const gridBottom = 54 + surfaces.length * 64;
  const axis = tickValues.map(value => {
    const x = 168 + scale(value);
    return `<line class="chart-grid" x1="${x}" y1="40" x2="${x}" y2="${gridBottom}"/><text class="chart-tick" x="${x}" y="${gridBottom + 20}" text-anchor="middle">${formatDepth(value)}</text>`;
  }).join('');
  const table = surfaces.map(surface => `<tr><th scope="row">${surface.label}</th><td>${surface.normal === null ? t('Not available') : `${formatDepth(surface.normal)} mm`}</td><td>${surface.dry === null ? t('Not available') : `${formatDepth(surface.dry)} mm`}</td><td>${surface.y2018 === null ? t('2018 not available') : `${formatDepth(surface.y2018)} mm`}</td><td>${surface.actual === null ? t('Not provided') : `${formatDepth(surface.actual)} mm`}</td></tr>`).join('');
  return `<section class="dry-year-chart" aria-labelledby="dry-year-title"><h3 id="dry-year-title">${t('Seasonal need by surface')}</h3>
    <p class="fine">${t('Gross irrigation depth (mm). A marker shows actual use when it can be calculated from your answers.')}</p>
    <svg class="dry-year-svg" viewBox="0 0 820 ${gridBottom + 40}" role="img" aria-labelledby="chart-title chart-desc">
      <title id="chart-title">${t('Normal, dry-year, and 2018 irrigation need by surface')}</title>
      <desc id="chart-desc">${t('Horizontal bars show P50 normal-year need, P90 one-in-ten dry-year need, and 2018 need in millimetres. A marker indicates actual use when known.')}</desc>
      ${axis}${svgRows}<text class="chart-axis-label" x="483" y="${gridBottom + 38}" text-anchor="middle">${t('Gross irrigation depth (mm)')}</text>
    </svg>
    <div class="chart-legend"><span><i class="legend-p50"></i>${t('P50 normal year')}</span><span><i class="legend-p90"></i>${t('P90 1-in-10 dry year')}</span><span><i class="legend-2018"></i>2018</span><span><i class="legend-actual"></i>${t('Actual use')}</span></div>
    <details class="calc chart-table-toggle"><summary>${t('Show as a table')}</summary><table class="chart-table"><caption>${t('Text alternative: modelled and actual irrigation depth by surface, in millimetres.')}</caption><thead><tr><th>${t('Surface')}</th><th>${t('P50 normal year')}</th><th>${t('P90 dry year')}</th><th>2018</th><th>${t('Actual use')}</th></tr></thead><tbody>${table}</tbody></table></details>
  </section>`;
}

export function renderStorageSummary(storage) {
  if (!storage || storage.status === 'notAssessed' || !storage.value) {
    return `<section class="storage-summary" aria-labelledby="storage-summary-title"><h3 id="storage-summary-title">${t('Storage')}</h3><p>${escapeHtml(storage?.reason || t('Storage self-sufficiency is not assessed.'))}</p></section>`;
  }
  const dryYear = storage.value.P90;
  return `<section class="storage-summary" aria-labelledby="storage-summary-title"><h3 id="storage-summary-title">${t('Storage')}</h3>
    <p>${t('In a 1-in-10 dry year, your pond covers about <strong>{share}%</strong> of irrigation demand.', { share: formatPercent(dryYear.selfSufficiencyPct) })}</p>
    ${storage.flags?.includes('leakageNotMeasured') ? `<p class="distance-warning">${t('You report that the pond leaks, but leakage is not measured, so the real share is lower than this.')}</p>` : ''}
    <p class="fine">${escapeHtml(storage.explanation)}</p></section>`;
}
