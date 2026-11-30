import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { expandClimate } from '../js/data/climateFormat.js';
import { runCourse, sensitivity, summarise } from '../js/model/demand.js';

const readJson = async path => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));

async function fixture() {
  const [parameters, soils, stations] = await Promise.all([
    readJson('data/parameters.json'),
    readJson('data/soils.json'),
    readJson('data/stations.json')
  ]);
  const station = Object.keys(stations.stations)[0];
  const climate = expandClimate(await readJson(`data/climate/${station}.json`), { station, season: parameters.season }).days;
  const soilUnit = Object.keys(soils.units)[0];
  const course = { areasM2: { greens: 10000, tees: 8000, fairways: 120000, other: 50000 }, soilUnit };
  return { parameters, soils, climate, course };
}

function withValue(params, surface, name, value) {
  const copy = structuredClone(params);
  copy.surfaces[surface][name].value = value;
  return copy;
}

test('fast sensitivity equals a full-course run for every surface and bound', async () => {
  const { parameters, soils, climate, course } = await fixture();
  const fast = sensitivity(climate, course, parameters, soils, 'P90');
  for (const surface of ['greens', 'tees', 'fairways', 'other']) {
    for (const name of ['DU', 'Zr', 'p', 'MAD', 'Kc']) {
      for (const bound of ['low', 'high']) {
        const entry = parameters.surfaces[surface][name];
        const value = entry[bound] ?? entry.value;
        const full = summarise(runCourse(climate, course, withValue(parameters, surface, name, value), soils));
        const expected = full.surfaces[surface].P90.grossMm;
        assert.equal(fast.surfaces[surface].parameterRanges[name][`${bound}Mm`], expected, `${surface}.${name} ${bound}`);
      }
    }
  }
});

test('one soil-envelope sensitivity run stays within an interactive budget', async () => {
  const { parameters, soils, climate, course } = await fixture();
  sensitivity(climate, course, parameters, soils, 'P90');
  const started = performance.now();
  for (const soilUnit of Object.keys(soils.units)) sensitivity(climate, { ...course, soilUnit }, parameters, soils, 'P90');
  const elapsed = performance.now() - started;
  // Measured at about 0.3 s on a laptop after the Phase 10.3 caching; the budget leaves room for slow CI machines.
  assert.ok(elapsed < 5000, `soil-envelope sensitivity took ${Math.round(elapsed)} ms`);
});
