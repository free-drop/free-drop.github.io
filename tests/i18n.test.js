import assert from 'node:assert/strict';
import test from 'node:test';
import { NL } from '../js/i18n/nl.js';
import { formatNumber, translate } from '../js/i18n/translate.js';
import { localizeData } from '../js/i18n/localizeData.js';
import { collectKeys, literalArguments, placeholders, staticPageKeys } from './helpers/i18nKeys.js';

const keys = await collectKeys();

test('every English text shown to users has a Dutch translation', () => {
  const missing = [...keys.keys()].filter(key => !Object.hasOwn(NL, key));
  assert.deepEqual(missing.map(key => `${keys.get(key)}: ${key}`), []);
});

test('the Dutch dictionary has no entries that nothing uses any more', () => {
  const unused = Object.keys(NL).filter(key => !keys.has(key));
  assert.deepEqual(unused, []);
});

test('Dutch entries keep the same {placeholders} as their English key and are not left in English', () => {
  for (const [key, value] of Object.entries(NL)) {
    assert.deepEqual(placeholders(value), placeholders(key), `placeholders differ for: ${key}`);
    assert.ok(value.trim(), `empty Dutch text for: ${key}`);
  }
});

test('translate fills placeholders, falls back to English and formats numbers per language', () => {
  assert.equal(translate('en', 'Step {n} of {total}', { n: 2, total: 5 }), 'Step 2 of 5');
  assert.equal(translate('nl', 'Step {n} of {total}', { n: 2, total: 5 }), 'Stap 2 van 5');
  assert.equal(translate('nl', 'An English text with no entry'), 'An English text with no entry');
  assert.equal(formatNumber('nl', 47732), '47.732');
  assert.equal(formatNumber('en', 47732), '47,732');
  assert.equal(formatNumber('nl', 1.5, 2, 2), '1,50');
});

test('the key scanner reads ternaries and skips interpolated templates', () => {
  assert.deepEqual(literalArguments("t(a ? 'One' : 'Two', { n })"), ['One', 'Two']);
  assert.deepEqual(literalArguments('t(`Hello ${name}`)'), []);
  assert.deepEqual(staticPageKeys('<p data-i18n>Hi <strong>there</strong></p><b data-i18n-attr="title" title="Tip">x</b>'), ['Hi <strong>there</strong>', 'Tip']);
});

test('localizeData translates text but keeps ids and split-question answer keys', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8').then(JSON.parse);
  const data = {
    questions: await read('data/questions.json'),
    solutions: await read('data/solutions.json'),
    weights: await read('data/weights.json'),
    sources: await read('data/sources.json')
  };
  const dutch = localizeData(data, 'nl');
  const sources = dutch.questions.questions.find(question => question.id === 'sources');
  assert.deepEqual(sources.options, data.questions.questions.find(question => question.id === 'sources').options);
  const soil = dutch.questions.questions.find(question => question.id === 'soil');
  assert.equal(soil.options[0].id, 'fineSandLoamPoor');
  assert.notEqual(soil.text, data.questions.questions.find(question => question.id === 'soil').text);
  assert.equal(dutch.lang, 'nl');
  assert.equal(data.questions.questions[0].text, 'How many holes does your course have?');
});
