import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { screenSources } from '../js/model/screening.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const sources = JSON.parse(await readFile(join(ROOT, '../data/sources.json'), 'utf8'));
const step = (result, id) => result.rows.find(row => row.id === id).step;

test('every source has the five screening fields', () => {
  for (const [id, source] of Object.entries(sources.sources)) {
    for (const field of ['availability', 'permit', 'quality', 'infrastructure', 'cost']) {
      assert.ok(typeof source.screening?.[field] === 'string' && source.screening[field].length > 10, `${id}.${field}`);
    }
  }
});

test('sources in use come first; drinking water is not advised as an alternative', () => {
  const result = screenSources(sources, { sources: { Groundwater: 100 }, buffers: 'yes', altReady: 'yes' }, []);
  assert.equal(result.rows[0].id, 'groundwater');
  assert.equal(step(result, 'groundwater'), 'inUse');
  assert.equal(step(result, 'drinkingWater'), 'notAdvised');
  assert.equal(step(result, 'treatedEffluent'), 'explore');
});

test('no connection for another source, or no storage, means work is needed first', () => {
  const result = screenSources(sources, { sources: { Groundwater: 100 }, buffers: 'no', altReady: 'no' }, []);
  assert.equal(step(result, 'surfaceWater'), 'needsWork');
  assert.equal(step(result, 'industrialResidualWater'), 'needsWork');
  assert.equal(step(result, 'rainwaterRunoff'), 'needsWork');
  assert.equal(step(result, 'storedWater'), 'needsWork');
});

test('the dry-year volume comes from the total-use and storage checks', () => {
  const checks = [
    { id: 'totalUse', status: 'ok', reference: { P90M3: 54563 }, flags: [] },
    { id: 'storage', status: 'info', value: { P90: { externalShortfallM3: 44740, selfSufficiencyPct: 18 } }, flags: [] },
    { id: 'allowed', status: 'info', flags: ['over'] }
  ];
  const result = screenSources(sources, { buffers: 'yes' }, checks);
  assert.equal(result.volume.needP90M3, 54563);
  assert.equal(result.volume.storageShortfallP90M3, 44740);
  assert.ok(result.rows.find(row => row.id === 'storedWater').notes.some(note => note.includes('18%')));
  assert.ok(result.rows.find(row => row.id === 'groundwater').notes.some(note => note.includes('permitted')));
});
