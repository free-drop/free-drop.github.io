import { formatDepth, formatPercent, formatVolume } from './format.js';

const SURFACES = [
  ['greens', 'Greens'],
  ['tees', 'Tees'],
  ['fairways', 'Fairways'],
  ['other', 'Other']
];

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
function assessed(item) {
  return item && item.status !== 'notAssessed';
}

// Plain-language note on the headline range (methods.md, "Ranges"): one-at-a-time parameter envelope, not year-to-year weather.
const RANGE_NOTE = `<details class="calc range-note"><summary>What does the range mean?</summary>
      <p>Some values in the model are not known exactly: how evenly the sprinklers water, how deep the roots go, how dry the soil may get before you irrigate, and how much water the grass uses. The range shows the need when each of these is set to the low or the high end of what the literature reports, one value at a time. If your soil type is not known, it also covers the sandy soil types.</p>
      <p>The range is not about the weather: the difference between a normal and a dry year is shown separately below. If your use is inside the range, the gap may come from these uncertainties. If it is well above the top, these uncertainties are less likely to explain it on their own.</p>
    </details>`;

export function renderReportHeadline(totalUse) {
  if (!assessed(totalUse) || !totalUse.value) {
    const reason = (totalUse?.reason || 'Course use and modelled need could not be compared.')
      .replace(/[.!?\s]+$/, '');
    const question = /consumption/i.test(reason) ? 'consumption'
      : /area|hole/i.test(reason) ? 'areas'
        : /climate|station/i.test(reason) ? 'location' : 'consumption';
    return `<section class="report-headline" aria-labelledby="headline-title"><h3 id="headline-title">At a glance</h3>
      <p>Modelled need versus actual use is not assessed: ${escapeHtml(reason)} <button type="button" class="inline-link" data-go-question="${question}">Go to the relevant question</button>.</p></section>`;
  }
  const value = totalUse.value;
  const basis = totalUse.basis === 'P90' ? 'the 1-in-10 dry year' : totalUse.basis?.startsWith('y')
    ? `the ${totalUse.basis.slice(1)} basis year` : 'the selected basis year';
  const gapPercent = Number.isFinite(totalUse.reference?.selectedM3) && totalUse.reference.selectedM3 !== 0
    ? value.gapM3 / totalUse.reference.selectedM3 * 100
    : null;
  return `<section class="report-headline" aria-labelledby="headline-title"><h3 id="headline-title">At a glance</h3>
    <p>For ${escapeHtml(basis)}, modelled need is <strong>${formatVolume(totalUse.reference?.selectedM3)} m³</strong> (range ${formatVolume(totalUse.range?.low)}–${formatVolume(totalUse.range?.high)} m³); actual use is <strong>${formatVolume(value.consumptionM3)} m³</strong>; the gap is <strong>${formatVolume(value.gapM3)} m³${gapPercent === null ? '' : ` (${formatPercent(gapPercent)}%)`}</strong>.</p>
    ${RANGE_NOTE}</section>`;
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
    return `<section class="dry-year-chart"><h3>Seasonal need by surface</h3><p class="say na">The modelled surface series is not available for this location.</p></section>`;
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
      ['P50 normal year', surface.normal, 'bar-p50', y],
      ['P90 1-in-10 dry year', surface.dry, 'bar-p90', y + 15],
      ['2018', surface.y2018, 'bar-2018', y + 30]
    ];
    const barSvg = bars.map(([label, value, className, top]) => value === null
      ? `<text x="168" y="${top + 10}" class="chart-na">${label}: not available</text>`
      : `<rect class="${className}" x="168" y="${top}" width="${scale(value)}" height="10" rx="3"><title>${label}: ${formatDepth(value)} mm</title></rect>`).join('');
    const marker = surface.actual === null ? ''
      : `<path class="chart-actual" d="M ${168 + scale(surface.actual)} ${y - 2} v 46"><title>Actual use: ${formatDepth(surface.actual)} mm</title></path>`;
    return `<text class="chart-surface" x="0" y="${y + 22}">${surface.label}</text>${barSvg}${marker}`;
  }).join('');
  const gridBottom = 54 + surfaces.length * 64;
  const axis = tickValues.map(value => {
    const x = 168 + scale(value);
    return `<line class="chart-grid" x1="${x}" y1="40" x2="${x}" y2="${gridBottom}"/><text class="chart-tick" x="${x}" y="${gridBottom + 20}" text-anchor="middle">${formatDepth(value)}</text>`;
  }).join('');
  const table = surfaces.map(surface => `<tr><th scope="row">${surface.label}</th><td>${surface.normal === null ? 'Not available' : `${formatDepth(surface.normal)} mm`}</td><td>${surface.dry === null ? 'Not available' : `${formatDepth(surface.dry)} mm`}</td><td>${surface.y2018 === null ? '2018 not available' : `${formatDepth(surface.y2018)} mm`}</td><td>${surface.actual === null ? 'Not provided' : `${formatDepth(surface.actual)} mm`}</td></tr>`).join('');
  return `<section class="dry-year-chart" aria-labelledby="dry-year-title"><h3 id="dry-year-title">Seasonal need by surface</h3>
    <p class="fine">Gross irrigation depth (mm). A marker shows actual use when it can be calculated from your answers.</p>
    <svg class="dry-year-svg" viewBox="0 0 820 ${gridBottom + 40}" role="img" aria-labelledby="chart-title chart-desc">
      <title id="chart-title">Normal, dry-year, and 2018 irrigation need by surface</title>
      <desc id="chart-desc">Horizontal bars show P50 normal-year need, P90 one-in-ten dry-year need, and 2018 need in millimetres. A marker indicates actual use when known.</desc>
      ${axis}${svgRows}<text class="chart-axis-label" x="483" y="${gridBottom + 38}" text-anchor="middle">Gross irrigation depth (mm)</text>
    </svg>
    <div class="chart-legend"><span><i class="legend-p50"></i>P50 normal year</span><span><i class="legend-p90"></i>P90 1-in-10 dry year</span><span><i class="legend-2018"></i>2018</span><span><i class="legend-actual"></i>Actual use</span></div>
    <table class="chart-table"><caption>Text alternative: modelled and actual irrigation depth by surface, in millimetres.</caption><thead><tr><th>Surface</th><th>P50 normal year</th><th>P90 dry year</th><th>2018</th><th>Actual use</th></tr></thead><tbody>${table}</tbody></table>
  </section>`;
}

export function renderStorageSummary(storage) {
  if (!storage || storage.status === 'notAssessed' || !storage.value) {
    return `<section class="storage-summary" aria-labelledby="storage-summary-title"><h3 id="storage-summary-title">Storage</h3><p>${escapeHtml(storage?.reason || 'Storage self-sufficiency is not assessed.')}</p></section>`;
  }
  const dryYear = storage.value.P90;
  return `<section class="storage-summary" aria-labelledby="storage-summary-title"><h3 id="storage-summary-title">Storage</h3>
    <p>In a 1-in-10 dry year, your pond covers about <strong>${formatPercent(dryYear.selfSufficiencyPct)}%</strong> of irrigation demand.</p>
    ${storage.flags?.includes('leakageNotMeasured') ? '<p class="distance-warning">You report that the pond leaks, but leakage is not measured, so the real share is lower than this.</p>' : ''}
    <p class="fine">${escapeHtml(storage.explanation)}</p></section>`;
}
