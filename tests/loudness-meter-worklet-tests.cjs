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
  const messages = [];
  const context = {
    sampleRate: rate,
    AudioWorkletProcessor: class { constructor() { this.port = { onmessage: null, postMessage: (message) => messages.push(message) }; } },
    registerProcessor: (_name, constructor) => { Processor = constructor; },
    Math, Number, Object, Array, Map, Set, Float64Array, Float32Array, JSON, RegExp, Boolean, String
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'loudness-meter-worklet.js' });
  assert.equal(typeof Processor, 'function');
  return { processor: new Processor(), messages };
}

function renderTone(processor, rate, durationSeconds, dbfs, frequency = 1000, startFrame = 0, blockSize = 4096) {
  const totalFrames = Math.round(rate * durationSeconds);
  const amplitude = Math.pow(10, dbfs / 20);
  for (let offset = 0; offset < totalFrames; offset += blockSize) {
    const count = Math.min(blockSize, totalFrames - offset);
    const left = new Float32Array(count);
    const right = new Float32Array(count);
    for (let index = 0; index < count; index += 1) {
      const sample = amplitude * Math.sin(2 * Math.PI * frequency * (startFrame + offset + index) / rate);
      left[index] = sample;
      right[index] = sample;
    }
    processor.process([[left, right]], [[new Float32Array(count), new Float32Array(count)]]);
  }
}

for (const rate of [44100, 48000, 96000, 192000]) {
  const { processor, messages } = createProcessor(rate);
  assert.equal(processor.blockSize, Math.round(rate * 0.1), `analysis hop must be 100 ms at ${rate} Hz`);
  renderTone(processor, rate, 5, -18, 1000, 0, 128);
  assert.ok(Math.abs(processor.integratedLufs - (-18)) <= 0.05,
    `EBU 1 kHz / -18 dBFS stereo calibration at ${rate} Hz: ${processor.integratedLufs}`);
  const lastMeterMessage = messages.filter((message) => message.type === 'VCP_LOUDNESS').at(-1);
  assert.ok(lastMeterMessage, `meter must emit a final measurement at ${rate} Hz`);
  assert.ok(Math.abs(lastMeterMessage.momentaryLufs - (-18)) <= 0.05,
    `Momentary LUFS calibration at ${rate} Hz: ${lastMeterMessage.momentaryLufs}`);
  assert.ok(Math.abs(lastMeterMessage.shortTermLufs - (-18)) <= 0.05,
    `Short-term LUFS calibration at ${rate} Hz: ${lastMeterMessage.shortTermLufs}`);
  assert.ok(Math.abs(lastMeterMessage.truePeakDbtp - (-18)) <= 0.08,
    `True Peak sine calibration at ${rate} Hz: ${lastMeterMessage.truePeakDbtp}`);
  process.stdout.write(`✓ EBU -18 LUFS M/S/I + -18 dBTP calibration at ${rate} Hz: ${processor.integratedLufs.toFixed(3)} LUFS-I\n`);
}

const historyProcessor = createProcessor(48000).processor;
const initialIntegratedCapacity = historyProcessor.integratedBinCounts.length;
const initialLraCapacity = historyProcessor.shortTermBinCounts.length;
for (let index = 0; index < 12050; index += 1) {
  historyProcessor.recordIntegratedWindow(Math.pow(10, (-20 + (index > 6050 ? -10 : 0) + 0.691) / 10));
  historyProcessor.recordShortTermLraSample(index < 6050 ? -20 : -30);
}
assert.equal(historyProcessor.integratedAbsoluteCount, 12050, 'Integrated history must retain the full measurement, beyond 10 minutes');
assert.equal(historyProcessor.shortTermAbsoluteCount, 12050, 'LRA history must retain the full measurement interval');
assert.equal(historyProcessor.integratedBinCounts.length, initialIntegratedCapacity, 'integrated histogram memory remains fixed');
assert.equal(historyProcessor.shortTermBinCounts.length, initialLraCapacity, 'LRA histogram memory remains fixed');
assert.ok(Number.isFinite(historyProcessor.calculateIntegratedLufs()));
assert.equal(historyProcessor.calculateLra(), 10, 'full-duration LRA histogram should report a 10 LU span');
process.stdout.write('✓ Integrated LUFS and LRA keep full-programme statistics in fixed-size histograms (no 10-minute rollover)\n');

const gatedProcessor = createProcessor(48000).processor;
for (let index = 0; index < 100; index += 1) {
  gatedProcessor.recordIntegratedWindow(Math.pow(10, (-20 + 0.691) / 10));
  gatedProcessor.recordIntegratedWindow(Math.pow(10, (-50 + 0.691) / 10));
}
assert.ok(Math.abs(gatedProcessor.calculateIntegratedLufs() - (-20)) <= 0.02,
  `Integrated relative gate should reject the -50 LUFS segment: ${gatedProcessor.calculateIntegratedLufs()}`);
const absoluteGateProcessor = createProcessor(48000).processor;
absoluteGateProcessor.recordIntegratedWindow(Math.pow(10, (-75 + 0.691) / 10));
assert.equal(absoluteGateProcessor.integratedAbsoluteCount, 0, 'Integrated absolute gate must discard windows below -70 LUFS');
process.stdout.write('✓ Integrated loudness absolute (-70 LUFS) and relative (-10 LU) gating vectors\n');

for (const rate of [44100, 48000, 96000, 192000]) {
  const { processor } = createProcessor(rate);
  processor.meterFlags = { lufs: true, truePeak: false, lufsM: false, lufsS: false, lufsI: false, lra: true };
  let recorded = 0;
  const originalRecord = processor.recordShortTermLraSample.bind(processor);
  processor.recordShortTermLraSample = (value) => { recorded += 1; originalRecord(value); };
  const renderSamples = (totalFrames) => {
    let offset = 0;
    while (offset < totalFrames) {
      const count = Math.min(128, totalFrames - offset);
      const input = new Float32Array(count);
      for (let index = 0; index < count; index += 1) input[index] = 0.1 * Math.sin(2 * Math.PI * 1000 * (offset + index) / rate);
      processor.process([[input]], [[new Float32Array(count)]]);
      offset += count;
    }
  };
  renderSamples(rate * 3);
  assert.equal(recorded, 1, `first 3-second short-term sample must be available at exactly 3 s (${rate} Hz)`);
  assert.equal(processor.blockSamples, 0, 'exact 3-second render should end on a 100 ms analysis boundary');
  renderSamples(processor.blockSize);
  assert.equal(recorded, 2, `next LRA sample must arrive after exactly one further 100 ms hop (${rate} Hz)`);
}
process.stdout.write('✓ LRA uses exact 3 s short-term windows and 100 ms sampling hops at 44.1/48/96/192 kHz\n');

function runLraSequence(levels) {
  const { processor } = createProcessor(48000);
  // Run the official 20-second steady-tone segments through the actual K-weighted
  // 3-second LRA window path. True Peak is disabled here to keep the long vector
  // test focused on loudness statistics rather than duplicate oversampling work.
  processor.meterFlags = { lufs: true, truePeak: false, lufsM: false, lufsS: true, lufsI: false, lra: true };
  let startFrame = 0;
  for (const dbfs of levels) {
    renderTone(processor, 48000, 20, dbfs, 1000, startFrame);
    startFrame += 48000 * 20;
  }
  return processor.calculateLra();
}
for (const test of [
  { name: 'EBU LRA test 1', levels: [-20, -30], expected: 10 },
  { name: 'EBU LRA test 2', levels: [-20, -15], expected: 5 },
  { name: 'EBU LRA test 3', levels: [-40, -20], expected: 20 },
  { name: 'EBU LRA test 4', levels: [-50, -35, -20, -35, -50], expected: 15 }
]) {
  const actual = runLraSequence(test.levels);
  assert.ok(Math.abs(actual - test.expected) <= 1, `${test.name}: expected ${test.expected} ±1 LU, received ${actual}`);
  process.stdout.write(`✓ ${test.name}: ${actual.toFixed(1)} LU (target ${test.expected} ±1 LU)\n`);
}

assert.match(source, /VCP_INTEGRATED_BIN_WIDTH = 0\.01/);
assert.match(source, /VCP_LRA_BIN_WIDTH = 0\.1/);
assert.match(source, /relativeGateLufs = this\.energyToLufs\(absoluteMean\) - 10/);
assert.match(source, /energyToLufs\(meanEnergy\) - 20/);
assert.match(source, /blockSize = Math\.max\(1, Math\.round\(sampleRate \* 0\.1\)\)/);
assert.doesNotMatch(source, /integratedWindows\.shift\(\)|shortTermHistory\.shift\(\)/);
assert.match(source, /Float64Array\(66\)/);
assert.match(source, /const VCP_LOUDNESS_TRUE_PEAK_PHASES = vcpCreateLoudnessTruePeakPhases\(\)/);
assert.doesNotMatch(source, /static get TRUE_PEAK_PHASES/);
assert.doesNotMatch(source, /Math\.min\(600, this\.elapsedBlocks/);
assert.match(source, /for \(let tap = 0; tap < 33; tap \+= 1\)/);
const popupSource = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
const offscreenSource = fs.readFileSync(path.join(root, 'offscreen.js'), 'utf8');
assert.doesNotMatch(popupSource, /Math\.min\(600, message\.measurementDurationSeconds\)/);
assert.doesNotMatch(offscreenSource, /Math\.min\(600, data\.measurementDurationSeconds\)/);
process.stdout.write('All loudness meter worklet tests passed.\n');
