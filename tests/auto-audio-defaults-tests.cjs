'use strict';

const assert = require('node:assert/strict');
const { readProjectFile, loadScripts } = require('./test-helpers.cjs');

const popup = readProjectFile('popup.js');
const html = readProjectFile('popup.html');
const packageJson = JSON.parse(readProjectFile('package.json'));
const manifest = JSON.parse(readProjectFile('manifest.json'));
const sandbox = loadScripts([
  'shared/manual-auto-controls.js',
  'shared/parametric-eq.js',
  'shared/track-profiles.js'
]);

// Fresh installs and factory defaults must use AUTO for every general processing mode.
const controls = sandbox.VCPManualAutoControls.DEFAULTS;
for (const key of [
  'compressorMode', 'peakLimiterMode', 'deviceCalibrationMode',
  'spatialEffectsMode', 'loudnessNormalizationMode'
]) {
  assert.equal(controls[key], 'auto', `${key} should default to AUTO`);
}
const trackDefaults = sandbox.VCPTrackProfiles.normalizeAudioSettings({});
assert.ok(trackDefaults, 'track profile defaults should normalize');
assert.equal(trackDefaults.graphicEqAuto, true, 'graphic EQ should default to AUTO in track profiles');
assert.equal(trackDefaults.parametricEqAuto, true, 'parametric EQ should default to AUTO in track profiles');
assert.equal(trackDefaults.voiceDynamicsMode, 'auto', 'voice dynamics should default to AUTO in track profiles');
assert.equal(trackDefaults.processedOutputBoostMode, 'auto', 'processed output boost should default to AUTO in track profiles');
assert.equal(trackDefaults.deviceTuningMode, 'auto', 'device tuning should default to AUTO in track profiles');
assert.equal(trackDefaults.bassBoostMode, 'auto', 'bass genre tuning should default to AUTO in track profiles');
assert.equal(trackDefaults.voiceBoostMode, 'auto', 'voice genre tuning should default to AUTO in track profiles');

// All main UI mode selectors expose AUTO first and keep Manual as an explicit option.
const selectors = [
  'voiceDynamicsModeSelect',
  'deviceCalibrationModeSelect',
  'spatialEffectsModeSelect',
  'processedOutputBoostModeSelect',
  'compressorModeSelect',
  'peakLimiterModeSelect',
  'loudnessNormalizationModeSelect',
  'parametricEqAutoModeSelect'
];
for (const id of selectors) {
  const match = html.match(new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/select>`));
  assert.ok(match, `${id} should exist`);
  const autoIndex = match[1].indexOf('value="auto"');
  const manualIndex = match[1].indexOf('value="manual"');
  assert.ok(autoIndex >= 0, `${id} should offer AUTO`);
  assert.ok(manualIndex > autoIndex, `${id} should place AUTO before the optional Manual mode`);
}

// One-time upgrade moves legacy saved general modes to AUTO without deleting manual controls.
assert.match(popup, /const AUTO_AUDIO_DEFAULTS_VERSION = 1;/, 'the one-time AUTO migration must be versioned');
assert.match(popup, /const needsAutoAudioDefaultsMigration = savedPreferences\.autoAudioDefaultsVersion !== AUTO_AUDIO_DEFAULTS_VERSION;/);
for (const token of [
  "compressorMode: 'auto'",
  "peakLimiterMode: 'auto'",
  "deviceCalibrationMode: 'auto'",
  "spatialEffectsMode: 'auto'",
  "loudnessNormalizationMode: 'auto'",
  "graphicEqAuto = true",
  "parametricEqAuto = true",
  "voiceDynamicsMode = 'auto'",
  "processedOutputBoostMode = 'auto'",
  "autoGenreBassManualOverride = false",
  "autoGenreVoiceManualOverride = false"
]) {
  assert.ok(popup.includes(token), `legacy settings migration should enforce ${token}`);
}
assert.match(popup, /trackProfileStore = VCPTrackProfiles\.normalizeStore\(trackProfileStore\.map\(/, 'saved per-track profiles should be migrated to AUTO');
assert.match(popup, /audioDeviceProfiles = VCPAudioDeviceProfiles\.normalizeProfileStore\(Object\.fromEntries\(/, 'remembered output profiles should be migrated to AUTO');

// User-created feature profiles with no mode field must default to AUTO; explicit Manual remains opt-in.
assert.match(popup, /graphicEqAuto: booleanOr\('graphicEqAuto', true\)/);
assert.match(popup, /parametricEqAuto: booleanOr\('parametricEqAuto', true\)/);
assert.match(popup, /autoGenreBassManualOverride: booleanOr\('autoGenreBassManualOverride', false\)/);
assert.match(popup, /autoGenreVoiceManualOverride: booleanOr\('autoGenreVoiceManualOverride', false\)/);
assert.match(popup, /autoGenreBassManualOverride, autoGenreVoiceManualOverride/, 'saving the current profile should retain real user override state');

// The neon palette gallery and detailed visualizer controls should start collapsed.
assert.match(html, /id="gtaPaletteToggle"[^>]*aria-expanded="false"/);
assert.match(html, /id="gtaPaletteContent"[^>]*hidden/);
assert.match(popup, /let gtaPaletteGalleryExpanded = false;/);
assert.match(popup, /gtaPaletteGalleryExpanded: false/);
assert.match(html, /id="visualizerSettingsDisclosure"[^>]*aria-expanded="false"/);
assert.match(html, /id="visualizerSettingsContent"[^>]*hidden/);
assert.match(popup, /setVisualizerSettingsExpanded\(false\)/, 'opening the settings panel should close detailed visualizer options');

// Keep both product package and extension manifest at the currently released version.
assert.equal(packageJson.version, '5.2.105');
assert.equal(manifest.version, '5.2.105');

console.log('PASS auto-audio-defaults: AUTO modes, one-time migration, profile defaults, collapsed palettes, and unchanged version');
