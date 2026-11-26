import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  buildInputsCsv,
  buildParametersCsv,
  buildResultsByYearCsv,
  buildResultsRows,
  parameterRecords
} from '../js/ui/csvExport.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const questions = JSON.parse(await readFile(join(ROOT, '../data/questions.json'), 'utf8')).questions;
const parameters = JSON.parse(await readFile(join(ROOT, '../data/parameters.json'), 'utf8'));
const meta = JSON.parse(await readFile(join(ROOT, '../data/meta.json'), 'utf8'));

function countParameterObjects(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;
  if (Object.hasOwn(value, 'value') && Object.hasOwn(value, 'status')) return 1;
  return Object.entries(value).reduce((sum, [key, nested]) => (
    sum + (key === '_meta' ? 0 : countParameterObjects(nested))
  ), 0);
}

test('input CSV contains the three required columns and all 24 questions', () => {
  const output = buildInputsCsv(questions, {});
  const lines = output.slice(1).trim().split(/\r?\n/);
  assert.equal(output.charCodeAt(0), 0xFEFF);
  assert.equal(lines[0], 'question_id,question_text,answer');
  assert.equal(lines.length, 25);
  assert.ok(lines.slice(1).every(line => line.endsWith('Skipped')));
});

test('year results CSV exports one row per year and surface with decimal points', () => {
  const surfaces = ['greens', 'tees', 'fairways', 'other'];
  const annualResults = [
    { years: [2020, 2021].map(year => ({
      year,
      surfaces: Object.fromEntries(surfaces.map(surface => [surface, {
        igrossMm: 12.5,
        grossVolumeM3: 20.25
      }]))
    })) }
  ];
  const rows = buildResultsRows(annualResults, [
    { year: 2020, deficitMm: 12.5 },
    { year: 2021, deficitMm: 20 }
  ], 'none');
  assert.equal(rows.length, 8);
  assert.equal(rows.find(row => row.year === 2020 && row.surface === 'fairways').grossMm, 0);
  const output = buildResultsByYearCsv(rows);
  const lines = output.slice(1).trim().split(/\r?\n/);
  assert.equal(lines[0], 'year,surface,gross_mm,gross_m3,deficit_mm');
  assert.equal(lines.length, 9);
  assert.ok(output.includes('12.5'));
  assert.ok(!output.includes('12,5'));
});

test('parameter CSV includes every parameter object and registry source title', () => {
  const records = parameterRecords(parameters, meta.sources);
  const output = buildParametersCsv(parameters, meta.sources);
  const lines = output.slice(1).trim().split(/\r?\n/);
  assert.equal(lines[0], 'path,value,low,high,unit,status,source_key,source_title,note');
  assert.equal(records.length, countParameterObjects(parameters));
  assert.equal(lines.length, records.length + 1);
  assert.ok(records.some(record => record.source && record.sourceTitle));
});
