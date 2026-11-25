import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { spawn } from 'node:child_process';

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
    await runNodeScript('pipeline/04_run_model.mjs', ['--dry-run', '--output-dir', temp, '--stations', '290']);
    const stations = JSON.parse(await readFile(join(temp, 'stations.json'), 'utf8'));
    const climate = JSON.parse(await readFile(join(temp, 'climate/290.json'), 'utf8'));
    assert.ok(stations._meta && stations.stations['290']);
    assert.equal(climate.station, '290');
    assert.deepEqual(stations.stations['290'].years, [2018, 2019]);
    const fixture = await readFile(join(ROOT, 'tests/fixtures/knmi_synthetic.txt'), 'utf8');
    const stationRows = fixture.split(/\r?\n/)
      .filter(line => line.startsWith('290,'))
      .map(line => line.split(',').map(value => value.trim()));
    const expectedDays = stationRows.filter(([, date]) => {
      const monthDay = date.slice(4);
      return monthDay >= '0401' && monthDay <= '1031';
    }).filter(([, , precipitation, etRef]) => precipitation !== '' && etRef !== '').length;
    // Missing precipitation or reference evaporation rows are dropped, so this is lower than the full season day count.
    assert.equal(climate.days.length, expectedDays);
    assert.deepEqual([...new Set(climate.days.map(day => day.date.slice(0, 4)))], ['2018', '2019']);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
