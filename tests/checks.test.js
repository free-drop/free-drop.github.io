import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { droughtCheck, runChecks } from '../js/model/checks.js';
import { runCourse } from '../js/model/demand.js';
import { storageNeededForSelfSufficiency } from '../js/model/storage.js';
import { loadClimate } from '../js/data/loadData.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const data = {
  parameters: await readJson('data/parameters.json'),
  soils: await readJson('data/soils.json'),
  stations: await readJson('data/stations.json')
};
const climate = makeSyntheticClimate([2018, 2019, 2020]);
const courseCase = JSON.parse(await readFile(join(ROOT, 'fixtures/course_case_synthetic.json'), 'utf8'));
const areaAnswers = { Greens: 2500, Tees: 1800, Fairways: 62000, Other: 15000 };
const baseLocation = { pc4: '7511', station: '290', stationDistanceKm: 3, soilUnit: 'B01', gt: null, waterschap: 1 };

test('use bands treat exactly 1.00 and 1.25 as on-target and above, then flag above 1.25', () => {
  const baseline = checksFor({ areas: areaAnswers, consumption: 0 });
  const reference = getCheck(baseline, 'totalUse').reference.P90M3;
  assert.ok(reference > 0);

  assert.equal(getCheck(checksFor({ areas: areaAnswers, consumption: reference }), 'totalUse').status, 'ok');
  assert.equal(getCheck(checksFor({ areas: areaAnswers, consumption: reference * 1.25 }), 'totalUse').status, 'above');
  assert.equal(getCheck(checksFor({ areas: areaAnswers, consumption: reference * 1.250001 }), 'totalUse').status, 'wellAbove');
});

test('unknown site soil uses the all-soil envelope and is marked estimated', () => {
  const checks = runChecks(
    { areas: areaAnswers, consumption: 30000 },
    { ...baseLocation, soilUnit: null },
    data,
    climate
  );
  const total = getCheck(checks, 'totalUse');
  assert.equal(total.estimated, true);
  assert.ok(total.range.low < total.range.high);
  assert.match(total.explanation, /all sandy soil types/);
});

test('station-distance warning marks model-based checks estimated only above the threshold', () => {
  const answers = {
    areas: areaAnswers,
    consumption: 30000,
    distribution: { Greens: 40, Tees: 20, Fairways: 30, Other: 10 },
    buffers: { answer: 'yes' },
    pondArea: 2500,
    pondVolume: 1000,
    catchmentArea: 10000
  };
  const belowThreshold = runChecks(
    answers,
    { ...baseLocation, stationDistanceKm: data.parameters.stationDistanceWarningKm.value - 0.01 },
    data,
    climate
  );
  const aboveThreshold = runChecks(
    answers,
    { ...baseLocation, stationDistanceKm: data.parameters.stationDistanceWarningKm.value + 0.01 },
    data,
    climate
  );
  for (const id of ['totalUse', 'surfaceUse', 'drought', 'storage']) {
    const below = getCheck(belowThreshold, id);
    const above = getCheck(aboveThreshold, id);
    assert.equal(below.estimated, false);
    assert.equal(above.estimated, true);
    assert.match(above.estimatedReason, /local rainfall may differ/);
    assert.match(above.explanation, /beyond the 25 km warning distance/);
  }
});

test('drought check computes station context from climate when station summaries are absent', () => {
  const result = droughtCheck(
    { ...baseLocation, station: '991' },
    data,
    { station: '991', days: climate.days }
  );
  assert.equal(result.status, 'info');
  assert.equal(result.value.station, '991');
  assert.equal(result.value.yearsAssessed, 3);
  assert.ok(Number.isFinite(result.value.medianDeficitMm));
  const years = Object.keys(result.value.deficitsByYear).map(Number);
  assert.equal(years.length, 3);
  assert.deepEqual(years, [...years].sort((a, b) => a - b));
  assert.equal(result.value.deficitsByYear[result.value.mostRecentYear], result.value.mostRecentDeficitMm);
});

test('model explanations follow data.lang and stay English by default', () => {
  const english = droughtCheck({ ...baseLocation, station: '991' }, data, { station: '991', days: climate.days });
  const dutch = droughtCheck({ ...baseLocation, station: '991' }, { ...data, lang: 'nl' }, { station: '991', days: climate.days });
  assert.match(english.explanation, /Median deficit/);
  assert.match(dutch.explanation, /mediane neerslagtekort/);
  assert.equal(dutch.title, 'Droogte');
  const { stationName: dutchName, ...dutchNumbers } = dutch.value;
  const { stationName: englishName, ...englishNumbers } = english.value;
  assert.deepEqual(dutchNumbers, englishNumbers, 'numbers do not depend on the language');
  assert.equal(englishName, 'KNMI station 991');
  assert.equal(dutchName, 'KNMI-station 991');
});

test('questionnaire soil mapping selects the mapped Staringreeks unit; clay retains a sandy-soil caveat', () => {
  const mapped = runChecks(
    { areas: areaAnswers, consumption: 30000, soil: { answer: 'fineSandWeaklyLoamy' } },
    { ...baseLocation, soilUnit: null },
    data,
    climate
  );
  const mappedTotal = getCheck(mapped, 'totalUse');
  assert.deepEqual(mappedTotal.value.soilUnits, ['B02']);
  assert.equal(mappedTotal.estimated, false);

  const clay = runChecks(
    { areas: areaAnswers, consumption: 30000, soil: { answer: 'clay' } },
    { ...baseLocation, soilUnit: null },
    data,
    climate
  );
  const clayTotal = getCheck(clay, 'totalUse');
  assert.equal(clayTotal.estimated, true);
  assert.match(clayTotal.explanation, /Clay and peat soils are not in the tool yet/);
});

test('greens use site soil only when the root-zone answer is no', () => {
  const answers = {
    areas: areaAnswers,
    consumption: 30000,
    soil: { answer: 'fineSandWeaklyLoamy' }
  };
  const sandRootzone = checksFor({ ...answers, greensRootzone: { answer: 'yes' } });
  const siteSoil = checksFor({ ...answers, greensRootzone: { answer: 'no' } });
  assert.notEqual(
    getCheck(sandRootzone, 'totalUse').reference.P90M3,
    getCheck(siteSoil, 'totalUse').reference.P90M3
  );
  assert.match(getCheck(siteSoil, 'totalUse').explanation, /Greens use the selected site soil/);
});

test('missing surface areas are estimated from hole count', () => {
  const checks = checksFor({ holes: 18, consumption: 30000 });
  const total = getCheck(checks, 'totalUse');
  assert.equal(total.estimated, true);
  assert.ok(total.reference.P90M3 > 0);
  assert.match(total.explanation, /estimated from the number of holes/);
});

test('the unknown-area choice estimates areas from holes', () => {
  const checks = checksFor({ areas: { unknown: true }, holes: 18, consumption: 30000 });
  assert.equal(getCheck(checks, 'totalUse').estimated, true);
  assert.ok(getCheck(checks, 'totalUse').reference.P90M3 > 0);
});

test('missing station, climate, areas, and source data produce explicit not-assessed reasons', () => {
  const noStation = runChecks({ consumption: 20000 }, { ...baseLocation, station: null }, data, climate);
  assert.equal(getCheck(noStation, 'totalUse').status, 'notAssessed');
  assert.match(getCheck(noStation, 'totalUse').reason, /No KNMI station/);

  const noClimate = runChecks({ areas: areaAnswers, consumption: 20000 }, baseLocation, data, null);
  assert.equal(getCheck(noClimate, 'totalUse').status, 'notAssessed');
  assert.match(getCheck(noClimate, 'totalUse').reason, /Climate data/);

  const noAreas = runChecks({ consumption: 20000 }, baseLocation, data, climate);
  assert.equal(getCheck(noAreas, 'totalUse').status, 'notAssessed');
  assert.match(getCheck(noAreas, 'totalUse').reason, /areas are missing/);
  assert.equal(getCheck(noAreas, 'surfaceUse').value.notAssessed.length, 4);
  assert.ok(getCheck(noAreas, 'surfaceUse').value.notAssessed.every(surface => surface.reason));
  assert.equal(getCheck(noAreas, 'sources').status, 'notAssessed');
  assert.ok(getCheck(noAreas, 'sources').reason);
});

test('an empty answer set and older saved answer shapes do not throw', () => {
  const empty = runChecks({}, { ...baseLocation, station: null }, data, null);
  assert.ok(empty.every(item => item.status !== 'notAssessed' || item.reason));

  const oldAnswers = runChecks({
    buffers: { answer: 'yes' },
    dayspray: { answer: 'no' },
    smart: { answer: 'no' },
    sprayers: 90,
    sprayDays: 100,
    tracking: 'I use a spreadsheet',
    alt: 'no'
  }, { ...baseLocation, station: null }, data, null);
  assert.equal(getCheck(oldAnswers, 'system').value.daytimeIrrigation, 'no');
  assert.ok(!getCheck(oldAnswers, 'system').flags.includes('day'));
});

test('consumption year selects a year basis when climate is available and otherwise explains the P90 fallback', () => {
  const matching = checksFor({
    areas: areaAnswers,
    consumption: 30000,
    consumptionYear: 2019
  });
  assert.equal(getCheck(matching, 'totalUse').basis, 'y2019');
  assert.ok(getCheck(matching, 'totalUse').reference.P50M3 > 0);
  assert.ok(getCheck(matching, 'totalUse').reference.P90M3 > 0);

  const outside = checksFor({
    areas: areaAnswers,
    consumption: 30000,
    consumptionYear: 1990
  });
  assert.equal(getCheck(outside, 'totalUse').basis, 'P90');
  assert.match(getCheck(outside, 'totalUse').reason, /outside the available climate years/);
});

test('fairway practice excludes non-irrigated fairways and caps survival status', () => {
  const answers = { areas: areaAnswers, consumption: 30000, distribution: { Fairways: 100 } };
  const full = checksFor({ ...answers, fairwayPractice: { answer: 'full' } });
  const none = checksFor({ ...answers, fairwayPractice: { answer: 'none' } });
  assert.ok(getCheck(none, 'totalUse').reference.P90M3 < getCheck(full, 'totalUse').reference.P90M3);
  assert.match(getCheck(none, 'surfaceUse').value.surfaces.find(item => item.surface === 'fairways').reason, /excluded/);

  const survival = checksFor({ ...answers, fairwayPractice: { answer: 'survival' } });
  const fairways = getCheck(survival, 'surfaceUse').value.surfaces.find(item => item.surface === 'fairways');
  assert.equal(fairways.status, 'info');
  assert.ok(!fairways.flags.includes('distF'));
  assert.ok(fairways.placeholdersUsed.includes('parameters.fairwaySurvival.MAD'));
  assert.ok(fairways.placeholdersUsed.includes('parameters.fairwaySurvival.refillTarget'));
});

test('storage reports self-sufficiency and a larger pond does not reduce it', () => {
  const answers = {
    areas: areaAnswers,
    consumption: 30000,
    buffers: { answer: 'yes' },
    pondArea: 2500,
    catchmentArea: 10000,
    pondLeakage: { answer: 'no' }
  };
  const small = checksFor({ ...answers, pondVolume: 100 });
  const large = checksFor({ ...answers, pondVolume: 50000 });
  const smallStorage = getCheck(small, 'storage');
  const largeStorage = getCheck(large, 'storage');
  assert.ok(smallStorage.value.P50.selfSufficiencyPct >= 0);
  assert.ok(smallStorage.value.P50.selfSufficiencyPct <= 100);
  assert.ok(smallStorage.value.P90.selfSufficiencyPct <= 100);
  assert.ok(largeStorage.value.P90.selfSufficiencyPct >= smallStorage.value.P90.selfSufficiencyPct);
  assert.equal(smallStorage.value.startsFull, true);
  assert.ok(smallStorage.flags.includes('lowSelfSufficiency'));
});

test('pond leakage: reported without a reading is flagged; a level-drop reading adds seepage and lowers self-sufficiency', () => {
  const answers = {
    areas: areaAnswers,
    consumption: 30000,
    buffers: { answer: 'yes' },
    pondArea: 2500,
    pondVolume: 6000,
    catchmentArea: 10000
  };
  const noLeak = getCheck(checksFor({ ...answers, pondLeakage: { answer: 'no' } }), 'storage');
  const reported = getCheck(checksFor({ ...answers, pondLeakage: { answer: 'yes' } }), 'storage');
  const measured = getCheck(checksFor({ ...answers, pondLeakage: { answer: 'yes' }, pondLevelDrop: 140 }), 'storage');
  const small = getCheck(checksFor({ ...answers, pondLeakage: { answer: 'yes' }, pondLevelDrop: 7 }), 'storage');

  assert.equal(noLeak.value.seepage.source, 'placeholder');
  assert.ok(!noLeak.flags.includes('leakageNotMeasured'));
  assert.ok(reported.flags.includes('leakageNotMeasured'));
  assert.ok(reported.placeholdersUsed.includes('parameters.seepageMmPerDay'));
  assert.match(reported.explanation, /level-drop reading/);

  // Synthetic season mean ETref is about 3.3 mm/day; × 1.25 ≈ 4.1 mm/day evaporation. 140 mm/week = 20 mm/day.
  assert.equal(measured.value.seepage.source, 'measured');
  assert.ok(measured.value.seepage.mmPerDay > 15 && measured.value.seepage.mmPerDay < 17);
  assert.ok(!measured.placeholdersUsed.includes('parameters.seepageMmPerDay'));
  assert.ok(!measured.flags.includes('leakageNotMeasured'));
  assert.ok(measured.value.P50.selfSufficiencyPct < noLeak.value.P50.selfSufficiencyPct);

  // 7 mm/week = 1 mm/day is less than evaporation, so seepage is zero and results equal the no-leak case.
  assert.equal(small.value.seepage.mmPerDay, 0);
  assert.equal(small.value.P50.selfSufficiencyPct, noLeak.value.P50.selfSufficiencyPct);
});

test('storage P90 self-sufficiency is the 10th percentile and matches the dry season', () => {
  const years = Array.from({ length: 10 }, (_, index) => 2018 + index);
  const dryYears = new Set([2018, 2019]);
  const syntheticClimate = makeStorageClimate(years, dryYears);
  const answers = {
    areas: areaAnswers,
    consumption: 30000,
    buffers: { answer: 'yes' },
    pondArea: 2500,
    pondVolume: 1000,
    catchmentArea: 100000
  };
  const checks = runChecks(answers, baseLocation, data, syntheticClimate);
  const dryChecks = runChecks(answers, baseLocation, data, makeStorageClimate([2018], new Set([2018])));
  const wetChecks = runChecks(answers, baseLocation, data, makeStorageClimate([2020], new Set()));
  const storage = getCheck(checks, 'storage');
  const drySeason = getCheck(dryChecks, 'storage');
  const wetSeason = getCheck(wetChecks, 'storage');

  assert.equal(storage.value.P90.selfSufficiencyPct, drySeason.value.P50.selfSufficiencyPct);
  assert.ok(storage.value.P90.selfSufficiencyPct <= storage.value.P50.selfSufficiencyPct);
  assert.ok(wetSeason.value.P50.selfSufficiencyPct > drySeason.value.P50.selfSufficiencyPct);
  assert.ok(storage.flags.includes('lowSelfSufficiency'));
  assert.match(storage.explanation, /P90 \(1-in-10 dry year\) self-sufficiency/);
});

test('storage capacity needed starting full is no greater than starting empty', () => {
  const syntheticClimate = makeSyntheticClimate([2020]);
  const areasM2 = {
    greens: areaAnswers.Greens,
    tees: areaAnswers.Tees,
    fairways: areaAnswers.Fairways,
    other: areaAnswers.Other
  };
  const compareSizing = catchmentAreaM2 => {
    const answers = {
      areas: areaAnswers,
      consumption: 30000,
      buffers: { answer: 'yes' },
      pondArea: 2500,
      pondVolume: 1000,
      catchmentArea: catchmentAreaM2
    };
    const fullStartStorage = getCheck(
      runChecks(answers, baseLocation, data, syntheticClimate),
      'storage'
    );
    const courseRun = runCourse(syntheticClimate.days, {
      areasM2,
      soilUnit: baseLocation.soilUnit,
      groundwaterClass: baseLocation.gt
    }, data.parameters, data.soils);
    const year = courseRun.years[0];
    const daily = year.surfaces.greens.daily.map((day, index) => ({
      date: day.date,
      P_mm: day.P_mm,
      ETref_mm: day.ETref_mm,
      demandGrossM3: Object.entries(areasM2).reduce(
        (total, [surface, areaM2]) => total + year.surfaces[surface].daily[index].Igross_mm * areaM2 / 1000,
        0
      ),
      drainageM3: 0
    }));
    const emptyStartCapacity = storageNeededForSelfSufficiency(daily, {
      pondAreaM2: answers.pondArea,
      catchmentAreaM2,
      runoffCoefficientDefault: data.parameters.runoffCoefficientDefault,
      openWaterFactor: data.parameters.openWaterFactor,
      seepageMmPerDay: data.parameters.seepageMmPerDay,
      initialStorageM3: 0
    }, 1);

    assert.equal(fullStartStorage.value.storageNeededAchievable, true);
    assert.ok(fullStartStorage.value.storageNeededForSelfSufficiencyM3 > 0);
    if (emptyStartCapacity.achievable) {
      assert.ok(
        fullStartStorage.value.storageNeededForSelfSufficiencyM3 <= emptyStartCapacity.capacityM3 + 1e-6
      );
    } else {
      assert.ok(fullStartStorage.value.storageNeededForSelfSufficiencyM3 > 0);
    }
    return { fullStartStorage, emptyStartCapacity };
  };

  compareSizing(100000);
  const wetterCase = compareSizing(10000000);
  assert.equal(wetterCase.emptyStartCapacity.achievable, true);
  assert.ok(
    wetterCase.fullStartStorage.value.storageNeededForSelfSufficiencyM3
      <= wetterCase.emptyStartCapacity.capacityM3 + 1e-6
  );
});

test('age of one year remains informational and raises no age flag', () => {
  const checks = runChecks({ age: 1 }, { ...baseLocation, station: null }, data, null);
  const system = getCheck(checks, 'system');
  assert.equal(system.status, 'info');
  assert.equal(system.value.ageYears, 1);
  assert.equal(system.flags.includes('age'), false);
});

test('system placeholders are reported and a non-zero synthetic course runs end to end', () => {
  const measuredTotal = Object.values(courseCase.measuredM3).reduce((sum, value) => sum + value, 0);
  const answers = {
    consumption: measuredTotal,
    areas: Object.fromEntries(Object.entries(courseCase.areasM2).map(([key, value]) => [key, value])),
    distribution: Object.fromEntries(Object.entries(courseCase.measuredM3)
      .map(([key, value]) => [key, value / measuredTotal * 100])),
    sources: { 'Surface water': 100 },
    allowed: 10000,
    moisture: { answer: 'none' },
    centralControl: { answer: 'no' },
    dayspray: { answer: 'yes' },
    tracking: { answer: 'none' },
    altReady: { answer: 'no' },
    buffers: { answer: 'no' },
    age: 18
  };
  const checks = runChecks(answers, baseLocation, data, climate);
  const total = getCheck(checks, 'totalUse');
  assert.ok(total.reference.P50M3 > 0);
  assert.ok(total.reference.P90M3 > 0);
  assert.ok(total.range.low <= total.range.high);
  assert.equal(getCheck(checks, 'drought').status, 'info');
  assert.deepEqual(getCheck(checks, 'sources').flags, ['srcS']);
  assert.deepEqual(getCheck(checks, 'storage').flags, ['noBuf']);
  assert.deepEqual(getCheck(checks, 'system').flags, ['smart', 'day', 'noTrack', 'altNo']);
  assert.deepEqual(getCheck(checks, 'allowed').flags, ['over']);
  assert.ok(getCheck(checks, 'system').placeholdersUsed.every(path => path.includes('DUbyCondition')));
  assert.ok(checks.every(item => item.status !== 'notAssessed' || item.reason));
});

test('climate loader validates station days and caches a successful station request', async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async url => {
    requests += 1;
    assert.equal(url, 'data/climate/991.json');
    return {
      ok: true,
      json: async () => ({
        station: '991',
        days: [{ date: '2020-04-01', P_mm: 0, ETref_mm: 1 }]
      })
    };
  };
  try {
    const [first, second] = await Promise.all([loadClimate('991'), loadClimate('991')]);
    assert.equal(first, second);
    assert.equal(requests, 1);
    assert.equal(first.days[0].ETref_mm, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('compact and legacy climate files expand to identical runCourse results', async () => {
  const originalFetch = globalThis.fetch;
  const oldDays = Array.from({ length: 214 }, (_, index) => {
    const date = new Date(Date.UTC(2020, 3, 1 + index));
    return {
      date: date.toISOString().slice(0, 10),
      P_mm: index === 8 ? null : Math.round((index % 7) * 0.1 * 10) / 10,
      ETref_mm: index === 12 ? null : 2 + (index % 4) * 0.1
    };
  });
  const files = {
    'data/climate/992.json': {
      station: '992',
      start: '2020-04-01',
      seasons: {
        2020: {
          P_mm: oldDays.map(day => day.P_mm),
          ETref_mm: oldDays.map(day => day.ETref_mm)
        }
      }
    },
    'data/climate/993.json': { station: '993', days: oldDays }
  };
  globalThis.fetch = async url => ({
    ok: true,
    json: async () => files[url]
  });
  try {
    const compact = await loadClimate('992', data.parameters.season);
    const legacy = await loadClimate('993', data.parameters.season);
    const usable = climate => climate.days.filter(day => Number.isFinite(day.P_mm) && Number.isFinite(day.ETref_mm));
    const course = {
      areasM2: { greens: 2500, tees: 1800, fairways: 62000, other: 15000 },
      soilUnit: 'B01',
      groundwaterClass: null
    };
    assert.equal(compact.days.length, oldDays.length);
    assert.equal(compact.days[8].P_mm, null);
    assert.deepEqual(
      runCourse(usable(compact), course, data.parameters, data.soils),
      runCourse(usable(legacy), course, data.parameters, data.soils)
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('an irrigation system at its typical 20-year life, or in poor condition, raises the age flag', () => {
  const flags = answers => getCheck(checksFor({ areas: areaAnswers, ...answers }), 'system').flags;
  assert.ok(!flags({ age: 19, condition: 'good' }).includes('age'));
  assert.ok(flags({ age: 20, condition: 'good' }).includes('age'));
  assert.ok(flags({ age: 5, condition: 'poor' }).includes('age'));
  assert.ok(!flags({}).includes('age'));
});

function checksFor(answers) {
  return runChecks(answers, baseLocation, data, climate);
}

function getCheck(checks, id) {
  const found = checks.find(item => item.id === id);
  assert.ok(found, `missing ${id} check`);
  return found;
}

function makeSyntheticClimate(years) {
  const days = [];
  for (const year of years) {
    for (let date = new Date(Date.UTC(year, 3, 1)); date <= new Date(Date.UTC(year, 9, 31)); date.setUTCDate(date.getUTCDate() + 1)) {
      const day = date.getUTCDate();
      const month = date.getUTCMonth() + 1;
      const rainy = (day + month) % 8 === 0;
      days.push({
        date: date.toISOString().slice(0, 10),
        P_mm: rainy ? 12 : 0.4,
        ETref_mm: 2.8 + ((day + month) % 5) * 0.25
      });
    }
  }
  return { station: '290', synthetic: true, days };
}

function makeStorageClimate(years, dryYears) {
  const days = [];
  for (const year of years) {
    for (let date = new Date(Date.UTC(year, 3, 1)); date <= new Date(Date.UTC(year, 9, 31)); date.setUTCDate(date.getUTCDate() + 1)) {
      days.push({
        date: date.toISOString().slice(0, 10),
        P_mm: dryYears.has(year) ? 0 : 2,
        ETref_mm: 4
      });
    }
  }
  return { station: '290', synthetic: true, days };
}

async function readJson(path) {
  return JSON.parse(await readFile(join(ROOT, '..', path), 'utf8'));
}
