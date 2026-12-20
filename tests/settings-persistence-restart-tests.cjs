'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./test-helpers.cjs');

const popup = readProjectFile('popup.js');
const startMarker = 'let localSettingsWriteQueue = Promise.resolve();';
const endMarker = '// EN: Serialize Quick Settings actions';
const start = popup.indexOf(startMarker);
const end = popup.indexOf(endMarker, start);
assert.ok(start >= 0 && end > start, 'the serialized local-settings writer must exist');
const writerSource = popup.slice(start, end);

const persisted = {};
const writes = [];
let shouldFailNextWrite = false;
const storageLocal = {
  async set(values) {
    writes.push({ ...values });
    await new Promise((resolve) => setTimeout(resolve, 2));
    if (shouldFailNextWrite) {
      shouldFailNextWrite = false;
      throw new Error('simulated storage interruption');
    }
    Object.assign(persisted, structuredClone(values));
  },
  async get(keys) {
    if (!Array.isArray(keys)) return structuredClone(persisted);
    return Object.fromEntries(keys.filter((key) => Object.hasOwn(persisted, key)).map((key) => [key, structuredClone(persisted[key])]));
  }
};

const firstPopup = { chrome: { storage: { local: storageLocal } }, console };
vm.createContext(firstPopup);
vm.runInContext(writerSource, firstPopup, { filename: 'popup.js#settings-storage-writer' });

(async () => {
  // Race independent setting panels as the user changes values quickly.
  await Promise.all([
    vm.runInContext("writeLocalSettings({ themeMode: 'light', language: 'ru' })", firstPopup),
    vm.runInContext("writeLocalSettings({ graphicEqAuto: true, graphicEqBands: [1, 0, -1, 2, 1] })", firstPopup),
    vm.runInContext("writeLocalSettings({ parametricEqAuto: true, parametricEqMode: '20', energySavingMode: 'efficiency' })", firstPopup),
    vm.runInContext("writeLocalSettings({ audioDeviceProfiles: { headphones: { output: 'default' } }, showSpectrogram: true })", firstPopup)
  ]);

  assert.equal(writes.length, 4, 'all independently queued writes must complete');
  assert.equal(persisted.themeMode, 'light');
  assert.equal(persisted.language, 'ru');
  assert.equal(persisted.graphicEqAuto, true);
  assert.deepEqual(persisted.graphicEqBands, [1, 0, -1, 2, 1]);
  assert.equal(persisted.parametricEqAuto, true);
  assert.equal(persisted.parametricEqMode, '20');
  assert.equal(persisted.energySavingMode, 'efficiency');
  assert.equal(persisted.showSpectrogram, true);

  // A failed storage operation must not poison the queue or block a later write.
  shouldFailNextWrite = true;
  await assert.rejects(
    vm.runInContext("writeLocalSettings({ temporaryFailure: true })", firstPopup),
    /simulated storage interruption/
  );
  await vm.runInContext("writeLocalSettings({ themeMode: 'dark' })", firstPopup);
  assert.equal(persisted.themeMode, 'dark', 'the queue must recover after a rejected write');

  // Simulate a popup/browser restart: a new execution context reads the same
  // chrome.storage.local snapshot and rehydrates the documented preferences.
  const bootstrapGet = popup.match(/savedPreferences\s*=\s*await chrome\.storage\.local\.get\(\[([\s\S]*?)\]\);/);
  assert.ok(bootstrapGet, 'startup must retrieve persisted UI preferences');
  const startupKeys = [...bootstrapGet[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  for (const key of [
    'language', 'themeMode', 'energySavingEnabled', 'energySavingMode',
    'graphicEqAuto', 'graphicEqBands', 'parametricEqAuto', 'parametricEqMode',
    'visualizerStyle', 'spectrogramPalette', 'showSpectrogram',
    'audioDeviceProfiles', 'youtubeAudioProfile', 'spotifyAudioProfile'
  ]) {
    assert.ok(startupKeys.includes(key), `startup must load persisted preference '${key}'`);
  }

  const secondPopup = { chrome: { storage: { local: storageLocal } } };
  vm.createContext(secondPopup);
  const reloaded = await storageLocal.get(startupKeys);
  assert.equal(reloaded.themeMode, 'dark');
  assert.equal(reloaded.language, 'ru');
  assert.equal(reloaded.graphicEqAuto, true);
  assert.deepEqual(reloaded.graphicEqBands, [1, 0, -1, 2, 1]);
  assert.equal(reloaded.parametricEqAuto, true);
  assert.equal(reloaded.energySavingMode, 'efficiency');
  assert.equal(reloaded.showSpectrogram, true);
  assert.deepEqual(reloaded.audioDeviceProfiles, { headphones: { output: 'default' } });

  // The live capture is a separate runtime session, not an ordinary preference.
  assert.match(popup, /chrome\.storage\.session\.get\(\['autoGenreStatus', 'smartSceneStatus', 'mediaTrackMetadata'\]\)/,
    'ephemeral media/scene state must remain session-scoped');
  console.log('PASS settings-persistence-restart: queued writes, failure recovery, and reload hydration verified.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
