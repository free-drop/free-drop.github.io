import assert from 'node:assert/strict';
import test from 'node:test';
import {
  renderDryYearChart,
  renderReportHeadline,
  renderStorageSummary
} from '../js/ui/reportSections.js';

const annualResults = [{
  soilUnit: 'B01',
  years: [
    { year: 2018, surfaces: { greens: { igrossMm: 120 }, tees: { igrossMm: 90 }, fairways: { igrossMm: 60 }, other: { igrossMm: 30 } } },
    { year: 2019, surfaces: { greens: { igrossMm: 80 }, tees: { igrossMm: 70 }, fairways: { igrossMm: 50 }, other: { igrossMm: 20 } } }
  ]
}];
const demandBySurface = Object.fromEntries([
  ['greens', 100, 140],
  ['tees', 80, 110],
  ['fairways', 50, 90],
  ['other', 20, 40]
].reduce((entries, [surface, p50, p90]) => {
  entries.push([surface, { P50Mm: p50, P90Mm: p90 }]);
  return entries;
}, []));
const fullTotalUse = {
  status: 'ok',
  basis: 'P90',
  value: { consumptionM3: 1200, gapM3: 200 },
  reference: { selectedM3: 1000 },
  range: { low: 900, high: 1100 },
  demandBySurface,
  annualResults
};
const surfaceUse = {
  value: {
    surfaces: [
      { surface: 'greens', value: { useMm: 120 } },
      { surface: 'tees', value: { useMm: 80 } }
    ]
  }
};

test('report headline and dry-year chart render full model and actual-use data', () => {
  assert.match(renderReportHeadline(fullTotalUse), /1-in-10 dry year/);
  assert.match(renderReportHeadline(fullTotalUse), /1,200 m³/);
  const chart = renderDryYearChart(fullTotalUse, surfaceUse);
  assert.match(chart, /<svg/);
  assert.match(chart, /P50 normal year/);
  assert.match(chart, /P90 1-in-10 dry year/);
  assert.match(chart, /Actual use/);
  assert.match(chart, /Text alternative/);
});

test('headline explains missing assessment and chart labels unavailable 2018 values', () => {
  const notAssessed = {
    ...fullTotalUse,
    status: 'notAssessed',
    reason: 'Annual consumption was not provided.',
    annualResults: [{ soilUnit: 'B01', years: annualResults[0].years.filter(year => year.year !== 2018) }]
  };
  assert.match(renderReportHeadline(notAssessed), /not assessed/);
  assert.match(renderReportHeadline(notAssessed), /data-go-question="consumption"/);
  const chart = renderDryYearChart(notAssessed, surfaceUse);
  assert.match(chart, /2018 not available/);
  assert.match(chart, /2018: not available/);
});

test('storage summary uses plain 1-in-10 dry-year wording and preserves caveats', () => {
  const markup = renderStorageSummary({
    status: 'info',
    value: { P90: { selfSufficiencyPct: 42 } },
    explanation: 'Each season starts full; seepage is not included.'
  });
  assert.match(markup, /1-in-10 dry year/);
  assert.match(markup, /42%/);
  assert.match(markup, /seepage is not included/);
});

test('headline volumes are whole cubic metres with thousands separators', () => {
  const html = renderReportHeadline({
    ...fullTotalUse,
    value: { consumptionM3: 48000, gapM3: 267.6 },
    reference: { selectedM3: 47732.4 },
    range: { low: 41364.7, high: 61176.4 }
  });
  assert.match(html, /47,732 m³/);
  assert.match(html, /range 41,365–61,176 m³/);
  assert.doesNotMatch(html, /\d\.\d m³/);
});
