import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { normaliseBenchmark } from '../pipeline/validation_helpers.mjs';
import { expandClimate } from '../js/data/climateFormat.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function runNodeScript(script, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(ROOT, script), ...args], { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(stderr || stdout)));
  });
}

function runPythonScript(script, args) {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [join(ROOT, script), ...args], { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(stderr || stdout)));
  });
}

test('Phase 4 dry-run model outputs have valid station and climate shapes', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'free-drop-pipeline-'));
  try {
    await runPythonScript('pipeline/01_download_knmi.py', ['--dry-run', '--output-dir', temp]);
    await runPythonScript('pipeline/02_build_soils.py', ['--dry-run', '--output-dir', temp]);
    const parameters = JSON.parse(await readFile(join(ROOT, 'data/parameters.json'), 'utf8'));
    parameters.stationMinSeasons.value = 2;
    await writeFile(join(temp, 'parameters.json'), JSON.stringify(parameters));
    await runNodeScript('pipeline/04_run_model.mjs', ['--dry-run', '--output-dir', temp, '--stations', '290']);
    const stations = JSON.parse(await readFile(join(temp, 'stations.json'), 'utf8'));
    const climate = JSON.parse(await readFile(join(temp, 'climate/290.json'), 'utf8'));
    assert.ok(stations._meta && stations.stations['290']);
    assert.equal(climate.station, '290');
    assert.deepEqual(stations.stations['290'].years, [2018, 2019]);
    assert.equal(climate.start, '2018-04-01');
    assert.deepEqual(Object.keys(climate.seasons), ['2018', '2019']);
    for (const season of Object.values(climate.seasons)) {
      assert.ok(Array.isArray(season.P_mm));
      assert.ok(Array.isArray(season.ETref_mm));
      assert.equal(season.P_mm.length, season.ETref_mm.length);
      assert.equal(season.P_mm.length, 214);
    }
    const expanded = expandClimate(climate, {
      station: '290',
      season: { startDate: '04-01', endDate: '10-31' }
    });
    assert.equal(expanded.days.length, 428);
    assert.deepEqual([...new Set(expanded.days.map(day => day.date.slice(0, 4)))], ['2018', '2019']);

    const unrelatedClimate = join(temp, 'climate/260.json');
    const staleClimate = join(temp, 'climate/9999.json');
    await writeFile(unrelatedClimate, '{}');
    await writeFile(staleClimate, '{}');
    await runNodeScript('pipeline/04_run_model.mjs', ['--dry-run', '--output-dir', temp, '--stations', '290']);
    assert.equal(await readFile(unrelatedClimate, 'utf8'), '{}');
    assert.equal(await readFile(staleClimate, 'utf8'), '{}');
    await runNodeScript('pipeline/04_run_model.mjs', ['--dry-run', '--output-dir', temp, '--stations', 'all']);
    await assert.rejects(readFile(staleClimate));

    const dailyPath = join(temp, 'pipeline/raw/knmi/daily_290.csv');
    const dailyRows = (await readFile(dailyPath, 'utf8'))
      .split(/\r?\n/)
      .filter((line, index) => index === 0 || !line.startsWith('290,2018-'));
    await writeFile(dailyPath, `${dailyRows.join('\n')}\n`);
    parameters.stationMinSeasons.value = 1;
    await writeFile(join(temp, 'parameters.json'), JSON.stringify(parameters));
    await runNodeScript('pipeline/04_run_model.mjs', ['--dry-run', '--output-dir', temp, '--stations', '290']);
    const stationWithout2018 = JSON.parse(await readFile(join(temp, 'stations.json'), 'utf8'));
    assert.deepEqual(stationWithout2018.stations['290'].years, [2019]);
    assert.equal(stationWithout2018.stations['290'].results.B01.greens.y2018, null);
    parameters.stationMinSeasons.value = 2;
    await writeFile(join(temp, 'parameters.json'), JSON.stringify(parameters));
    await assert.rejects(
      runNodeScript('pipeline/04_run_model.mjs', ['--dry-run', '--output-dir', temp, '--stations', '290']),
      /No stations meet/
    );
    await assert.rejects(readFile(join(temp, 'climate/290.json')));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('normalised Lumbricus benchmark scales to area and deficit', () => {
  assert.equal(normaliseBenchmark(18000, 13.6, 160, 100, 18), 21760);
});

test('course comparison refuses zero-area example and writes a synthetic happy-path report', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'free-drop-course-compare-'));
  try {
    await assert.rejects(
      runNodeScript('pipeline/05_compare_course.mjs', [
        '--case', 'tests/cases/private/EXAMPLE.json',
        '--output', join(temp, 'example.result.md'),
      ]),
      /areasM2\.greens must be a positive number/
    );

    const resultPath = join(temp, 'synthetic.result.md');
    await runNodeScript('pipeline/05_compare_course.mjs', [
      '--case', 'tests/fixtures/course_case_synthetic.json',
      '--output', resultPath,
    ]);
    const report = await readFile(resultPath, 'utf8');
    assert.match(report, /# Course validation: Synthetic validation course/);
    assert.match(report, /Parameter version: 0\.1\.0/);
    assert.match(report, /\| greens \|/);
    assert.match(report, /\| Total \|/);
    assert.match(report, /Synthetic fixture values; not actual course irrigation data\./);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
