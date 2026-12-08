import { translate } from './translate.js';

/**
 * Return a copy of the loaded datasets with user-facing text in the given language.
 * Pure: inputs are not changed. Keys, ids and numbers stay as they are; split-question options
 * (water sources, distribution) stay English because they are the keys of saved answers, and the
 * questionnaire translates them only for display. data.lang tells the model which language to explain in.
 * @param {object} data Validated datasets from loadData()
 * @param {string} lang 'nl' or 'en'
 * @returns {object} Datasets with translated text and lang set
 */
export function localizeData(data, lang) {
  const tr = text => (typeof text === 'string' && text ? translate(lang, text) : text);
  const questions = data.questions.questions.map(question => ({
    ...question,
    chapter: tr(question.chapter),
    text: tr(question.text),
    hint: tr(question.hint),
    unit: tr(question.unit),
    options: question.type === 'split'
      ? question.options
      : question.options.map(option => (typeof option === 'string' ? tr(option) : { ...option, label: tr(option.label) })),
    ...(question.link ? { link: { ...question.link, label: tr(question.link.label) } } : {})
  }));
  const solutions = data.solutions.solutions.map(solution => ({
    ...solution,
    title: tr(solution.title),
    benefit: tr(solution.benefit),
    challenge: tr(solution.challenge),
    cost: tr(solution.cost),
    ex: (solution.ex ?? []).map(([text, links]) => [tr(text), links])
  }));
  const criteria = Object.fromEntries(Object.entries(data.weights.mcda?.criteria ?? {})
    .map(([id, criterion]) => [id, { ...criterion, label: tr(criterion.label) }]));
  const flagLabels = Object.fromEntries(Object.entries(data.weights.suggestionFlagLabels ?? {})
    .map(([flag, label]) => [flag, tr(label)]));
  const sources = Object.fromEntries(Object.entries(data.sources.sources ?? {})
    .map(([id, source]) => [id, {
      ...source,
      label: tr(source.label),
      ...(source.screening ? {
        screening: Object.fromEntries(Object.entries(source.screening)
          .map(([field, text]) => [field, typeof text === 'string' ? tr(text) : text]))
      } : {})
    }]));
  return {
    ...data,
    lang,
    questions: { ...data.questions, questions },
    solutions: { ...data.solutions, solutions },
    weights: { ...data.weights, mcda: { ...data.weights.mcda, criteria }, suggestionFlagLabels: flagLabels },
    sources: { ...data.sources, sources }
  };
}
