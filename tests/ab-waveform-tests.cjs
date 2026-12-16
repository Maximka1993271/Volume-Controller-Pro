'use strict';

const assert = require('node:assert/strict');
const { loadScripts } = require('./test-helpers.cjs');

const sandbox = loadScripts(['shared/ab-waveform.js']);
const api = sandbox.VCPAbWaveform;
assert.ok(api, 'A/B waveform API must be exposed');
assert.equal(api.SAMPLE_COUNT, 128);

const source = new Float32Array(256);
for (let index = 0; index < source.length; index += 1) source[index] = Math.sin(index / 8) * 1.2;
const analyser = { getFloatTimeDomainData(target) { target.set(source); } };
const sampled = api.sample(analyser, new Float32Array(source.length));
assert.equal(sampled.length, api.SAMPLE_COUNT);
assert.ok(sampled.every((value) => Number.isFinite(value) && value >= -1 && value <= 1));

assert.equal(api.sample(null, new Float32Array(128)), null, 'missing analyser must be rejected');
assert.equal(api.sample(analyser, new Float32Array(128), 15), null, 'sample counts below the supported range must be rejected');
assert.equal(api.sample(analyser, new Float32Array(128), 257), null, 'sample counts above the supported range must be rejected');
assert.equal(api.normalize([0, 1], 3), null, 'wrong-length packets must be rejected');
assert.equal(api.normalize([0, Number.NaN]), null, 'non-finite packets must be rejected');
assert.deepEqual(Array.from(api.normalize([-2, 0.25, 2], 3)), [-1, 0.25, 1]);

console.log('PASS ab-waveform: sampling, interpolation bounds, and packet validation');
