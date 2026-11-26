const PLACEHOLDER_MESSAGE = 'Ranking of water sources will appear once the criteria weights and scores are agreed with WaterBank and the NGF';
const SENSITIVITY_FRACTION = 0.25;

function sourceRows(sourceData) {
  return Object.entries(sourceData?.sources ?? {}).map(([id, source]) => ({
    id,
    label: source.label ?? id,
    scores: source.scores ?? {}
  }));
}

function criterionRows(weightData) {
  return Object.entries(weightData?.mcda?.criteria ?? {}).map(([id, criterion]) => ({
    id,
    label: criterion.label ?? id,
    weight: criterion.weight
  }));
}

function unavailable(criteria, sources, reason) {
  return {
    available: false,
    reason: PLACEHOLDER_MESSAGE,
    detail: reason,
    criteria: criteria.map(({ id, label }) => ({ id, label })),
    sources: sources.map(({ id, label }) => ({ id, label })),
    ranking: [],
    sensitivity: null
  };
}

function weightedRanking(sources, criteria, weights) {
  const totalWeight = criteria.reduce((sum, criterion) => sum + weights[criterion.id], 0);
  if (totalWeight <= 0) return [];
  return sources.map(source => ({
    id: source.id,
    label: source.label,
    score: criteria.reduce((sum, criterion) => (
      sum + source.scores[criterion.id].value * weights[criterion.id]
    ), 0) / totalWeight
  })).sort((left, right) => right.score - left.score || left.label.localeCompare(right.label));
}

/**
 * Score sources only when every criterion weight and source score is agreed and numeric.
 * Sensitivity perturbs one criterion weight at a time by ±25%, then renormalizes.
 * @param {object} sourceData data/sources.json
 * @param {object} weightData data/weights.json
 * @returns {object} An unavailable placeholder state or a ranking with sensitivity
 */
export function rankSources(sourceData, weightData) {
  const criteria = criterionRows(weightData);
  const sources = sourceRows(sourceData);
  if (!criteria.length || !sources.length) {
    return unavailable(criteria, sources, 'Source or criterion data is empty.');
  }
  const weights = {};
  for (const criterion of criteria) {
    const entry = criterion.weight;
    const value = typeof entry === 'number' ? entry : entry?.value;
    const status = typeof entry === 'number' ? 'sourced' : entry?.status;
    if (!Number.isFinite(value) || value < 0 || status === 'placeholder') {
      return unavailable(criteria, sources, `Weight for ${criterion.label} is not agreed.`);
    }
    weights[criterion.id] = value;
  }
  for (const source of sources) {
    for (const criterion of criteria) {
      const score = source.scores[criterion.id];
      if (
        !score ||
        !Number.isFinite(score.value) ||
        score.value < 0 ||
        score.value > 1 ||
        score.status === 'placeholder'
      ) {
        return unavailable(criteria, sources, `${source.label} has a missing or placeholder score for ${criterion.label}.`);
      }
    }
  }
  const ranking = weightedRanking(sources, criteria, weights);
  if (!ranking.length) return unavailable(criteria, sources, 'At least one criterion weight must be positive.');
  const possibleTopSources = new Set([ranking[0].id]);
  for (const criterion of criteria) {
    for (const multiplier of [1 - SENSITIVITY_FRACTION, 1 + SENSITIVITY_FRACTION]) {
      const changedWeights = { ...weights, [criterion.id]: weights[criterion.id] * multiplier };
      const changedRanking = weightedRanking(sources, criteria, changedWeights);
      if (changedRanking[0]) possibleTopSources.add(changedRanking[0].id);
    }
  }
  return {
    available: true,
    reason: null,
    criteria: criteria.map(({ id, label }) => ({ id, label })),
    sources: sources.map(({ id, label }) => ({ id, label })),
    ranking,
    sensitivity: {
      fraction: SENSITIVITY_FRACTION,
      topSourceMayChange: possibleTopSources.size > 1,
      possibleTopSources: [...possibleTopSources]
    }
  };
}