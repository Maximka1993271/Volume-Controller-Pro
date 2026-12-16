#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const sandbox = { Math, Number, Object, Array, Map, Set, JSON, RegExp, Boolean, String };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'shared/runtime-resilience.js'), 'utf8'), sandbox);
const resilience = sandbox.VCPRuntimeResilience;
vm.runInContext(fs.readFileSync(path.join(root, 'shared/manual-auto-controls.js'), 'utf8'), sandbox);
const manualAutoControls = sandbox.VCPManualAutoControls;

const autoCompressorParams = manualAutoControls.getCompressorRuntimeParameters(
  manualAutoControls.normalize({}), true, 40
);
assert.equal(autoCompressorParams.thresholdDb, -8);
assert.ok(Math.abs(autoCompressorParams.ratio - 1.88) < 1e-9);
assert.equal(autoCompressorParams.kneeDb, 10);
assert.ok(Math.abs(autoCompressorParams.attackSeconds - 0.0232) < 1e-12);
assert.ok(Math.abs(autoCompressorParams.releaseSeconds - 0.268) < 1e-12);
assert.equal(autoCompressorParams.userMakeupDb, 0);
const manualCompressorParams = manualAutoControls.getCompressorRuntimeParameters(
  manualAutoControls.normalize({
    compressorMode: 'manual', compressorManualThresholdDb: -18,
    compressorManualRatio: 3, compressorManualAttackMs: 10,
    compressorManualReleaseMs: 120, compressorManualMakeupDb: 2
  }), true, 40
);
assert.equal(manualCompressorParams.thresholdDb, -18);
assert.equal(manualCompressorParams.ratio, 3);
assert.equal(manualCompressorParams.kneeDb, 6);
assert.equal(manualCompressorParams.attackSeconds, 0.01);
assert.equal(manualCompressorParams.releaseSeconds, 0.12);
assert.equal(manualCompressorParams.userMakeupDb, 2);
const disabledCompressorParams = manualAutoControls.getCompressorRuntimeParameters(
  manualAutoControls.normalize({ compressorMode: 'manual' }), false, 40
);
assert.equal(disabledCompressorParams.thresholdDb, 0);
assert.equal(disabledCompressorParams.ratio, 1);
assert.equal(disabledCompressorParams.kneeDb, 0);
assert.equal(disabledCompressorParams.userMakeupDb, 0);
process.stdout.write('✓ compressor runtime params are shared safely by dynamics and makeup stages (AUTO/MANUAL/OFF)\n');

const dbToLinear = (db) => Math.pow(10, db / 20);
const linearToDb = (value) => value > 0 ? 20 * Math.log10(value) : -1000;

// Spec transfer curve before the fixed automatic makeup stage.
function compressorCurveOutputDb(inputDb, thresholdDb, kneeDb, ratio) {
  const thresholdLinear = dbToLinear(thresholdDb);
  const kneeEndDb = thresholdDb + kneeDb;
  const kneeEndLinear = dbToLinear(kneeEndDb);
  const slope = 1 / ratio;
  if (kneeDb <= 0) {
    return inputDb <= thresholdDb ? inputDb : thresholdDb + (inputDb - thresholdDb) * slope;
  }
  const kneeCurve = (input, k) => input < thresholdLinear
    ? input
    : thresholdLinear + (1 - Math.exp(-k * (input - thresholdLinear))) / k;
  const slopeAt = (input, k) => {
    const next = input * 1.001;
    return (linearToDb(kneeCurve(next, k)) - linearToDb(kneeCurve(input, k))) /
      (linearToDb(next) - linearToDb(input));
  };
  let k = 5;
  let minK = 0.1;
  let maxK = 10000;
  for (let index = 0; index < 24; index += 1) {
    if (slopeAt(kneeEndLinear, k) < slope) maxK = k;
    else minK = k;
    k = Math.sqrt(minK * maxK);
  }
  const kneeOutputDb = linearToDb(kneeCurve(kneeEndLinear, k));
  const inputLinear = dbToLinear(inputDb);
  const outputLinear = inputLinear < kneeEndLinear
    ? kneeCurve(inputLinear, k)
    : dbToLinear(kneeOutputDb + slope * (inputDb - kneeEndDb));
  return linearToDb(outputLinear);
}

const makeupCases = [
  { name: 'manual compressor default', params: [-18, 6, 3], expected: 6.1312 },
  { name: 'transparent limiter', params: [-1.4, 5, 12], expected: 0.2056 },
  { name: 'balanced limiter', params: [-2.5, 6, 20], expected: 0.5582 },
  { name: 'strong limiter', params: [-4, 8, 20], expected: 0.9647 },
  { name: 'manual limiter -6 dB', params: [-6, 0, 20], expected: 3.42 },
  { name: 'manual limiter -0.5 dB', params: [-0.5, 0, 20], expected: 0.285 }
];
for (const test of makeupCases) {
  const actual = resilience.calculateDynamicsCompressorMakeupDb(...test.params);
  assert.ok(Math.abs(actual - test.expected) < 0.035, `${test.name}: expected ${test.expected}, got ${actual}`);
  process.stdout.write(`✓ ${test.name}: automatic makeup ${actual.toFixed(3)} dB\n`);
}

assert.equal(resilience.calculateDynamicsCompressorMakeupDb(-18, 0, 1), 0);
assert.equal(resilience.calculateDynamicsCompressorMakeupDb(Number.NaN, 0, 1), 0);
process.stdout.write('✓ unity/invalid compressor parameters remain finite\n');

// For a -18 dBFS peak sine, subtracting the fixed automatic makeup leaves only
// the selected static compression curve. The stock AUTO and MANUAL defaults
// should therefore remain within 1 dB instead of jumping by the hidden makeup.
const autoParams = { threshold: -7.75, knee: 9.75, ratio: 1.77 };
const manualParams = { threshold: -18, knee: 6, ratio: 3 };
const autoNetDb = compressorCurveOutputDb(-18, autoParams.threshold, autoParams.knee, autoParams.ratio);
const manualNetDb = compressorCurveOutputDb(-18, manualParams.threshold, manualParams.knee, manualParams.ratio);
const modeDifferenceDb = Math.abs(autoNetDb - manualNetDb);
assert.ok(modeDifferenceDb <= 1, `AUTO/MANUAL level jump ${modeDifferenceDb.toFixed(3)} dB exceeds 1 dB`);
process.stdout.write(`✓ AUTO/MANUAL -18 dBFS transfer difference ${modeDifferenceDb.toFixed(3)} dB\n`);

// Browser OfflineAudioContext testing found a small WaveShaper 4x oversampling
// sample-peak overshoot at 0.944. Production uses 0.932 plus the -0.5 dB trim.
const guardedPeakDbfs = linearToDb(0.932) - 0.5;
assert.ok(guardedPeakDbfs <= -1.05 && guardedPeakDbfs > -1.15);
process.stdout.write(`✓ Clip Guard + limiter trim target ceiling ${guardedPeakDbfs.toFixed(3)} dBFS\n`);


// Exercise the actual production transfer curve, not a separate reimplementation.
// The WaveShaper receives source * 0.25, then its table output is restored by x4.
const offscreenSource = fs.readFileSync(path.join(root, 'offscreen.js'), 'utf8');
const curveStart = offscreenSource.indexOf('function createSafetyCeilingCurve(');
assert.ok(curveStart >= 0, 'production Clip Guard curve builder must exist');
let cursor = offscreenSource.indexOf('{', curveStart);
let depth = 0;
let curveEnd = -1;
for (; cursor < offscreenSource.length; cursor += 1) {
  if (offscreenSource[cursor] === '{') depth += 1;
  else if (offscreenSource[cursor] === '}') {
    depth -= 1;
    if (depth === 0) { curveEnd = cursor + 1; break; }
  }
}
assert.ok(curveEnd > curveStart, 'production Clip Guard curve builder should have a complete function body');
const curveSandbox = { Math, Float32Array };
vm.createContext(curveSandbox);
vm.runInContext(`${offscreenSource.slice(curveStart, curveEnd)}; globalThis.buildClipGuardCurve = createSafetyCeilingCurve;`, curveSandbox);
const productionCurve = curveSandbox.buildClipGuardCurve(8192, 0.88, 0.932, 0.10);
function productionClipGuardOutput(source) {
  const waveshaperInput = Math.max(-1, Math.min(1, source * 0.25));
  const position = (waveshaperInput + 1) * 0.5 * (productionCurve.length - 1);
  const lower = Math.floor(position);
  const upper = Math.min(productionCurve.length - 1, lower + 1);
  const fraction = position - lower;
  const waveshaperOutput = productionCurve[lower] + (productionCurve[upper] - productionCurve[lower]) * fraction;
  return waveshaperOutput * 4;
}
for (const sample of [0, 0.25, 0.5, -0.5, 0.88, 0.95, 1, 2, 4, -4]) {
  const output = productionClipGuardOutput(sample);
  assert.ok(Number.isFinite(output), `Clip Guard should stay finite at ${sample}`);
  assert.equal(Math.sign(output), Math.sign(sample));
  if (Math.abs(sample) <= 0.88) assert.ok(Math.abs(output - sample) < 2e-3, `linear pass-through mismatch at ${sample}: ${output}`);
  assert.ok(Math.abs(output) <= 0.932 + 2e-3, `soft ceiling exceeded at ${sample}: ${output}`);
}
process.stdout.write('✓ Clip Guard soft-limits the full +/-4 source domain without hard clipping above 0 dBFS\n');

process.stdout.write('All DynamicsCompressor makeup model tests passed.\n');
