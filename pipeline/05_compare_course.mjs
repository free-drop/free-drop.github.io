import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCourse, sensitivity, summarise } from '../js/model/demand.js';
import { expandClimate } from '../js/data/climateFormat.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** Read the value following one CLI option. */
function optionValue(args, name) {
  const index = args.indexOf(name);
  return index < 0 ? null : args[index + 1] ?? null;
}

/**
 * Validate private course inputs before reading or calculating model results.
 * @param {object} data Parsed case JSON with areas in m² and measured volumes in m³
 * @returns {object} Validated case
 */
function validateCase(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new TypeError('Case file must contain a JSON object.');
  }
  for (const key of ['course', 'station', 'soilUnit', 'year', 'period', 'areasM2', 'measuredM3', 'areaSource', 'measuredSource']) {
    if (!(key in data)) throw new TypeError(`Case file is missing required field "${key}".`);
  }
  if (!Number.isInteger(data.year)) throw new TypeError('Case year must be an integer.');
  if (!data.period || typeof data.period.start !== 'string' || typeof data.period.end !== 'string'
      || !/^\d{4}-\d{2}-\d{2}$/.test(data.period.start) || !/^\d{4}-\d{2}-\d{2}$/.test(data.period.end)
      || data.period.start > data.period.end) {
    throw new RangeError('period.start and period.end must be valid ordered YYYY-MM-DD dates.');
  }
  const surfaces = ['greens', 'tees', 'fairways', 'other'];
  for (const surface of surfaces) {
    const area = data.areasM2?.[surface];
    if (!Number.isFinite(area) || area <= 0) {
      throw new RangeError(`areasM2.${surface} must be a positive number; course comparison refused.`);
    }
    if (!Number.isFinite(data.measuredM3?.[surface]) || data.measuredM3[surface] < 0) {
      throw new RangeError(`measuredM3.${surface} must be a non-negative number.`);
    }
  }
  return data;
}

/** Format model and measured values for the Markdown report. */
function formatNumber(value, digits = 1) {
  return Number.isFinite(value) ? value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : 'n/a';
}

/** Convert an area-specific measured volume to an equivalent depth in mm. */
function measuredMm(volumeM3, areaM2) {
  return volumeM3 * 1000 / areaM2;
}

/**
 * Combine measured use, base model gross demand, and the sensitivity envelope.
 * @param {string} surface Surface label
 * @param {number} areaM2 Area in m²
 * @param {number} measuredM3 Measured irrigation volume in m³
 * @param {number} baseMm Base model gross irrigation depth in mm
 * @param {{lowMm: number, highMm: number}} rangeMm Sensitivity bounds in mm
 * @returns {object} Report values for one surface
 * @see parameters.json#surfaces
 */
function summarizeRow(surface, areaM2, measuredM3, baseMm, rangeMm) {
  const modelM3 = baseMm * areaM2 / 1000;
  const lowMm = Math.min(rangeMm.lowMm, rangeMm.highMm);
  const highMm = Math.max(rangeMm.lowMm, rangeMm.highMm);
  const lowM3 = lowMm * areaM2 / 1000;
  const highM3 = highMm * areaM2 / 1000;
  return {
    surface,
    areaM2,
    measuredM3,
    measuredMm: measuredMm(measuredM3, areaM2),
    modelM3,
    modelMm: baseMm,
    lowM3,
    highM3,
    lowMm,
    highMm,
    ratio: modelM3 > 0 ? measuredM3 / modelM3 : null,
    inRange: measuredM3 >= lowM3 && measuredM3 <= highM3,
  };
}

/** Render one comparison result as a Markdown table row. */
function renderRow(row) {
  return `| ${row.surface} | ${formatNumber(row.areaM2, 0)} | ${formatNumber(row.measuredM3, 0)} (${formatNumber(row.measuredMm, 1)} mm) | ${formatNumber(row.modelM3, 0)} (${formatNumber(row.modelMm, 1)} mm); ${formatNumber(row.lowM3, 0)}–${formatNumber(row.highM3, 0)} m³ (${formatNumber(row.lowMm, 1)}–${formatNumber(row.highMm, 1)} mm) | ${row.ratio === null ? 'n/a' : `${formatNumber(row.ratio, 2)}×`} | ${row.inRange ? 'yes' : 'no'} |`;
}

const args = process.argv.slice(2);
const caseArg = optionValue(args, '--case');
if (!caseArg) throw new Error('Usage: node pipeline/05_compare_course.mjs --case tests/cases/private/<name>.json [--output <path>]');
const casePath = resolve(ROOT, caseArg);
const caseData = validateCase(JSON.parse(await readFile(casePath, 'utf8')));
const params = JSON.parse(await readFile(join(ROOT, 'data/parameters.json'), 'utf8'));
const station = String(caseData.station);
const climatePath = join(ROOT, 'data/climate', `${station}.json`);
const climateData = JSON.parse(await readFile(climatePath, 'utf8'));
const expandedClimate = expandClimate(climateData, { station, season: params.season });
const climate = expandedClimate.days.filter(day => day.date >= caseData.period.start
  && day.date <= caseData.period.end && Number(day.date.slice(0, 4)) === caseData.year
  && Number.isFinite(day.P_mm) && Number.isFinite(day.ETref_mm));
if (climate.length === 0) {
  throw new RangeError(`No climate observations for station ${station}, year ${caseData.year}, in ${caseData.period.start} through ${caseData.period.end}.`);
}
const soils = JSON.parse(await readFile(join(ROOT, 'data/soils.json'), 'utf8'));
if (!soils.units?.[caseData.soilUnit]) throw new RangeError(`Soil unit "${caseData.soilUnit}" is not present in data/soils.json.`);
const course = {
  areasM2: caseData.areasM2,
  soilUnit: caseData.soilUnit,
};
const modelRun = runCourse(climate, course, params, soils);
const modelSummary = summarise(modelRun);
const envelope = sensitivity(climate, course, params, soils, 'P50');
const surfaces = ['greens', 'tees', 'fairways', 'other'];
const rows = surfaces.map(surface => summarizeRow(
  surface,
  caseData.areasM2[surface],
  caseData.measuredM3[surface],
  modelSummary.surfaces[surface].P50?.grossMm ?? 0,
  envelope.surfaces[surface].rangeMm,
));
const totalAreaM2 = rows.reduce((sum, row) => sum + row.areaM2, 0);
const totalMeasuredM3 = rows.reduce((sum, row) => sum + row.measuredM3, 0);
const totalModelM3 = rows.reduce((sum, row) => sum + row.modelM3, 0);
const totalLowM3 = rows.reduce((sum, row) => sum + row.lowM3, 0);
const totalHighM3 = rows.reduce((sum, row) => sum + row.highM3, 0);
const totalLowMm = totalLowM3 * 1000 / totalAreaM2;
const totalHighMm = totalHighM3 * 1000 / totalAreaM2;
const totalRow = summarizeRow(
  'Total',
  totalAreaM2,
  totalMeasuredM3,
  totalModelM3 * 1000 / totalAreaM2,
  { lowMm: totalLowMm, highMm: totalHighMm },
);
const tableHeader = '| Surface | Area (m²) | Measured (m³; mm) | Modelled gross (base; low–high) | Measured/modelled | Measured inside range? |\n|---|---:|---:|---:|---:|---|\n';
const markdown = [
  `# Course validation: ${caseData.course}`,
  '',
  `- Station: ${station}; soil unit: ${caseData.soilUnit}; year: ${caseData.year}`,
  `- Period: ${caseData.period.start} to ${caseData.period.end} (${climate.length} climate days used)`,
  `- Parameter version: ${params._meta.version}`,
  `- Case synthetic: ${caseData.synthetic === true ? 'yes' : 'no'}`,
  '',
  tableHeader,
  ...rows.map(renderRow),
  renderRow(totalRow),
  '',
  '## Sources and caveats',
  '',
  `- Areas: ${caseData.areaSource}`,
  `- Measured volumes: ${caseData.measuredSource}`,
  '- Modelled gross range uses the existing one-at-a-time sensitivity calculation (P50 basis); measured/modelled ratio is measured volume divided by the base modelled gross volume.',
  '',
].join('\n');

const outputArg = optionValue(args, '--output');
const defaultOutput = join(ROOT, 'tests/cases/private', `${basename(casePath, '.json')}.result.md`);
const outputPath = outputArg ? resolve(ROOT, outputArg) : defaultOutput;
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, markdown, 'utf8');
console.log(`Wrote course comparison to ${outputPath}`);
