#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'loudness-meter-worklet.js'), 'utf8');

function createProcessor(rate) {
  let Processor = null;
  const context = {
    sampleRate: rate,
    AudioWorkletProcessor: class { constructor() { this.port = { onmessage: null, postMessage() {} }; } },
    registerProcessor: (_name, constructor) => { Processor = constructor; },
    Math, Number, Object, Array, Map, Set, Float64Array, Float32Array, JSON, RegExp, Boolean, String
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'loudness-meter-worklet.js' });
  assert.equal(typeof Processor, 'function');
  return new Processor();
}

function legacyTruePeakStep(state, sample, phases, twoPhase) {
  state.values.copyWithin(0, 1);
  state.values[11] = sample;
  let maximum = Math.abs(sample);
  if (state.samples >= 11) {
    const indexes = twoPhase ? [0, 2] : [0, 1, 2, 3];
    for (const phaseIndex of indexes) {
      const coefficients = phases[phaseIndex];
      let value = 0;
      for (let tap = 0; tap < 12; tap += 1) value += coefficients[tap] * state.values[11 - tap];
      if (Number.isFinite(value)) maximum = Math.max(maximum, Math.abs(value));
    }
  }
  state.samples += 1;
  return maximum;
}

for (const rate of [48000, 96000, 192000]) {
  const processor = createProcessor(rate);
  const oldState = { samples: 0, values: new Array(12).fill(0) };
  const newState = { samples: 0, pos: 0, buffer: new Float64Array(24) };
  const phases = processor.constructor.TRUE_PEAK_PHASES;
  let seed = 0x12345678;
  for (let index = 0; index < 12000; index += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const noise = (seed / 0x100000000) * 2 - 1;
    const sample = Math.sin(index * 0.173) * 0.71 + Math.sin(index * 0.031) * 0.18 + noise * 0.11;
    const expected = legacyTruePeakStep(oldState, sample, phases, rate >= 96000);
    const actual = processor.interpolateTruePeak(newState, sample);
    assert.equal(actual, expected, `ring-buffer TP mismatch at ${rate} Hz sample ${index}`);
  }
  process.stdout.write(`✓ True Peak ring buffer matches legacy FIR exactly at ${rate} Hz\n`);
}

const historyProcessor = createProcessor(48000);
for (let index = 1; index <= 6005; index += 1) {
  historyProcessor.recordIntegratedWindow(index);
  historyProcessor.recordShortTermLraSample(-60 + index / 1000);
}
assert.equal(historyProcessor.integratedWindows.length, 6000, 'Integrated LUFS history must retain 10 minutes at 10 Hz');
assert.equal(historyProcessor.shortTermHistory.length, 6000, 'LRA history must retain 10 minutes at 10 Hz');
assert.equal(historyProcessor.integratedWindows[0], 6001, 'integrated ring buffer should overwrite the oldest sample');
assert.equal(historyProcessor.integratedWindows[4], 6005);
assert.equal(historyProcessor.integratedWindows[5], 6);
assert.equal(historyProcessor.integratedWindowWriteIndex, 5);
assert.equal(historyProcessor.shortTermHistory[0], -53.999, 'LRA ring buffer should overwrite the oldest 10 Hz sample');
assert.equal(historyProcessor.shortTermHistoryWriteIndex, 5);
assert.doesNotMatch(source, /integratedWindows\.shift\(\)/, 'Integrated history must not shift the full array');
assert.doesNotMatch(source, /shortTermHistory\.shift\(\)/, 'LRA history must not shift the full array');
process.stdout.write('✓ Integrated LUFS and LRA retain 10 minutes at 10 Hz using circular buffers\n');

for (const rate of [44100, 48000, 96000, 192000]) {
  const blockProcessor = createProcessor(rate);
  assert.equal(blockProcessor.blockSize, Math.round(rate * 0.1), `analysis hop must be exactly 100 ms at ${rate} Hz`);
  assert.equal(blockProcessor.blockSize / rate, 0.1, `analysis hop duration must be exactly 100 ms at ${rate} Hz`);

  blockProcessor.meterFlags = { lufs: true, truePeak: false, lufsM: false, lufsS: false, lufsI: false, lra: true };
  let recorded = 0;
  const originalRecord = blockProcessor.recordShortTermLraSample.bind(blockProcessor);
  blockProcessor.recordShortTermLraSample = (value) => { recorded += 1; originalRecord(value); };
  const renderSamples = (totalFrames) => {
    let offset = 0;
    while (offset < totalFrames) {
      const count = Math.min(128, totalFrames - offset);
      const input = new Float32Array(count);
      for (let index = 0; index < count; index += 1) {
        input[index] = 0.1 * Math.sin(2 * Math.PI * 1000 * (offset + index) / rate);
      }
      blockProcessor.process([[input]], [[new Float32Array(count)]]);
      offset += count;
    }
  };
  renderSamples(rate * 3);
  assert.equal(recorded, 1, `first 3-second short-term sample must be available at exactly 3 s (${rate} Hz)`);
  assert.equal(blockProcessor.blockSamples, 0, 'exact 3-second render should end on a 100 ms analysis boundary');
  renderSamples(blockProcessor.blockSize);
  assert.equal(recorded, 2, `next LRA sample must arrive after exactly one further 100 ms hop (${rate} Hz)`);
}
process.stdout.write('✓ LRA uses exact 3 s short-term windows and exact 100 ms sampling hops at 44.1/48/96/192 kHz\n');

const lraProcessor = createProcessor(48000);
lraProcessor.shortTermHistory = Array.from({ length: 200 }, (_, index) => index < 100 ? -20 : -30);
const lra10 = lraProcessor.calculateLra();
assert.equal(lra10, 10, `EBU Tech 3342 percentile range should be 10 LU, received ${lra10}`);
const absoluteGateProcessor = createProcessor(48000);
absoluteGateProcessor.shortTermHistory = [-70, -70, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30];
assert.ok(Number.isFinite(absoluteGateProcessor.calculateLra()), 'the absolute gate includes values exactly at -70 LUFS');
const percentileProcessor = createProcessor(48000);
assert.equal(percentileProcessor.percentile([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 0.10), 1, 'P10 should use nearest-rank index');
assert.equal(percentileProcessor.percentile([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 0.95), 9, 'P95 should use nearest-rank index');
assert.match(source, /VCP_INTEGRATED_HISTORY_SAMPLES = 10 \* 60 \* 10/);
assert.match(source, /VCP_LRA_HISTORY_SAMPLES = 10 \* 60 \* 10/);
assert.match(source, /recordShortTermLraSample\(shortTermLufs\);[\s\S]{0,140}blocksSinceLraCalculation/);
assert.doesNotMatch(source, /blocksSinceLraSample\s*>=\s*10/, 'LRA samples must not be downsampled to 1 Hz');
assert.doesNotMatch(source, /peakHistory\.values\.copyWithin\(0,\s*1\)/);
process.stdout.write('✓ LRA uses EBU Tech 3342 absolute/relative energy gating, P10/P95 nearest-rank percentiles and 10 Hz samples\n');
process.stdout.write('All loudness meter worklet tests passed.\n');
