'use strict';

const assert = require('node:assert/strict');
const { loadScripts } = require('./test-helpers.cjs');

let registeredProcessorName = '';
let RegisteredProcessor = null;
class MockAudioWorkletProcessor {
  constructor() {
    this.port = { onmessage: null };
  }
}

const sandbox = loadScripts(['voice-dynamics-worklet.js'], {
  AudioWorkletProcessor: MockAudioWorkletProcessor,
  sampleRate: 48000,
  registerProcessor(name, processor) {
    registeredProcessorName = name;
    RegisteredProcessor = processor;
  }
});

assert.equal(registeredProcessorName, 'vcp-voice-dynamics');
assert.equal(typeof RegisteredProcessor, 'function');

const processor = new RegisteredProcessor();
const inputLeft = Float32Array.from({ length: 128 }, (_, index) => Math.sin(index / 7) * 0.2);
const inputRight = Float32Array.from({ length: 128 }, (_, index) => Math.cos(index / 9) * 0.15);
const outputLeft = new Float32Array(128);
const outputRight = new Float32Array(128);

processor.enabled = false;
assert.equal(processor.process([[inputLeft, inputRight]], [[outputLeft, outputRight]]), true);
assert.deepEqual(Array.from(outputLeft), Array.from(inputLeft), 'disabled worklet must be a bit-transparent pass-through');
assert.deepEqual(Array.from(outputRight), Array.from(inputRight), 'disabled stereo channel must pass through unchanged');

processor.port.onmessage({ data: {
  type: 'SETTINGS', enabled: true, deEsserEnabled: true, compressionEnabled: true,
  detectorEnabled: true, mode: 'auto', scene: 'music', deEsserAmount: 50,
  compressionAmount: 40, detectorSensitivity: 100
} });
outputLeft.fill(0);
outputRight.fill(0);
assert.equal(processor.process([[inputLeft, inputRight]], [[outputLeft, outputRight]]), true);
assert.deepEqual(Array.from(outputLeft), Array.from(inputLeft), 'music scene must bypass speech dynamics');
assert.deepEqual(Array.from(outputRight), Array.from(inputRight), 'music scene must preserve right channel');

processor.port.onmessage({ data: {
  type: 'SETTINGS', enabled: true, deEsserEnabled: true, compressionEnabled: true,
  detectorEnabled: true, mode: 'auto', scene: 'podcasts', deEsserAmount: 50,
  compressionAmount: 40, detectorSensitivity: 100
} });
outputLeft.fill(0);
outputRight.fill(0);
assert.equal(processor.process([[inputLeft, inputRight]], [[outputLeft, outputRight]]), true);
assert.ok([...outputLeft, ...outputRight].every(Number.isFinite), 'active worklet must never emit non-finite samples');

console.log('PASS voice-dynamics-vad: disabled/music bypass and finite stereo processing');
