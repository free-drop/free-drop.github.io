import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { buildReviewGroups, formatReviewAnswer, renderReview } from '../js/ui/review.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const questions = JSON.parse(await readFile(join(ROOT, '../data/questions.json'), 'utf8')).questions;

test('review lists all 25 questions with Skipped for blank answers and an Edit action', () => {
  const groups = buildReviewGroups(questions, {});
  const rows = groups.flatMap(group => group.questions);
  const markup = renderReview(questions, {});
  assert.equal(rows.length, 25);
  assert.ok(rows.every(question => question.answer === 'Skipped'));
  assert.equal((markup.match(/class="review-edit"/g) ?? []).length, 25);
  assert.equal((markup.match(/>Skipped</g) ?? []).length, 25);
});

test('review formats saved choice, split, and area answers without losing labels', () => {
  const [areas, sources] = questions.filter(question => ['areas', 'split'].includes(question.type));
  assert.match(formatReviewAnswer(areas, { greens: 125 }), /Greens: 125 m²/);
  assert.equal(formatReviewAnswer(sources, { Groundwater: 60, Rainwater: 40 }), 'Groundwater: 60%; Rainwater: 40%');
  const soil = questions.find(question => question.id === 'soil');
  assert.equal(formatReviewAnswer(soil, { answer: 'fineSandLoamPoor' }), 'Fine sand, little loam (leemarm zand)');
});
