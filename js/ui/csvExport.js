import { formatReviewAnswer } from './review.js';

const quote = value => {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const csv = rows => `\uFEFF${rows.map(row => row.map(quote).join(',')).join('\r\n')}\r\n`;

export function buildInputsCsv(questions, answers = {}) {
  return csv([
    ['question_id', 'question_text', 'answer'],
    ...questions.map(question => [
      question.id,
      question.text,
      formatReviewAnswer(question, answers[question.id])
    ])
  ]);
}

export function buildResultsRows(annualResults = [], deficits = [], fairwayPractice = null) {
  const years = annualResults[0]?.years ?? [];
  const deficitByYear = new Map(deficits.map(entry => [entry.year, entry.deficitMm]));
  const surfaces = ['greens', 'tees', 'fairways', 'other'];
  return years.flatMap(annual => surfaces.map(surface => {
    const values = annualResults.flatMap(result => {
      const year = result.years.find(item => item.year === annual.year);
      const entry = year?.surfaces?.[surface];
      return entry ? [entry] : [];
    });
    const median = key => {
      const ordered = values.map(value => value[key]).filter(Number.isFinite).sort((a, b) => a - b);
      if (!ordered.length) return null;
      const position = (ordered.length - 1) / 2;
      const lower = Math.floor(position);
      return ordered[lower] + (ordered[Math.ceil(position)] - ordered[lower]) * (position - lower);
    };
    const excludedFairways = surface === 'fairways' && fairwayPractice === 'none';
    return {
      year: annual.year,
      surface,
      grossMm: excludedFairways ? 0 : median('igrossMm'),
      grossM3: excludedFairways ? 0 : median('grossVolumeM3'),
      deficitMm: Number.isFinite(deficitByYear.get(annual.year)) ? deficitByYear.get(annual.year) : null
    };
  }));
}

export function buildResultsByYearCsv(rows) {
  return csv([
    ['year', 'surface', 'gross_mm', 'gross_m3', 'deficit_mm'],
    ...rows.map(row => [row.year, row.surface, row.grossMm, row.grossM3, row.deficitMm])
  ]);
}

export function parameterRecords(parameters, sources = {}) {
  const records = [];
  const visit = (value, path) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    if (Object.hasOwn(value, 'value') && Object.hasOwn(value, 'status')) {
      records.push({
        path,
        value: value.value,
        low: value.low,
        high: value.high,
        unit: value.unit,
        status: value.status,
        source: value.source ?? '',
        sourceTitle: value.source ? sources[value.source]?.title ?? '' : '',
        note: value.note
      });
      return;
    }
    for (const [key, nested] of Object.entries(value)) {
      if (key !== '_meta') visit(nested, `${path}.${key}`);
    }
  };
  visit(parameters, 'parameters');
  return records;
}

export function buildParametersCsv(parameters, sources = {}) {
  const records = parameterRecords(parameters, sources);
  return csv([
    ['path', 'value', 'low', 'high', 'unit', 'status', 'source_key', 'source_title', 'note'],
    ...records.map(record => [
      record.path, record.value, record.low, record.high, record.unit,
      record.status, record.source, record.sourceTitle, record.note
    ])
  ]);
}
