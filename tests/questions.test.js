import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = dirname(fileURLToPath(import.meta.url));
const { questions } = JSON.parse(await readFile(join(ROOT, '../data/questions.json'), 'utf8'));

test('questionnaire has the requested order and all questions are optional with a hint', () => {
  assert.deepEqual(questions.map(question => question.id), [
    'holes', 'areas', 'soil', 'greensRootzone',
    'consumption', 'consumptionYear', 'consumptionKnown', 'sources', 'distribution', 'allowed',
    'buffers', 'pondArea', 'pondVolume', 'catchmentArea', 'pondLeakage', 'pondLevelDrop',
    'dayspray', 'fairwayPractice', 'age', 'condition', 'moisture', 'centralControl', 'tracking', 'altReady',
    'notes'
  ]);
  assert.ok(questions.every(question => question.required === false && question.hint.trim()));
});

test("each choice question ends with a Don't know option and user-facing text uses irrigation wording", () => {
  for (const question of questions.filter(item => item.type === 'choice')) {
    assert.deepEqual(question.options.at(-1), { id: 'unknown', label: "Don't know" });
  }
  const userText = questions.flatMap(question => [
    question.chapter,
    question.text,
    question.hint,
    ...question.options.map(option => typeof option === 'string' ? option : option.label)
  ]).join(' ');
  assert.doesNotMatch(userText, /spray/i);
});

test('storage detail questions are gated by a yes answer to buffers', () => {
  for (const id of ['pondArea', 'pondVolume', 'catchmentArea', 'pondLeakage']) {
    const question = questions.find(item => item.id === id);
    assert.deepEqual(question.showWhen, { id: 'buffers', answer: 'yes' });
  }
  const levelDrop = questions.find(item => item.id === 'pondLevelDrop');
  assert.deepEqual(levelDrop.showWhen, { id: 'pondLeakage', answer: 'yes' });
  assert.equal(levelDrop.unit, 'mm per week');
});

test('the soil question links to the BRO soil map over https', () => {
  const soil = questions.find(item => item.id === 'soil');
  assert.match(soil.link.href, /^https:\/\/www\.broloket\.nl\//);
  assert.match(soil.hint, /leemarm/);
});
