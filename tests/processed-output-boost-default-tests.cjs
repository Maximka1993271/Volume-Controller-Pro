'use strict';

const assert = require('node:assert/strict');
const { readProjectFile } = require('./test-helpers.cjs');

const popup = readProjectFile('popup.js');
const background = readProjectFile('background.js');
const offscreen = readProjectFile('offscreen.js');

const popupDefault = popup.match(/const DEFAULT_PROCESSED_OUTPUT_BOOST_DB\s*=\s*(\d+(?:\.\d+)?)\s*;/);
const backgroundFallback = background.match(/const processedBoostDb\s*=\s*typeof rawProcessedBoostDb === 'number' && Number\.isFinite\(rawProcessedBoostDb\)\s*\?[^;]*:\s*(\d+(?:\.\d+)?)\s*;/s);
const offscreenDefault = offscreen.match(/const DEFAULT_PROCESSED_OUTPUT_BOOST_DB\s*=\s*(\d+(?:\.\d+)?)\s*;/);

assert.ok(popupDefault, 'the settings UI must declare the processed output boost default');
assert.ok(backgroundFallback, 'the service worker must declare a fallback for missing or invalid stored boost');
assert.ok(offscreenDefault, 'the audio engine must declare the processed output boost default');
assert.equal(Number(popupDefault[1]), 0, 'the settings UI default must remain neutral');
assert.equal(Number(backgroundFallback[1]), 0, 'the service worker fallback must match the neutral UI default');
assert.equal(Number(offscreenDefault[1]), 0, 'the audio engine default must match the neutral UI default');

console.log('PASS processed-output-boost-defaults: popup, background, and offscreen all use neutral 0 dB fallback');
