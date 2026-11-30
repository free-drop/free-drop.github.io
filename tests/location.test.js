import assert from 'node:assert/strict';
import test from 'node:test';
import { nearestStation, searchAddresses, searchAddressesOrKeepPostcode } from '../js/data/location.js';
import { evaluateStationEligibility } from '../js/data/stationEligibility.js';

test('PDOK address search returns at most five address suggestions with postcode coordinates', async () => {
  let requestUrl;
  const fetchMock = async url => {
    requestUrl = new URL(url);
    return {
      ok: true,
      json: async () => ({
        response: {
          docs: Array.from({ length: 6 }, (_, index) => ({
            weergavenaam: `Street ${index + 1}, Groningen`,
            postcode: `971${index} AB`,
            centroide_ll: 'POINT(6.57 53.22)'
          }))
        }
      })
    };
  };
  const suggestions = await searchAddresses('Street, Groningen', fetchMock);
  assert.equal(requestUrl.searchParams.get('fq'), 'type:adres');
  assert.equal(requestUrl.searchParams.get('rows'), '5');
  assert.equal(suggestions.length, 5);
  assert.deepEqual(suggestions[0], {
    label: 'Street 1, Groningen',
    postcode: '9710 AB',
    pc4: '9710',
    lat: 53.22,
    lon: 6.57
  });
});

test('address-search errors preserve the resolved postcode fallback', async () => {
  const postcodeLocation = { pc4: '9711', station: '290', lat: 53.217, lon: 6.57 };
  const result = await searchAddressesOrKeepPostcode(
    'Groningen',
    postcodeLocation,
    async () => { throw new Error('offline'); },
    100
  );
  assert.equal(result.fallback, true);
  assert.equal(result.postcodeLocation, postcodeLocation);
  assert.deepEqual(result.suggestions, []);
  assert.match(result.error.message, /offline/);
});

test('address-search timeouts preserve the resolved postcode fallback', async () => {
  const postcodeLocation = { pc4: '7511', station: '290', lat: 52.22, lon: 6.9 };
  const fetchMock = (_url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
  const result = await searchAddressesOrKeepPostcode('Twente', postcodeLocation, fetchMock, 5);
  assert.equal(result.fallback, true);
  assert.equal(result.postcodeLocation, postcodeLocation);
  assert.match(result.error.message, /timed out/);
});

test('nearest station uses eligible station summaries and haversine distance', () => {
  const years = Array.from({ length: 20 }, (_, index) => 2007 + index);
  const parameters = {
    stationMinSeasons: { value: 20 },
    stationMaxGapSeasons: { value: 2 }
  };
  const match = nearestStation(53.217, 6.57, {
    _meta: { latestDataSeason: 2026 },
    stations: {
      260: { name: 'De Bilt', lat: 52.1, lon: 5.18, years },
      290: { name: 'Twenthe Airport', lat: 52.274, lon: 6.891, years },
      998: { name: 'Closed nearby station', lat: 53.216, lon: 6.57, years: Array.from({ length: 20 }, (_, index) => 2004 + index) },
      999: { name: 'Groningen Synthetic', lat: 53.22, lon: 6.57, years }
    }
  }, parameters);
  assert.equal(match.station, '999');
  assert.ok(match.distanceKm < 1);
});

test('shared station eligibility identifies incomplete, short, closed, and eligible records', () => {
  const completeSeasons = (start, count) => Object.fromEntries(
    Array.from({ length: count }, (_, index) => [String(start + index), { complete: true }])
  );
  const incompleteSeasons = Object.fromEntries(
    [2025, 2026].map(year => [String(year), { complete: false }])
  );
  const results = {
    incomplete: evaluateStationEligibility(incompleteSeasons, 2026, 20, 2),
    tooFew: evaluateStationEligibility(completeSeasons(2024, 3), 2026, 20, 2),
    closed: evaluateStationEligibility(completeSeasons(2004, 20), 2026, 20, 2),
    eligible: evaluateStationEligibility(completeSeasons(2007, 20), 2026, 20, 2)
  };
  assert.ok(results.incomplete.reasons.includes('incomplete'));
  assert.deepEqual(results.tooFew.reasons, ['too few seasons']);
  assert.deepEqual(results.closed.reasons, ['closed']);
  assert.deepEqual(results.eligible.reasons, []);
});

test('consumption-year bounds follow the station climate years and fall back to all stations', async () => {
  const { stationYearRange } = await import('../js/data/stationEligibility.js');
  const stations = { stations: { 1: { years: [1999, 2000, 2025] }, 2: { years: [1991, 2026] } } };
  assert.deepEqual(stationYearRange(stations, 1, 2026), { firstYear: 1999, lastYear: 2025, stationSpecific: true });
  assert.deepEqual(stationYearRange(stations, 99, 2026), { firstYear: 1991, lastYear: 2026, stationSpecific: false });
  assert.equal(stationYearRange(stations, 2, 2024).lastYear, 2024);
  assert.equal(stationYearRange({ stations: {} }, 1, 2026), null);
});
