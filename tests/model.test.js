import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { droughtFrequency, runCourse, sensitivity, summarise } from '../js/model/demand.js';
import { m3ToMm, mmToM3, percentile, roundM3, roundMm, roundPercent } from '../js/model/units.js';
import { runStorageYear, seepageFromLevelDrop, storageNeededForSelfSufficiency } from '../js/model/storage.js';
import { runSurfaceYear } from '../js/model/waterBalance.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OPTIONS = {
  seasonStart: '04-01',
  seasonEnd: '10-31',
  initialDepletionMm: 0,
  capillaryRiseMmPerDay: 0,
  irrigationMonths: [4, 5, 6, 7, 8, 9, 10],
  shallowGroundwaterClasses: ['I', 'II', 'III']
};
const SURFACE = { Kc: 1, Zr: 0.3, p: 0.5, MAD: 0.5, refillTarget: 0.5, DU: 0.8 };
const SOIL = { thetaFC: 0.3, thetaWP: 0.1 };

test('ten dry days trigger four known irrigation events', () => {
  const result = runSurfaceYear(makeDays(10, () => ({ P_mm: 0, ETref_mm: 5 })), SURFACE, SOIL, OPTIONS);
  // TAW is 60 mm. Day 6 reaches 30 mm exactly; days 7–10 each trigger 5 mm net (6.25 gross).
  // The totals are 4 events, 20 mm net, 25 mm gross, 50 mm ETc and 30 mm ending depletion.
  assertClose(result.tawMm, 60);
  assert.equal(result.events, 4);
  assertClose(result.inetMm, 20);
  assertClose(result.igrossMm, 25);
  assertClose(result.dpMm, 0);
  assertClose(result.etcMm, 50);
  assertClose(result.endDrMm, 30);
});

test('ten wet days have hand-calculable deep percolation and close the balance', () => {
  const result = runSurfaceYear(makeDays(10, () => ({ P_mm: 10, ETref_mm: 2 })), SURFACE, SOIL, OPTIONS);
  // Daily rain supplies 2 mm ETc; the remaining 8 mm drains, leaving Dr at zero.
  assertClose(result.etcMm, 20);
  assertClose(result.dpMm, 80);
  assertClose(result.inetMm, 0);
  assertClose(result.endDrMm, 0);
  assertMassBalance(result);
});

test('daily mass balance closes and depletion remains within [0, TAW]', () => {
  for (const year of [2018, 2019]) {
    const climate = makeSeasonClimate(year, day => ({
      P_mm: day % 5 === 0 ? 8 : 0,
      ETref_mm: day % 7 === 0 ? 4 : 2
    }));
    const result = runSurfaceYear(climate, SURFACE, SOIL, OPTIONS);
    assertMassBalance(result);
    for (const day of result.daily) {
      assert.ok(day.Dr_mm >= 0 && day.Dr_mm <= result.tawMm);
      assert.ok(day.Inet_mm === 0 || OPTIONS.irrigationMonths.includes(day.month));
    }
  }
});

test('the season excludes winter and irrigation is restricted to configured months', () => {
  const days = [
    { date: '2020-03-31', P_mm: 0, ETref_mm: 100 },
    ...makeSeasonClimate(2020, () => ({ P_mm: 0, ETref_mm: 20 }))
  ];
  const result = runSurfaceYear(days, SURFACE, SOIL, { ...OPTIONS, irrigationMonths: [4] });
  assert.equal(result.daily[0].date, '2020-04-01');
  assert.equal(result.daily.at(-1).date, '2020-10-31');
  assert.ok(result.daily.every(day => day.month >= 4 && day.month <= 10));
  assert.ok(result.daily.filter(day => day.month !== 4).every(day => day.Inet_mm === 0));
});

test('a wetter series does not require more gross irrigation for the same ETref', () => {
  const dry = runSurfaceYear(makeSeasonClimate(2020, () => ({ P_mm: 0, ETref_mm: 3 })), SURFACE, SOIL, OPTIONS);
  const wet = runSurfaceYear(makeSeasonClimate(2020, () => ({ P_mm: 4, ETref_mm: 3 })), SURFACE, SOIL, OPTIONS);
  assert.ok(wet.igrossMm <= dry.igrossMm);
});

test('model output identifies placeholder parameters and ignored shallow groundwater rise', () => {
  const result = runSurfaceYear(makeDays(1, () => ({ P_mm: 0, ETref_mm: 1 })), {
    ...SURFACE,
    Kc: { value: 1, status: 'placeholder' }
  }, {
    thetaFC: { value: 0.3, status: 'placeholder' },
    thetaWP: { value: 0.1, status: 'placeholder' }
  }, {
    ...OPTIONS,
    capillaryRiseMmPerDay: { value: 0, status: 'assumption' },
    groundwaterClass: 'II',
    surfaceName: 'greens',
    soilPath: 'sandRootzone'
  });
  assert.deepEqual(result.placeholdersUsed, ['surfaces.greens.Kc', 'sandRootzone.thetaFC', 'sandRootzone.thetaWP']);
  assert.deepEqual(result.assumptionsUsed, ['capillaryRiseMmPerDay']);
  assert.equal(result.capillaryRiseIgnored, true);
});

test('unit conversion and percentile use the required linear interpolation', () => {
  assert.equal(mmToM3(12, 1000), 12);
  assert.equal(m3ToMm(12, 1000), 12);
  assert.equal(percentile([30, 0, 20, 10], 0.5), 15);
  assert.equal(percentile([30, 0, 20, 10], 0.9), 27);
  assert.equal(roundMm(1.12345678), 1.12346);
  assert.equal(roundM3(1.123456789012), 1.123456789);
  assert.equal(roundPercent(0.876), 88);
});

test('course demand summarizes each surface and an area-weighted total', () => {
  const params = makeParameters();
  const climate = [...makeSeasonClimate(2018, () => ({ P_mm: 0, ETref_mm: 3 }))];
  const course = { areasM2: { greens: 1000, tees: 2000, fairways: 7000, other: 0 }, soilUnit: 'unitA' };
  const results = runCourse(climate, course, params, makeSoils());
  const summary = summarise(results);
  assert.equal(results.years.length, 1);
  assert.equal(results.years[0].year, 2018);
  assert.ok(summary.surfaces.greens.y2018.grossMm > 0);
  assert.ok(summary.surfaces.total.y2018.grossM3 > 0);
  assert.equal(summary.surfaces.total.y2018.grossMm, summary.surfaces.total.y2018.grossM3 * 1000 / 10000);
});

test('sensitivity returns one-at-a-time envelopes and the largest parameter effect', () => {
  const params = makeParameters();
  const climate = makeSeasonClimate(2018, () => ({ P_mm: 0, ETref_mm: 3 }));
  const course = { areasM2: { greens: 1000, tees: 1000, fairways: 1000, other: 0 }, soilUnit: 'unitA' };
  const result = sensitivity(climate, course, params, makeSoils(), 'P90');
  assert.ok(result.surfaces.greens.rangeMm.lowMm <= result.surfaces.greens.baseMm);
  assert.ok(result.surfaces.greens.rangeMm.highMm >= result.surfaces.greens.baseMm);
  assert.ok(['DU', 'Zr', 'p', 'MAD', 'Kc'].includes(result.surfaces.greens.mostInfluentialParameter));
});

test('drought frequency counts exceedances and reports the selected-year percentile', () => {
  const climate = [
    { date: '2018-04-01', P_mm: 0, ETref_mm: 5 },
    { date: '2018-04-02', P_mm: 0, ETref_mm: 5 },
    { date: '2019-04-01', P_mm: 10, ETref_mm: 5 },
    { date: '2019-04-02', P_mm: 10, ETref_mm: 5 }
  ];
  const result = droughtFrequency(climate, 5, 2018, {
    droughtStartDate: '04-01',
    droughtEndDate: '09-30'
  });
  assertClose(result.selectedDeficitMm, 10);
  assertClose(result.selectedPercentile, 75);
  assert.equal(result.yearsAtOrAboveThreshold, 1);
  assert.equal(result.yearsAssessed, 2);
});

test('storage reports supplied demand, shortfall and overflow', () => {
  const climate = [
    { date: '2020-04-01', P_mm: 10, ETref_mm: 0, demandGrossM3: 0.5, drainageM3: 0 },
    { date: '2020-04-02', P_mm: 10, ETref_mm: 0, demandGrossM3: 0.5, drainageM3: 0 }
  ];
  const result = runStorageYear(climate, storageOptions(1));
  assertClose(result.demandM3, 1);
  assertClose(result.suppliedM3, 1);
  assertClose(result.selfSufficiencyFraction, 1);
  assertClose(result.shortfallM3, 0);
  assertClose(result.overflowM3, 0.5);
});

test('storage capacity bisection identifies the minimum volume for full supply', () => {
  const climate = Array.from({ length: 10 }, (_, index) => ({
    date: `2020-04-${String(index + 1).padStart(2, '0')}`,
    P_mm: 10,
    ETref_mm: 0,
    demandGrossM3: 0.5,
    drainageM3: 0
  }));
  const result = storageNeededForSelfSufficiency(climate, storageOptions(0), 1);
  assert.equal(result.achievable, true);
  assert.ok(Math.abs(result.capacityM3 - 0.5) < 1e-10);
  assert.equal(result.selfSufficiencyFraction, 1);
});

const referenceCases = await loadReferenceCases();
test(
  referenceCases.length
    ? 'Excel reference CSVs match daily outputs and annual totals'
    : 'Excel reference CSV comparisons skipped: no CSV cases exist in tests/cases/',
  { skip: referenceCases.length === 0 ? 'Add CSV and matching JSON reference cases to enable these comparisons.' : false },
  async t => {
    for (const referenceCase of referenceCases) {
      await t.test(referenceCase.name, () => compareReferenceCase(referenceCase));
    }
  }
);

function assertMassBalance(result) {
  for (const day of result.daily) {
    const residualMm = day.P_mm + day.Inet_mm - day.ETc_mm - day.DP_mm
      + day.Dr_mm - day.Dr_start_mm;
    assert.ok(Math.abs(residualMm) <= 0.01, `${day.date}: mass-balance residual ${residualMm} mm`);
  }
}

function assertClose(actual, expected, tolerance = 1e-10) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${expected}, got ${actual}`);
}

function makeDays(count, climateForDay) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(2020, 3, index + 1)).toISOString().slice(0, 10);
    return { date, ...climateForDay(index + 1) };
  });
}

function makeSeasonClimate(year, climateForDay) {
  const days = [];
  for (let date = new Date(Date.UTC(year, 3, 1)); date <= new Date(Date.UTC(year, 9, 31)); date.setUTCDate(date.getUTCDate() + 1)) {
    const dateString = date.toISOString().slice(0, 10);
    days.push({ date: dateString, ...climateForDay(date.getUTCDate()) });
  }
  return days;
}

function makeParameters() {
  const parameter = (value, low = value, high = value) => ({ value, low, high });
  const surface = soil => ({
    Kc: parameter(1, 0.9, 1.1),
    Zr: parameter(0.3, 0.25, 0.35),
    p: parameter(0.5, 0.4, 0.6),
    MAD: parameter(0.5, 0.45, 0.7),
    refillTarget: parameter(0.6),
    DU: parameter(0.8, 0.7, 0.9),
    soil
  });
  return {
    surfaces: {
      greens: surface('sandRootzone'),
      tees: surface('site'),
      fairways: surface('site'),
      other: surface('site')
    },
    sandRootzone: { thetaFC: parameter(0.3), thetaWP: parameter(0.1) },
    season: {
      startDate: '04-01',
      endDate: '10-31',
      initialDepletionMm: parameter(0),
      irrigationMonths: OPTIONS.irrigationMonths
    },
    capillaryRiseMmPerDay: parameter(0),
    shallowGroundwaterClasses: OPTIONS.shallowGroundwaterClasses
  };
}

function makeSoils() {
  return { units: { unitA: { thetaFC: 0.3, thetaWP: 0.1 } } };
}

function storageOptions(capacityM3) {
  return {
    pondAreaM2: 100,
    catchmentAreaM2: 0,
    capacityM3,
    initialStorageM3: 0,
    runoffCoefficient: 0,
    openWaterFactor: 0,
    seepageMmPerDay: 0
  };
}

async function loadReferenceCases() {
  const folder = join(ROOT, 'cases');
  const files = await readdir(folder, { withFileTypes: true });
  const csvFiles = files.filter(file => file.isFile() && file.name.toLowerCase().endsWith('.csv'));
  return Promise.all(csvFiles.map(async file => {
    const csvPath = join(folder, file.name);
    const sidecarPath = csvPath.replace(/\.csv$/i, '.json');
    const rows = parseCsv(await readFile(csvPath, 'utf8'));
    const metadata = JSON.parse(await readFile(sidecarPath, 'utf8'));
    const expectedAnnual = metadata.expectedAnnual ?? metadata.annualTotals;
    const annualFields = ['inetMm', 'igrossMm', 'dpMm', 'etcMm'];
    if (
      !expectedAnnual ||
      typeof expectedAnnual !== 'object' ||
      annualFields.some(field => expectedAnnual[field] === undefined)
    ) {
      throw new TypeError(`${sidecarPath} must include expectedAnnual totals: ${annualFields.join(', ')}.`);
    }
    return {
      name: metadata.name ?? file.name.replace(/\.csv$/i, ''),
      rows,
      expectedAnnual
    };
  }));
}

function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' && quoted && text[index + 1] === '"') {
      field += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...records] = rows;
  if (!header) throw new TypeError('Reference CSV must have a header row.');
  const requiredHeaders = [
    'date', 'P_mm', 'ETref_mm', 'surface', 'Kc', 'Zr_m', 'p', 'MAD',
    'refillTarget', 'DU', 'thetaFC', 'thetaWP', 'Dr_mm', 'ETc_mm',
    'DP_mm', 'Inet_mm', 'Igross_mm'
  ];
  const missingHeaders = requiredHeaders.filter(key => !header.includes(key));
  if (missingHeaders.length) throw new TypeError(`Reference CSV is missing columns: ${missingHeaders.join(', ')}.`);
  return records.map(record => Object.fromEntries(header.map((key, index) => [key, record[index]])));
}

function compareReferenceCase(referenceCase) {
  const { rows, name } = referenceCase;
  const first = rows[0];
  if (!first) throw new TypeError(`${name} reference CSV contains no daily rows.`);
  for (const row of rows) {
    for (const key of ['surface', 'Kc', 'Zr_m', 'p', 'MAD', 'refillTarget', 'DU', 'thetaFC', 'thetaWP']) {
      assert.equal(row[key], first[key], `${name}: ${key} must remain constant within a surface-year case.`);
    }
  }
  const parameters = {
    Kc: number(first.Kc),
    Zr: number(first.Zr_m),
    p: number(first.p),
    MAD: number(first.MAD),
    refillTarget: number(first.refillTarget),
    DU: number(first.DU)
  };
  const result = runSurfaceYear(rows.map(row => ({
    date: row.date,
    P_mm: number(row.P_mm),
    ETref_mm: number(row.ETref_mm)
  })), parameters, {
    thetaFC: number(first.thetaFC),
    thetaWP: number(first.thetaWP)
  }, OPTIONS);
  assert.equal(result.daily.length, rows.length, `${name}: reference CSV must cover only the configured April–October season.`);
  const outputFields = {
    Dr_mm: 'Dr_mm',
    ETc_mm: 'ETc_mm',
    DP_mm: 'DP_mm',
    Inet_mm: 'Inet_mm',
    Igross_mm: 'Igross_mm'
  };
  rows.forEach((row, index) => {
    for (const [expectedField, actualField] of Object.entries(outputFields)) {
      const expected = number(row[expectedField]);
      const actual = result.daily[index][actualField];
      assert.ok(
        Math.abs(actual - expected) <= 0.1,
        `${name} ${row.date} ${expectedField}: expected ${expected}, got ${actual}; ${JSON.stringify(result.daily[index])}`
      );
    }
  });
  const annualFields = {
    inetMm: 'inetMm',
    igrossMm: 'igrossMm',
    dpMm: 'dpMm',
    etcMm: 'etcMm'
  };
  for (const [expectedField, actualField] of Object.entries(annualFields)) {
    if (referenceCase.expectedAnnual[expectedField] === undefined) continue;
    const expected = number(referenceCase.expectedAnnual[expectedField]);
    assert.ok(Math.abs(result[actualField] - expected) <= 0.5, `${name} annual ${expectedField}: expected ${expected}, got ${result[actualField]}`);
  }
  if (referenceCase.expectedAnnual.events !== undefined) {
    assert.equal(result.events, number(referenceCase.expectedAnnual.events), `${name} annual event count.`);
  }
}

function number(value) {
  const result = Number(value);
  if (!Number.isFinite(result)) throw new TypeError(`Expected a finite numeric value, received "${value}".`);
  return result;
}

test('seepage from a level-drop reading subtracts season-mean open-water evaporation and never goes negative', () => {
  const days = [{ ETref_mm: 2 }, { ETref_mm: 4 }];
  // Mean ETref 3 mm/day × factor 1.25 = 3.75 mm/day evaporation; 56 mm/week = 8 mm/day; seepage 4.25 mm/day.
  const result = seepageFromLevelDrop(56, days, { value: 1.25 });
  assert.equal(result.levelDropMmPerDay, 8);
  assert.equal(result.evaporationMmPerDay, 3.75);
  assert.equal(result.seepageMmPerDay, 4.25);
  assert.equal(seepageFromLevelDrop(14, days, 1.25).seepageMmPerDay, 0);
  assert.throws(() => seepageFromLevelDrop(-1, days, 1.25), RangeError);
  assert.throws(() => seepageFromLevelDrop(10, [], 1.25), RangeError);
});
