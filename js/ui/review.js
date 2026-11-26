const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

function answerValue(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value.answer ?? null
    : value ?? null;
}

export function formatReviewAnswer(question, value) {
  if (value === null || value === undefined || value === '') return 'Skipped';
  if (question.type === 'areas') {
    if (value.unknown) return 'Areas will be estimated from the number of holes';
    const areas = question.options
      .map(option => {
        const label = typeof option === 'string' ? option : option.label;
        const key = typeof option === 'string' ? option.toLowerCase().replace(/[^a-z]+/g, '') : option.id;
        const amount = value[key] ?? value[label];
        return Number.isFinite(amount) && amount > 0 ? `${label}: ${amount} m²` : null;
      })
      .filter(Boolean);
    return areas.length ? areas.join('; ') : 'Skipped';
  }
  if (question.type === 'split') {
    const entries = Object.entries(value)
      .filter(([, amount]) => Number.isFinite(amount))
      .map(([source, amount]) => `${source}: ${amount}%`);
    return entries.length ? entries.join('; ') : 'Skipped';
  }
  if (question.type === 'choice' || question.type === 'yni') {
    const answer = answerValue(value);
    if (!answer) return 'Skipped';
    const option = question.options.find(item =>
      (typeof item === 'string' ? item.toLowerCase().replace(/[^a-z]+/g, '') : item.id) === answer
    );
    if (option) return typeof option === 'string' ? option : option.label;
    return answer === 'yes' ? 'Yes' : answer === 'no' ? 'No' : answer === 'unknown' ? "Don't know" : 'Skipped';
  }
  if (value === 'unlimited') return 'Unlimited';
  if (typeof value === 'number' && question.unit) return `${value} ${question.unit}`;
  if (typeof value === 'string' && value.trim()) return value.trim();
  return 'Skipped';
}

export function buildReviewGroups(questions, answers = {}) {
  const groups = [];
  for (const question of questions) {
    const chapter = question.chapter || 'Other';
    let group = groups.at(-1);
    if (!group || group.chapter !== chapter) {
      group = { chapter, questions: [] };
      groups.push(group);
    }
    group.questions.push({
      id: question.id,
      text: question.text,
      answer: formatReviewAnswer(question, answers[question.id])
    });
  }
  return groups;
}

export function renderReview(questions, answers = {}) {
  const groups = buildReviewGroups(questions, answers);
  return `<div class="rhead"><h2>Review <em>your answers</em></h2><div class="rmeta">Check what you entered before reading the report.</div></div>
    ${groups.map(group => `<section class="review-chapter"><h3>${escapeHtml(group.chapter)}</h3>
      ${group.questions.map(question => `<article class="review-answer"><div><h4>${escapeHtml(question.text)}</h4><p>${escapeHtml(question.answer)}</p></div><button type="button" class="review-edit" data-review-edit="${escapeHtml(question.id)}">Edit</button></article>`).join('')}
    </section>`).join('')}
    <div class="rfoot"><button type="button" class="btn ghost" id="reviewBack">Edit all answers</button><button type="button" class="btn" id="reviewContinue">Continue to report</button></div>`;
}
