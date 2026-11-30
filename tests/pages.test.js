import assert from 'node:assert/strict';
import test from 'node:test';
import { createWeather, escapeHtml, flagged } from '../js/ui/pages/shared.js';
import { formatArea, formatDepth, formatDistance, formatPercent, formatRatio, formatValue, formatVolume } from '../js/ui/format.js';

test('shared formatting helpers keep the report wording', () => {
  assert.equal(formatVolume(51550.4), '51,550');
  assert.equal(formatDepth(1257.94), '1,258');
  assert.equal(formatArea(109674), '109,674');
  assert.equal(formatPercent(17.5), '18');
  assert.equal(formatRatio(1), '1.00');
  assert.equal(formatRatio(3.2567), '3.26');
  assert.equal(formatDistance(4.12), '4.1');
  assert.equal(formatDistance(25), '25');
  assert.equal(formatValue(1.25), '1.25');
  assert.equal(formatValue(0.012), '0.012');
  assert.equal(formatVolume(Number.NaN), 'not available');
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(flagged({ status: 'above' }), true);
  assert.equal(flagged({ status: 'wellAbove' }), true);
  assert.equal(flagged({ status: 'ok' }), false);
});

test('an offline climate download gives a plain-language error and can be retried', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new TypeError('Failed to fetch');
  };
  try {
    const data = { parameters: { season: null }, stations: { stations: {}, _meta: {} } };
    const weather = createWeather(data);
    await assert.rejects(weather.loadWeatherSnapshot('99901'), /check your internet connection/i);
    await assert.rejects(weather.loadWeatherSnapshot('99901'), /check your internet connection/i);
    assert.equal(calls, 2, 'a failed download is not cached, so a later attempt fetches again');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
