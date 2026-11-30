import test from 'node:test';
import assert from 'node:assert/strict';
import * as stateModule from '../js/app/state.js';

function memoryStorage(value) {
  return {
    value,
    removed: false,
    getItem() { return this.value; },
    removeItem() { this.value = null; this.removed = true; }
  };
}

test('corrupt saved JSON is cleared and produces a user-facing notice', async () => {
  const storage = memoryStorage('{not json');
  const state = stateModule.load(storage);

  assert.deepEqual(state, { schemaVersion: 1, region: null, answers: {} });
  assert.equal(storage.removed, true);
  assert.match(stateModule.stateNotice, /unreadable and have been cleared/);
});

test('invalid saved shape and unavailable storage recover without throwing', async () => {
  const invalidStorage = memoryStorage(JSON.stringify({ schemaVersion: 1, region: [], answers: {} }));
  assert.deepEqual(stateModule.load(invalidStorage), { schemaVersion: 1, region: null, answers: {} });
  assert.equal(invalidStorage.removed, true);

  assert.deepEqual(stateModule.load(null), { schemaVersion: 1, region: null, answers: {} });
  assert.match(stateModule.stateNotice, /storage is unavailable/);
});

test('global error handler shows a friendly alert and logs the error detail', async () => {
  const { installGlobalErrorHandler } = await import('../js/app/errorHandler.js');
  const listeners = {};
  const alerts = [];
  const host = { prepend(element) { alerts.unshift(element); } };
  const documentTarget = {
    querySelector() { return host; },
    getElementById(id) { return alerts.find(element => element.id === id) || null; },
    createElement() {
      return {
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; }
      };
    }
  };
  const logged = [];
  installGlobalErrorHandler({
    windowTarget: { addEventListener(type, handler) { listeners[type] = handler; } },
    documentTarget,
    consoleTarget: { error(...args) { logged.push(args); } }
  });

  const event = { error: new Error('test failure'), preventDefault() { this.prevented = true; } };
  listeners.error(event);

  assert.equal(event.prevented, true);
  assert.equal(alerts[0].attributes.role, 'alert');
  assert.match(alerts[0].textContent, /your answers are saved/);
  assert.match(logged[0][1].message, /test failure/);

  const rejection = { reason: new Error('rejected operation'), preventDefault() { this.prevented = true; } };
  listeners.unhandledrejection(rejection);
  assert.equal(rejection.prevented, true);
  assert.equal(alerts.length, 1);
  assert.match(logged[1][1].message, /rejected operation/);
});
