import assert from 'node:assert/strict';
import test from 'node:test';
import { nearestStation, searchAddresses, searchAddressesOrKeepPostcode } from '../js/data/location.js';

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
  const match = nearestStation(53.217, 6.57, {
    260: { name: 'De Bilt', lat: 52.1, lon: 5.18 },
    290: { name: 'Twenthe Airport', lat: 52.274, lon: 6.891 },
    999: { name: 'Groningen Synthetic', lat: 53.22, lon: 6.57 }
  });
  assert.equal(match.station, '999');
  assert.ok(match.distanceKm < 1);
});
