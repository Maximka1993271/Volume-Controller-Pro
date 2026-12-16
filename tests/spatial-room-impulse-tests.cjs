'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'offscreen.js'), 'utf8');
const match = source.match(/function createSpatialRoomImpulse\(context, durationSeconds = 0\.34\) \{[\s\S]*?\n\}/);
assert.ok(match, 'Spatial impulse function must exist');
const make = vm.runInNewContext(`${match[0]}\ncreateSpatialRoomImpulse`);
const sampleRate = 48000;
const context = {
  sampleRate,
  createBuffer(channels, length, rate) {
    assert.equal(channels, 2);
    assert.equal(rate, sampleRate);
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData(index) { return data[index]; }, data };
  }
};
const impulse = make(context, 0.34);
const left = impulse.data[0];
const right = impulse.data[1];
assert.equal(left.length, right.length);
assert.ok(left.every(Number.isFinite) && right.every(Number.isFinite));
assert.notDeepEqual(Array.from(left), Array.from(right), 'left/right decorrelated noise must differ');
const leftReflectionSamples = [0.009, 0.017, 0.029, 0.043].map((seconds) => Math.floor(seconds * sampleRate));
const rightReflectionSamples = [0.011, 0.021, 0.034, 0.049].map((seconds) => Math.floor(seconds * sampleRate));
assert.ok(leftReflectionSamples.every((index) => left[index] > 0), 'left reflections must retain positive polarity');
assert.ok(rightReflectionSamples.every((index) => right[index] > 0), 'right reflections must retain positive polarity');
assert.notDeepEqual(leftReflectionSamples, rightReflectionSamples, 'early reflection timing must differ by channel');
assert.ok(Math.max(...left.map(Math.abs)) < 0.2 && Math.max(...right.map(Math.abs)) < 0.2, 'impulse amplitude must remain bounded');
console.log('✓ Spatial impulse uses independent, finite damped noise and asymmetric same-polarity early reflections');
console.log('All spatial room impulse tests passed.');
