import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../proxy/worker.js';

test('KDP proxy refuses requests until dataset configuration is confirmed', async () => {
  const response = await worker.fetch(
    new Request('https://worker.example/season?station=290'),
    {},
    { waitUntil() {} }
  );
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /TODO\(team\)/);
});

test('KDP proxy validates the station query before checking configuration', async () => {
  const response = await worker.fetch(
    new Request('https://worker.example/season?station=not-a-station'),
    {},
    { waitUntil() {} }
  );
  assert.equal(response.status, 400);
});
