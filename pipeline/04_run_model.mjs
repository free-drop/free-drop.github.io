import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCourse, summarise, droughtFrequency } from '../js/model/demand.js';
import { percentile } from '../js/model/units.js';
import { evaluateStationEligibility } from '../js/data/stationEligibility.js';
import { normaliseBenchmark } from './validation_helpers.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
// Source: deboer2020 (table by Lumbricus), read from a scrambled extract.
const LUMBRICUS_NORMAL_M3 = 18000;
const LUMBRICUS_DRY_M3 = 54000;
const LUMBRICUS_AREA_HA = 18;
const LUMBRICUS_NORMAL_DEFICIT_MM = 100;
const LUMBRICUS_DRY_DEFICIT_MM = 300;
const SENSE_FACTOR = 2;
const args = process.argv.slice(2);
const valueAfter = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};
const dryRun = args.includes('--dry-run');
const outputDir = valueAfter('--output-dir') ?? ROOT;
const requested = valueAfter('--stations') ?? '290,260';
const runDate = new Date().toISOString().slice(0, 10);
const inputDir = dryRun ? join(outputDir, 'pipeline/raw/knmi') : join(ROOT, 'pipeline/raw/knmi');

function parseCsvLine(line) {
  const fields = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && quoted && line[index + 1] === '"') {
      field += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === ',' && !quoted) {
      fields.push(field.trim());
      field = '';
    } else {
      field += character;
    }
  }
  fields.push(field.trim());
  return fields;
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const headers = parseCsvLine(lines.shift());
  return lines.map(line => {
    const values = parseCsvLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
  });
}

function seasonDates(year, startDate, endDate) {
  const [startMonth, startDay] = startDate.split('-').map(Number);
  const [endMonth, endDay] = endDate.split('-').map(Number);
  const start = Date.UTC(year, startMonth - 1, startDay);
  const end = Date.UTC(year, endMonth - 1, endDay);
  if (end < start) throw new RangeError('season.endDate must not precede season.startDate within a calendar year.');
  const dates = [];
  for (let timestamp = start; timestamp <= end; timestamp += 86_400_000) {
    dates.push(new Date(timestamp).toISOString().slice(0, 10));
  }
  return dates;
}

function usableClimateRow(row) {
  return Number.isFinite(row.P_mm) && Number.isFinite(row.ETref_mm);
}

function roundClimateMm(value) {
  return value === null || !Number.isFinite(value) ? null : Math.round(value * 10) / 10;
}

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const dryRunParamsPath = join(outputDir, 'parameters.json');
const paramsPath = dryRun && existsSync(dryRunParamsPath)
  ? dryRunParamsPath
  : join(ROOT, 'data/parameters.json');
const params = await readJson(paramsPath);
const soils = await readJson(dryRun ? join(outputDir, 'soils.json') : join(ROOT, 'data/soils.json'));
const stationMetaPath = join(inputDir, 'stations_meta.csv');
let stationMetaRows;
try {
  stationMetaRows = parseCsv(await readFile(stationMetaPath, 'utf8'));
} catch (error) {
  throw new Error(`Could not read station metadata at ${stationMetaPath}: ${error.message}`);
}
const stationMetadata = new Map(stationMetaRows.map(row => [String(row.station), row]));
const stationIds = requested === 'all'
  ? [...stationMetadata.keys()].sort()
  : requested.split(',').map(value => value.trim()).filter(Boolean);
if (stationIds.length === 0) throw new Error('No stations selected; check stations_meta.csv and --stations.');

const seasonStart = params.season.startDate;
const seasonEnd = params.season.endDate;
const stationResults = {};
const stationStatuses = [];
const stationInputs = new Map();
const climateRoot = dryRun ? join(outputDir, 'climate') : join(outputDir, 'data/climate');
await mkdir(climateRoot, { recursive: true });

for (const stationId of stationIds) {
  const stationMeta = stationMetadata.get(stationId);
  if (!stationMeta) {
    throw new Error(`Station ${stationId} is missing from ${stationMetaPath}.`);
  }
  const lat = Number(stationMeta.lat);
  const lon = Number(stationMeta.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error(`Station ${stationId} has invalid latitude/longitude in ${stationMetaPath}.`);
  }

  const climatePath = join(inputDir, `daily_${stationId}.csv`);
  let rows;
  try {
    rows = parseCsv(await readFile(climatePath, 'utf8')).map(row => ({
      date: row.date,
      P_mm: row.P_mm === '' ? null : roundClimateMm(Number(row.P_mm)),
      ETref_mm: row.ETref_mm === '' ? null : roundClimateMm(Number(row.ETref_mm)),
    }));
  } catch (error) {
    throw new Error(`Could not read tidy climate CSV for station ${stationId} at ${climatePath}: ${error.message}`);
  }

  const groupedByYear = new Map();
  for (const row of rows) {
    if (typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
    const year = Number(row.date.slice(0, 4));
    const expected = new Set(seasonDates(year, seasonStart, seasonEnd));
    if (!expected.has(row.date)) continue;
    if (!groupedByYear.has(year)) groupedByYear.set(year, []);
    groupedByYear.get(year).push(row);
  }

  const seasonRecords = new Map();
  for (const [year, yearRows] of [...groupedByYear.entries()].sort(([a], [b]) => a - b)) {
    const expectedDates = seasonDates(year, seasonStart, seasonEnd);
    const completeByDate = new Map(yearRows.filter(usableClimateRow).map(row => [row.date, row]));
    const completeness = completeByDate.size / expectedDates.length;
    seasonRecords.set(year, { expectedDates, completeByDate, completeness });
  }
  stationInputs.set(stationId, { stationMeta, lat, lon, seasonRecords });
}

const latestDataSeason = Math.max(
  ...[...stationInputs.values()].flatMap(({ seasonRecords }) => [...seasonRecords.keys()])
);

for (const stationId of stationIds) {
  const { stationMeta, lat, lon, seasonRecords } = stationInputs.get(stationId);
  const seasonsForEligibility = Object.fromEntries(
    [...seasonRecords].map(([year, record]) => [
      String(year),
      { complete: record.completeness >= 0.95 }
    ])
  );
  const eligibility = evaluateStationEligibility(
    seasonsForEligibility,
    latestDataSeason,
    params.stationMinSeasons.value,
    params.stationMaxGapSeasons.value
  );
  const keptYears = [...seasonRecords]
    .filter(([, record]) => record.completeness >= 0.95)
    .map(([year]) => year);
  const droppedYears = [...seasonRecords]
    .filter(([, record]) => record.completeness < 0.95)
    .map(([year]) => year);
  const climate = keptYears.flatMap(year => {
    const { expectedDates, completeByDate } = seasonRecords.get(year);
    return expectedDates.flatMap(date => completeByDate.has(date) ? [completeByDate.get(date)] : []);
  });
  const meanCompleteness = seasonRecords.size
    ? [...seasonRecords.values()].reduce((total, record) => total + record.completeness, 0) / seasonRecords.size * 100
    : 0;
  const status = eligibility.eligible ? 'kept' : 'dropped';
  console.log(
    `Station ${stationId}: ${status}; ${eligibility.completeSeasons}/${seasonRecords.size} seasons meet 95% `
      + `(mean completeness ${meanCompleteness.toFixed(1)}%; latest complete ${eligibility.latestCompleteSeason}; `
      + `reasons: ${eligibility.reasons.join(', ') || 'none'}; kept years [${keptYears.join(', ')}]; `
      + `incomplete years [${droppedYears.join(', ')}])`
  );
  stationStatuses.push({
    stationId,
    status,
    reasons: eligibility.reasons,
    completeSeasons: eligibility.completeSeasons,
    totalSeasons: seasonRecords.size,
    meanCompleteness
  });
  if (!eligibility.eligible) continue;

  const areasPerHole = params.typicalAreasPerHoleM2;
  const areas = {
    greens: areasPerHole.greens.value * 18,
    tees: areasPerHole.tees.value * 18,
    fairways: areasPerHole.fairways.value * 18,
    other: 0,
  };
  const results = {};
  for (const soilUnit of Object.keys(soils.units)) {
    const annual = runCourse(climate, { areasM2: areas, soilUnit, groundwaterClass: null }, params, soils);
    const summary = summarise(annual);
    results[soilUnit] = Object.fromEntries(['greens', 'tees', 'fairways', 'other'].map(surface => [
      surface,
      {
        P50: summary.surfaces[surface].P50?.grossMm ?? null,
        P90: summary.surfaces[surface].P90?.grossMm ?? null,
        y2018: summary.surfaces[surface].y2018?.grossMm ?? null,
      },
    ]));
  }
  const selectedDroughtYear = keptYears.includes(2018) ? 2018 : keptYears.at(-1);
  const drought = droughtFrequency(climate, params.droughtThresholdMm, selectedDroughtYear, params.season);
  stationResults[stationId] = {
    name: stationMeta.name,
    lat,
    lon,
    years: keptYears,
    deficitMm: Object.fromEntries(drought.years.map(entry => [entry.year, entry.deficitMm])),
    results,
  };
  const compactSeasons = Object.fromEntries(keptYears.map(year => {
    const { expectedDates, completeByDate } = seasonRecords.get(year);
    return [String(year), {
      P_mm: expectedDates.map(day => roundClimateMm(completeByDate.get(day)?.P_mm ?? null)),
      ETref_mm: expectedDates.map(day => roundClimateMm(completeByDate.get(day)?.ETref_mm ?? null))
    }];
  }));
  await writeFile(join(climateRoot, `${stationId}.json`), JSON.stringify({
    _meta: {
      version: '0.1.0',
      built: runDate,
      sources: ['knmi'],
      notes: `Stations require at least ${params.stationMinSeasons.value} seasons with 95% valid RH and EV24 and a latest complete season within ${params.stationMaxGapSeasons.value} seasons of the latest data season; incomplete seasons are excluded.`,
      stationName: stationMeta.name,
      seasonStart,
      seasonEnd
    },
    station: stationId,
    start: seasonDates(keptYears[0], seasonStart, seasonEnd)[0],
    seasons: compactSeasons
  }) + '\n');
}

const keptStations = stationStatuses.filter(item => item.status === 'kept')
  .map(item => `${item.stationId} (${item.completeSeasons}/${item.totalSeasons} seasons; ${item.meanCompleteness.toFixed(1)}% mean)`);
const droppedStations = stationStatuses.filter(item => item.status === 'dropped')
  .map(item => `${item.stationId} (${item.reasons.join(', ')}; ${item.completeSeasons}/${item.totalSeasons} seasons)`);
console.log(`Stations kept: ${keptStations.join(', ') || 'none'}`);
console.log(`Stations dropped: ${droppedStations.join(', ') || 'none'}`);
const eligibleStationIds = new Set(stationStatuses
  .filter(item => item.status === 'kept')
  .map(item => item.stationId));
const climateFiles = await readdir(climateRoot);
for (const filename of climateFiles) {
  const stationId = /^(\d+)\.json$/.exec(filename)?.[1];
  if (!stationId) continue;
  const wasSelected = stationIds.includes(stationId);
  const shouldRemove = requested === 'all'
    ? !eligibleStationIds.has(stationId)
    : wasSelected && !eligibleStationIds.has(stationId);
  if (shouldRemove) await unlink(join(climateRoot, filename));
}
if (keptStations.length === 0) throw new Error('No stations meet the completeness, minimum-record, and recency requirements.');

const stationsOutput = {
  _meta: {
    version: '0.1.0',
    built: runDate,
    sources: ['knmi'],
    latestDataSeason,
    notes: `Eligible stations have at least ${params.stationMinSeasons.value} complete seasons, with the latest complete season no more than ${params.stationMaxGapSeasons.value} seasons behind the latest data season.`
  },
  stations: stationResults,
};
const stationsPath = dryRun ? join(outputDir, 'stations.json') : join(outputDir, 'data/stations.json');
await mkdir(dirname(stationsPath), { recursive: true });
await writeFile(stationsPath, JSON.stringify(stationsOutput, null, 2) + '\n');
console.log(`Wrote station results to ${stationsPath}`);

if (stationIds.includes('290') && soils.units.B01) {
  const normalSummary = stationResults['290']?.results?.B01;
  if (normalSummary) {
    const normalM3 = ['greens', 'tees', 'fairways'].reduce((total, surface) => {
      return total + (normalSummary[surface].P50 ?? 0) * params.typicalAreasPerHoleM2[surface].value * 18 / 1000;
    }, 0);
    const dryM3 = ['greens', 'tees', 'fairways'].reduce((total, surface) => {
      return total + (normalSummary[surface].y2018 ?? 0) * params.typicalAreasPerHoleM2[surface].value * 18 / 1000;
    }, 0);
    const modelAreaHa = ['greens', 'tees', 'fairways'].reduce((total, surface) => {
      return total + params.typicalAreasPerHoleM2[surface].value * 18 / 10000;
    }, 0);
    const medianDeficitMm = percentile(
      Object.values(stationResults['290'].deficitMm),
      0.5
    );
    const dryDeficitMm = stationResults['290'].deficitMm[2018];
    const compare = (label, modelM3, benchmarkM3, deficitMm, benchmarkDeficitMm) => {
      const ratio = modelM3 / benchmarkM3;
      const rawStatus = ratio >= 1 / SENSE_FACTOR && ratio <= SENSE_FACTOR
        ? 'WITHIN FACTOR 2' : 'OUTSIDE FACTOR 2 – INVESTIGATE';
      console.log(`Station 290 / B01 ${label} raw: model ${modelM3.toFixed(0)} m³; benchmark ${benchmarkM3.toFixed(0)} m³; ratio ${ratio.toFixed(2)} (${rawStatus})`);
      const normalisedBenchmark = normaliseBenchmark(
        benchmarkM3,
        modelAreaHa,
        deficitMm,
        benchmarkDeficitMm,
        LUMBRICUS_AREA_HA
      );
      const normalisedRatio = modelM3 / normalisedBenchmark;
      const normalisedStatus = normalisedRatio >= 1 / SENSE_FACTOR && normalisedRatio <= SENSE_FACTOR
        ? 'WITHIN FACTOR 2' : 'OUTSIDE FACTOR 2 – INVESTIGATE';
      console.log(`Station 290 / B01 ${label} normalised (area and deficit): model ${modelM3.toFixed(0)} m³; benchmark ${normalisedBenchmark.toFixed(0)} m³; ratio ${normalisedRatio.toFixed(2)} (${normalisedStatus})`);
    };
    if (Number.isFinite(medianDeficitMm)) {
      compare('P50', normalM3, LUMBRICUS_NORMAL_M3, medianDeficitMm, LUMBRICUS_NORMAL_DEFICIT_MM);
    }
    if (Number.isFinite(dryDeficitMm)) {
      compare('2018', dryM3, LUMBRICUS_DRY_M3, dryDeficitMm, LUMBRICUS_DRY_DEFICIT_MM);
    }
  }
}
