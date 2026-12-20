'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./test-helpers.cjs');

const popup = readProjectFile('popup.js');
const spectrogramStart = popup.indexOf('function appendSpectrogramFrame(bands) {');
const spectrogramEnd = popup.indexOf('// EN: Clears the spectrogram history', spectrogramStart);
assert.ok(spectrogramStart >= 0 && spectrogramEnd > spectrogramStart, 'spectrogram append path must exist');
const appendSource = popup.slice(spectrogramStart, spectrogramEnd);
const calls = { renders: 0 };
const sandbox = {
  visualizerBands: 4,
  spectrogramState: { history: [], maxRows: 3, frameRevision: 0, lastFrameAt: 0 },
  performance: { now: () => 1234 },
  renderSpectrogram() { calls.renders += 1; },
  Float32Array,
  Number,
  Math,
  Array
};
vm.createContext(sandbox);
vm.runInContext(appendSource, sandbox, { filename: 'popup.js#appendSpectrogramFrame' });
vm.runInContext('appendSpectrogramFrame([0.1, 0.2, 0.3, 0.4])', sandbox);
vm.runInContext('appendSpectrogramFrame([0.2, 0.3, 0.4, 0.5])', sandbox);
vm.runInContext('appendSpectrogramFrame([2, -1, NaN, 0.7])', sandbox);
vm.runInContext('appendSpectrogramFrame([0.4, 0.3, 0.2, 0.1])', sandbox);
assert.equal(sandbox.spectrogramState.history.length, 3, 'spectrogram history must never exceed its configured row cap');
assert.ok(sandbox.spectrogramState.history.every((row) => row instanceof Float32Array), 'history rows must use compact Float32Array storage');
assert.deepEqual(Array.from(sandbox.spectrogramState.history[0]).map((value) => Number(value.toFixed(5))), [0.4, 0.3, 0.2, 0.1]);
assert.deepEqual(Array.from(sandbox.spectrogramState.history[1]), [1, 0, 0, 0.699999988079071], 'non-finite and out-of-range samples must be clamped');
assert.equal(calls.renders, 4, 'each accepted FFT row must request one coalesced renderer update');

const renderStart = popup.indexOf('function renderSpectrogram({ chunked = false } = {}) {');
const renderEnd = popup.indexOf('// EN: Adds one time slice of frequency data', renderStart);
assert.ok(renderStart >= 0 && renderEnd > renderStart, 'spectrogram render routine must exist');
const renderSource = popup.slice(renderStart, renderEnd);
assert.equal((renderSource.match(/context\.putImageData\(frame, 0, 0\)/g) || []).length, 1,
  'each full render should upload its ImageData only once');

assert.match(popup, /const mediaSeekDisplayTimer[\s\S]*?vcpLowEndDevice \? 650 : 500\);/,
  'the visible media clock should use a lower polling rate to reduce idle popup work');
assert.match(popup, /function shouldPollMediaPlaybackState\(\)\s*\{\s*return !document\.hidden && settingsPanel\?\.hidden !== false && showMediaControls &&\s*mediaControlsExpanded && currentTabHasCapture\(\);/,
  'media polling must remain disabled while the popup is hidden, settings are open, or capture is inactive');
assert.match(popup, /function getEnergySavingProfile\(\)[\s\S]*?sampleIntervalMs: 200, frameIntervalMs: 100, canvasDpr: 1/,
  'the Efficiency mode must cap sampling, rendering and canvas DPR');
console.log('PASS performance-guardrails: bounded typed-array history, single canvas upload, lazy media polling, and efficiency mode verified.');
