import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { rankSources } from '../js/model/sources.js';
import { buildSuggestionPlan } from '../js/model/suggestions.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const weights = JSON.parse(await readFile(join(ROOT, '../data/weights.json'), 'utf8'));
const sources = JSON.parse(await readFile(join(ROOT, '../data/sources.json'), 'utf8'));

test('suggestion plan returns the top three in each category and ignores null weights', () => {
  const solutions = [
    { id: 'u1', stream: 'use', title: 'Use one' },
    { id: 'u2', stream: 'use', title: 'Use two' },
    { id: 'u3', stream: 'use', title: 'Use three' },
    { id: 'u4', stream: 'use', title: 'Use four' },
    { id: 's1', stream: 'source', title: 'Source one' }
  ];
  const config = {
    u1: { issue: { weight: 2, rationale: 'scored' }, pending: { weight: null, rationale: 'open' } },
    u2: { issue: { weight: 3, rationale: 'scored' } },
    u3: { issue: { weight: 1, rationale: 'scored' } },
    u4: { pending: { weight: null, rationale: 'open' } },
    s1: { issue: { weight: 2, rationale: 'scored' } }
  };
  const plan = buildSuggestionPlan(new Set(['issue', 'pending']), solutions, config, {});
  assert.deepEqual(plan.categories.use.map(item => item.solution.id), ['u2', 'u1', 'u3']);
  assert.equal(plan.categories.use[1].score, 2);
  assert.ok(plan.categories.use[1].addresses.some(item => item.flag === 'pending' && item.weight === null));
  assert.deepEqual(plan.categories.source.map(item => item.solution.id), ['s1']);
  assert.equal(plan.openWeightDecisions[0].flag, 'pending');
});

test('unflagged fallback is explicitly labelled as general practice, not a recommendation', () => {
  const solutions = [
    { id: 'u4', stream: 'use', title: 'Good practice' },
    { id: 's4', stream: 'source', title: 'General source practice' }
  ];
  const plan = buildSuggestionPlan(new Set(), solutions, {}, {});
  assert.equal(plan.fallbackLabel, 'No specific issues were found; these are general good practices');
  assert.deepEqual(plan.generalPractices.map(solution => solution.id), ['u4', 's4']);
});

test('source ranking stays hidden for placeholders but ranks synthetic values with ±25% sensitivity', () => {
  const placeholderResult = rankSources(sources, weights);
  assert.equal(placeholderResult.available, false);
  assert.equal(
    placeholderResult.reason,
    'Ranking of water sources will appear once the criteria weights and scores are agreed with WaterBank and the NGF'
  );
  assert.ok(placeholderResult.criteria.length > 0);
  assert.ok(placeholderResult.sources.length > 0);

  const syntheticWeights = {
    mcda: {
      criteria: {
        availability: { label: 'Peak availability', weight: { value: 0.6, status: 'sourced' } },
        cost: { label: 'Cost', weight: { value: 0.4, status: 'sourced' } }
      }
    }
  };
  const syntheticSources = {
    sources: {
      a: { label: 'Source A', scores: {
        availability: { value: 0.9, status: 'sourced' },
        cost: { value: 0.2, status: 'sourced' }
      } },
      b: { label: 'Source B', scores: {
        availability: { value: 0.4, status: 'sourced' },
        cost: { value: 0.8, status: 'sourced' }
      } }
    }
  };
  const result = rankSources(syntheticSources, syntheticWeights);
  assert.equal(result.available, true);
  assert.equal(result.ranking[0].id, 'a');
  assert.equal(result.sensitivity.fraction, 0.25);
  assert.equal(result.sensitivity.topSourceMayChange, true);
  assert.ok(result.sensitivity.possibleTopSources.includes('b'));
});

test('the three best matches are shown from the lowest to the highest cost class', () => {
  const solutions = [
    { id: 'a', stream: 'use', title: 'Expensive, best match', costClass: 4 },
    { id: 'b', stream: 'use', title: 'Cheap, weaker match', costClass: 1 },
    { id: 'c', stream: 'use', title: 'Medium', costClass: 2 },
    { id: 'd', stream: 'use', title: 'Cheapest but too weak to make the top three', costClass: 1 }
  ];
  const config = {
    a: { issue: { weight: 3, rationale: 'r' } },
    b: { issue: { weight: 2, rationale: 'r' } },
    c: { issue: { weight: 2, rationale: 'r' } },
    d: { issue: { weight: 1, rationale: 'r' } }
  };
  const plan = buildSuggestionPlan(new Set(['issue']), solutions, config, {});
  assert.deepEqual(plan.categories.use.map(item => item.solution.id), ['b', 'c', 'a']);
});

test('every solution in the database has a cost class from 1 to 4', async () => {
  const solutions = JSON.parse(await readFile(join(ROOT, '../data/solutions.json'), 'utf8')).solutions;
  for (const solution of solutions) assert.ok([1, 2, 3, 4].includes(solution.costClass), solution.id);
});
