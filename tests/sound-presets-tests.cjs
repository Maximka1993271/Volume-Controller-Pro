'use strict';

const assert = require('node:assert/strict');
const { loadScripts } = require('./test-helpers.cjs');

const sandbox = loadScripts(['shared/parametric-eq.js', 'shared/sound-presets.js']);
const api = sandbox.VCPSoundPresets;

assert.ok(api, 'sound preset API must be exposed');
assert.equal(api.BUILT_INS.length, 8, 'the built-in preset catalogue should retain all eight presets');
assert.equal(new Set(api.BUILT_INS.map((item) => item.id)).size, api.BUILT_INS.length, 'built-in preset IDs must be unique');

for (const item of api.BUILT_INS) {
  const normalized = api.normalizeSettings(item.settings);
  assert.ok(normalized, `${item.id} should have valid settings`);
  assert.equal(normalized.parametricEqBands.length, 20, `${item.id} should retain twenty parametric bands`);
  assert.equal(normalized.spatialEffectsMode, 'auto', `${item.id} should not switch spatial effects into Manual mode`);
  assert.equal(normalized.spatialEffectsModeCustomized, false, `${item.id} should preserve the AUTO spatial default`);
  assert.ok(normalized.volume >= 0 && normalized.volume <= 6, `${item.id} volume must be bounded`);
}

const exportPayload = api.createExportPayload([{
  id: 'night',
  name: 'Night test',
  description: 'Round-trip test',
  icon: '🌙',
  settings: api.BUILT_INS[0].settings
}]);
const imported = api.parseImportPayload(exportPayload);
assert.equal(imported.length, 1, 'one valid preset should survive export/import');
assert.equal(imported[0].name, 'Night test');
assert.equal(imported[0].settings.parametricEqBands.length, 20);

assert.throws(() => api.parseImportPayload({ format: 'wrong', schemaVersion: 1, presets: [] }), /invalid-format/);
assert.throws(() => api.parseImportPayload({
  format: api.FORMAT,
  schemaVersion: api.SCHEMA_VERSION,
  presets: [{ name: '', settings: api.BUILT_INS[0].settings }]
}), /invalid-preset/);

const custom = api.normalizeCustomPresets([
  { id: 'user-sound-custom-0001', name: '  <b>My mix</b>  ', description: 'safe\u0000 description', settings: api.BUILT_INS[1].settings },
  { id: 'user-sound-custom-0001', name: 'Duplicate ID', settings: api.BUILT_INS[1].settings },
  { id: 'invalid-id', name: 'Invalid ID', settings: api.BUILT_INS[1].settings }
]);
assert.equal(custom.length, 1, 'invalid and duplicate custom presets must be discarded');
assert.equal(custom[0].name, 'bMy mix/b', 'markup delimiters should be removed from imported text');
assert.equal(custom[0].description, 'safe description');

console.log('PASS sound-presets: built-ins, bounds, import/export, and custom-preset sanitation');
