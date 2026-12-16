'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { projectRoot, readProjectFile, loadScripts } = require('./test-helpers.cjs');

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(absolute) : [absolute];
  });
}

const javascriptFiles = walk(projectRoot).filter((file) => file.endsWith('.js') && !file.includes(`${path.sep}node_modules${path.sep}`));
assert.ok(javascriptFiles.length >= 20, 'the extension should retain its complete JavaScript module set');
for (const file of javascriptFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(result.status, 0, `JavaScript syntax check failed for ${path.relative(projectRoot, file)}:\n${result.stderr}`);
}

const jsonFiles = walk(projectRoot).filter((file) => file.endsWith('.json'));
for (const file of jsonFiles) {
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(file, 'utf8')), `invalid JSON: ${path.relative(projectRoot, file)}`);
}

const manifest = JSON.parse(readProjectFile('manifest.json'));
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.background.service_worker, 'background.js');
assert.ok(manifest.permissions.includes('tabCapture'));
assert.ok(manifest.permissions.includes('offscreen'));
assert.ok(manifest.minimum_chrome_version >= '116');

const offscreenHtml = readProjectFile('offscreen.html');
const scriptPaths = [...offscreenHtml.matchAll(/<script src="([^"]+)"\s*><\/script>/g)].map((match) => match[1]);
assert.ok(scriptPaths.indexOf('shared/parametric-eq.js') < scriptPaths.indexOf('offscreen.js'), 'parametric EQ must load before the audio engine');
assert.ok(scriptPaths.indexOf('shared/validation.js') < scriptPaths.indexOf('offscreen.js'), 'message validation must load before the audio engine');
assert.ok(scriptPaths.includes('shared/ab-waveform.js'), 'offscreen document must include the A/B waveform helper');



const policySandbox = loadScripts(['shared/site-policy.js'], { URL });
const policy = policySandbox.VCPSitePolicy;
assert.ok(policy.isSupportedCaptureUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'));
assert.ok(policy.isSupportedCaptureUrl('https://music.youtube.com/'));
assert.ok(policy.isSupportedCaptureUrl('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'));
assert.ok(policy.isSupportedCaptureUrl('https://www.twitch.tv/channelname'));
assert.ok(!policy.isSupportedCaptureUrl('http://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'capture policy must require HTTPS');
assert.ok(!policy.isSupportedCaptureUrl('https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ'), 'lookalike hosts must be rejected');
assert.ok(!policy.isSupportedCaptureUrl('https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ'), 'credential-bearing URLs must be rejected');
assert.ok(!policy.isSupportedCaptureUrl('https://www.youtube.com:444/watch?v=dQw4w9WgXcQ'), 'non-standard ports must be rejected');

const validationSandbox = loadScripts([
  'shared/parametric-eq.js',
  'shared/device-calibration.js',
  'shared/pro-audio-voicing.js',
  'shared/manual-auto-controls.js',
  'shared/validation.js'
]);
const validator = validationSandbox.VCPValidation;
const validAudioSettings = {
  volume: 1,
  muted: false,
  bassBoostEnabled: true,
  bassBoostDb: 2,
  voiceBoostEnabled: true,
  voiceBoostDb: 1,
  peakLimiterEnabled: true,
  nightModeEnabled: false
};
assert.ok(validator.isValidAudioSettingsMessage(validAudioSettings), 'the minimal valid audio-settings message should pass');
const normalizedOptionalSettings = validator.normalizeAudioSettingsMessage({ ...validAudioSettings, compressorEnabled: null, voiceDynamicsScene: '' });
assert.ok(!Object.hasOwn(normalizedOptionalSettings, 'compressorEnabled'), 'null optional fields should be removed during normalization');
assert.ok(!Object.hasOwn(normalizedOptionalSettings, 'voiceDynamicsScene'), 'empty scene sentinel should be normalized away');
assert.ok(validator.isValidAudioSettingsMessage(normalizedOptionalSettings));
assert.ok(!validator.isValidAudioSettingsMessage({ ...validAudioSettings, volume: 6.1 }), 'master volume above the supported ceiling must be rejected');
assert.ok(!validator.isValidAudioSettingsMessage({ ...validAudioSettings, bassBoostDb: 13 }), 'bass boost above its supported ceiling must be rejected');
assert.ok(!validator.isValidAudioSettingsMessage({ ...validAudioSettings, voiceDynamicsScene: 'unknown-scene' }), 'unknown scene names must be rejected');

console.log(`PASS compatibility: ${javascriptFiles.length} JS files parsed, ${jsonFiles.length} JSON files parsed, Manifest V3, offscreen dependencies, URL policy, and settings validation verified`);
