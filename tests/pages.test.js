import assert from 'node:assert/strict';
import test from 'node:test';
import { createWeather, escapeHtml, flagged, formatNumber } from '../js/ui/pages/shared.js';

test('shared formatting helpers keep the report wording', () => {
  assert.equal(formatNumber(1234.56), '1,234.6');
  assert.equal(formatNumber(Number.NaN), 'not available');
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
