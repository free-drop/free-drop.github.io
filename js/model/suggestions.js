/** Cost class 1 (low) to 4 (very high); unknown sorts last. */
const costClass = solution => (Number.isInteger(solution.costClass) ? solution.costClass : 99);

const FALLBACK_LABEL = 'No specific issues were found; these are general good practices';

/**
 * Rank only solutions with agreed numeric weights; null entries remain visible as open decisions.
 * The top three per stream are chosen by score and then shown from the lowest to the highest cost class.
 * @param {Set<string>|string[]} activeFlags Model and questionnaire flags
 * @param {object[]} solutions Solution records grouped by stream
 * @param {object} config data/weights.json#suggestions
 * @param {object} labels data/weights.json#suggestionFlagLabels
 * @returns {object} Ranked suggestions, fallback practices, and unweighted matches
 */
export function buildSuggestionPlan(activeFlags, solutions, config, labels = {}) {
  const active = new Set(activeFlags);
  const categories = Object.fromEntries(['use', 'source'].map(stream => {
    const ranked = solutions
      .filter(solution => solution.stream === stream)
      .map((solution, index) => {
        const entries = config[solution.id] ?? {};
        const addresses = [...active]
          .filter(flag => Object.hasOwn(entries, flag))
          .map(flag => ({
            flag,
            label: labels[flag] ?? flag,
            weight: entries[flag].weight
          }));
        const score = addresses.reduce((sum, item) => (
          sum + (typeof item.weight === 'number' ? item.weight : 0)
        ), 0);
        return { solution, score, addresses, index };
      })
      .filter(item => item.score > 0)
      .sort((left, right) => right.score - left.score || left.index - right.index)
      .slice(0, 3)
      // The three best matches are shown cheapest first, so a course sees what it can do now.
      .sort((left, right) => costClass(left.solution) - costClass(right.solution)
        || right.score - left.score || left.index - right.index)
      .map(({ index, ...item }) => item);
    return [stream, ranked];
  }));
  const openWeightDecisions = [...active].flatMap(flag => {
    const related = solutions
      .filter(solution => config[solution.id]?.[flag]?.weight === null)
      .map(solution => ({ id: solution.id, title: solution.title, stream: solution.stream }));
    return related.length ? [{ flag, label: labels[flag] ?? flag, solutions: related }] : [];
  });
  const fallback = active.size === 0;
  return {
    categories,
    openWeightDecisions,
    fallback,
    fallbackLabel: fallback ? FALLBACK_LABEL : null,
    generalPractices: fallback
      ? solutions.filter(solution => ['u4', 's4'].includes(solution.id))
      : []
  };
}