import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { EXAMPLE_ANSWERS, EXAMPLE_POSTCODE, exampleAnswers } from '../js/data/exampleCourse.js';
import { expandClimate } from '../js/data/climateFormat.js';
import { basisLabel, runChecks } from '../js/model/checks.js';
import { renderDryYearChart } from '../js/ui/reportSections.js';

const readJson = async path => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));

async function exampleRun() {
  const names = ['parameters', 'soils', 'stations', 'questions', 'weights', 'sources', 'meta', 'postcodes'];
  const data = Object.fromEntries(await Promise.all(names.map(async name => [name, await readJson(`data/${name}.json`)])));
  const postcode = data.postcodes.pc4[EXAMPLE_POSTCODE.pc4];
  const region = { station: postcode.station, stationDistanceKm: postcode.stationDistanceKm, pc4: EXAMPLE_POSTCODE.pc4, example: true };
  const climate = expandClimate(await readJson(`data/climate/${postcode.station}.json`), { station: String(postcode.station), season: data.parameters.season });
  return { data, checks: runChecks(exampleAnswers(), region, data, climate) };
}

test('every example answer belongs to a question', async () => {
  const ids = new Set((await readJson('data/questions.json')).questions.map(question => question.id));
  for (const key of Object.keys(EXAMPLE_ANSWERS)) assert.ok(ids.has(key), `unknown question id ${key}`);
});

test('example answers are copied, so editing them never changes the constant', () => {
  const copy = exampleAnswers();
  copy.areas.greens = 1;
  assert.equal(EXAMPLE_ANSWERS.areas.greens, 13356);
});

test('the example course gives an assessed report with areas for every surface', async () => {
  const { checks } = await exampleRun();
  const total = checks.find(item => item.id === 'totalUse');
  assert.notEqual(total.status, 'notAssessed');
  assert.equal(total.value.areasM2.other, 0);
  const surfaces = checks.find(item => item.id === 'surfaceUse').value.surfaces;
  assert.equal(surfaces.find(surface => surface.surface === 'other').area, 0);
  assert.equal(surfaces.find(surface => surface.surface === 'greens').area, 13356);
});

test('the chart leaves out a surface whose area is zero', async () => {
  const { checks } = await exampleRun();
  const html = renderDryYearChart(checks.find(item => item.id === 'totalUse'), checks.find(item => item.id === 'surfaceUse'));
  assert.match(html, />Greens</);
  assert.doesNotMatch(html, />Other</);
});

test('comparison bases have plain-language labels', () => {
  assert.equal(basisLabel('P90'), '1-in-10 dry year (P90)');
  assert.equal(basisLabel('P50'), 'normal year (P50)');
  assert.equal(basisLabel('y2025'), '2025, your reported year');
});
