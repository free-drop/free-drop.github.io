import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runChecks } from '../js/model/checks.js';
import { loadClimate } from '../js/data/loadData.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const data = {
  parameters: await readJson('data/parameters.json'),
  soils: await readJson('data/soils.json'),
  stations: await readJson('data/stations.json')
};
const climate = makeSyntheticClimate([2018, 2019, 2020]);
const courseCase = JSON.parse(await readFile(join(ROOT, 'fixtures/course_case_synthetic.json'), 'utf8'));
const areaAnswers = { Greens: 2500, Tees: 1800, Fairways: 62000, Other: 15000 };
const baseLocation = { pc4: '7511', station: '290', stationDistanceKm: 3, soilUnit: 'B01', gt: null, waterschap: 1 };

test('use bands treat exactly 1.00 and 1.25 as on-target and above, then flag above 1.25', () => {
  const baseline = checksFor({ areas: areaAnswers, consumption: 0 });
  const reference = getCheck(baseline, 'totalUse').reference.P90M3;
  assert.ok(reference > 0);

  assert.equal(getCheck(checksFor({ areas: areaAnswers, consumption: reference }), 'totalUse').status, 'ok');
  assert.equal(getCheck(checksFor({ areas: areaAnswers, consumption: reference * 1.25 }), 'totalUse').status, 'above');
  assert.equal(getCheck(checksFor({ areas: areaAnswers, consumption: reference * 1.250001 }), 'totalUse').status, 'wellAbove');
});

test('unknown site soil uses the all-soil envelope and is marked estimated', () => {
  const checks = runChecks(
    { areas: areaAnswers, consumption: 30000 },
    { ...baseLocation, soilUnit: null },
    data,
    climate
  );
  const total = getCheck(checks, 'totalUse');
  assert.equal(total.estimated, true);
  assert.ok(total.range.low < total.range.high);
  assert.match(total.explanation, /all sandy soil types/);
});

test('missing surface areas are estimated from hole count', () => {
  const checks = checksFor({ holes: 18, consumption: 30000 });
  const total = getCheck(checks, 'totalUse');
  assert.equal(total.estimated, true);
  assert.ok(total.reference.P90M3 > 0);
  assert.match(total.explanation, /estimated from the number of holes/);
});

test('missing station, climate, areas, and source data produce explicit not-assessed reasons', () => {
  const noStation = runChecks({ consumption: 20000 }, { ...baseLocation, station: null }, data, climate);
  assert.equal(getCheck(noStation, 'totalUse').status, 'notAssessed');
  assert.match(getCheck(noStation, 'totalUse').reason, /No KNMI station/);

  const noClimate = runChecks({ areas: areaAnswers, consumption: 20000 }, baseLocation, data, null);
  assert.equal(getCheck(noClimate, 'totalUse').status, 'notAssessed');
  assert.match(getCheck(noClimate, 'totalUse').reason, /Climate data/);

  const noAreas = runChecks({ consumption: 20000 }, baseLocation, data, climate);
  assert.equal(getCheck(noAreas, 'totalUse').status, 'notAssessed');
  assert.match(getCheck(noAreas, 'totalUse').reason, /areas are missing/);
  assert.equal(getCheck(noAreas, 'surfaceUse').value.notAssessed.length, 4);
  assert.ok(getCheck(noAreas, 'surfaceUse').value.notAssessed.every(surface => surface.reason));
  assert.equal(getCheck(noAreas, 'sources').status, 'notAssessed');
  assert.ok(getCheck(noAreas, 'sources').reason);
});

test('age of one year remains informational and raises no age flag', () => {
  const checks = runChecks({ age: 1 }, { ...baseLocation, station: null }, data, null);
  const system = getCheck(checks, 'system');
  assert.equal(system.status, 'info');
  assert.equal(system.value.ageYears, 1);
  assert.equal(system.flags.includes('age'), false);
});

test('system placeholders are reported and a non-zero synthetic course runs end to end', () => {
  const measuredTotal = Object.values(courseCase.measuredM3).reduce((sum, value) => sum + value, 0);
  const answers = {
    consumption: measuredTotal,
    areas: Object.fromEntries(Object.entries(courseCase.areasM2).map(([key, value]) => [key, value])),
    distribution: Object.fromEntries(Object.entries(courseCase.measuredM3)
      .map(([key, value]) => [key, value / measuredTotal * 100])),
    sources: { 'Surface water': 100 },
    allowed: 10000,
    smart: { answer: 'no' },
    dayspray: { answer: 'yes' },
    buffers: { answer: 'no' },
    age: 18
  };
  const checks = runChecks(answers, baseLocation, data, climate);
  const total = getCheck(checks, 'totalUse');
  assert.ok(total.reference.P50M3 > 0);
  assert.ok(total.reference.P90M3 > 0);
  assert.ok(total.range.low <= total.range.high);
  assert.equal(getCheck(checks, 'drought').status, 'info');
  assert.deepEqual(getCheck(checks, 'sources').flags, ['srcS']);
  assert.deepEqual(getCheck(checks, 'storage').flags, ['noBuf']);
  assert.deepEqual(getCheck(checks, 'system').flags, ['smart', 'day']);
  assert.deepEqual(getCheck(checks, 'allowed').flags, ['over']);
  assert.ok(getCheck(checks, 'system').placeholdersUsed.every(path => path.includes('DUbyCondition')));
  assert.ok(checks.every(item => item.status !== 'notAssessed' || item.reason));
});

test('climate loader validates station days and caches a successful station request', async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async url => {
    requests += 1;
    assert.equal(url, 'data/climate/991.json');
    return {
      ok: true,
      json: async () => ({
        station: '991',
        days: [{ date: '2020-04-01', P_mm: 0, ETref_mm: 1 }]
      })
    };
  };
  try {
    const [first, second] = await Promise.all([loadClimate('991'), loadClimate('991')]);
    assert.equal(first, second);
    assert.equal(requests, 1);
    assert.equal(first.days[0].ETref_mm, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function checksFor(answers) {
  return runChecks(answers, baseLocation, data, climate);
}

function getCheck(checks, id) {
  const found = checks.find(item => item.id === id);
  assert.ok(found, `missing ${id} check`);
  return found;
}

function makeSyntheticClimate(years) {
  const days = [];
  for (const year of years) {
    for (let date = new Date(Date.UTC(year, 3, 1)); date <= new Date(Date.UTC(year, 9, 31)); date.setUTCDate(date.getUTCDate() + 1)) {
      const day = date.getUTCDate();
      const month = date.getUTCMonth() + 1;
      const rainy = (day + month) % 8 === 0;
      days.push({
        date: date.toISOString().slice(0, 10),
        P_mm: rainy ? 12 : 0.4,
        ETref_mm: 2.8 + ((day + month) % 5) * 0.25
      });
    }
  }
  return { station: '290', synthetic: true, days };
}

async function readJson(path) {
  return JSON.parse(await readFile(join(ROOT, '..', path), 'utf8'));
}
