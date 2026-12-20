'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const limiterSource = fs.readFileSync(path.join(root, 'true-peak-limiter-worklet.js'), 'utf8');

function createLimiter(rate, ceilingDbtp = -1.2) {
  let Processor = null;
  class AudioWorkletProcessor {
    constructor() { this.port = { onmessage: null, postMessage() {} }; }
  }
  vm.runInNewContext(limiterSource, {
    AudioWorkletProcessor, sampleRate: rate, Float32Array, Float64Array, Math, Number, Object,
    registerProcessor: (_name, ctor) => { Processor = ctor; }
  }, { filename: 'true-peak-limiter-worklet.js' });
  assert.equal(typeof Processor, 'function');
  const processor = new Processor({ processorOptions: { ceilingDbtp } });
  assert.deepEqual(Array.from(processor.truePeakPhaseIndexes), [0, 1, 2, 3]);
  return processor;
}

function renderLimiter(processor, input) {
  const output = [new Float32Array(input.length)];
  for (let offset = 0; offset < input.length; offset += 128) {
    const end = Math.min(input.length, offset + 128);
    processor.process([[input.subarray(offset, end)]], [[output[0].subarray(offset, end)]]);
  }
  return output[0];
}


function createMeter(rate) {
  let Processor = null;
  const messages = [];
  class AudioWorkletProcessor {
    constructor() { this.port = { onmessage: null, postMessage: (message) => messages.push(message) }; }
  }
  const meterSource = fs.readFileSync(path.join(root, 'loudness-meter-worklet.js'), 'utf8');
  vm.runInNewContext(meterSource, {
    AudioWorkletProcessor, sampleRate: rate, Float32Array, Float64Array, Math, Number, Object, Array,
    Map, Set, JSON, RegExp, Boolean, String,
    registerProcessor: (_name, ctor) => { Processor = ctor; }
  }, { filename: 'loudness-meter-worklet.js' });
  assert.equal(typeof Processor, 'function');
  return { processor: new Processor(), messages, source: meterSource };
}

function besselI0(value) {
  let sum = 1;
  let term = 1;
  const quarter = value * value / 4;
  for (let index = 1; index < 40; index += 1) {
    term *= quarter / (index * index);
    sum += term;
    if (term < sum * 1e-16) break;
  }
  return sum;
}

function makeIndependentSincPhases(factor = 32, halfTaps = 16) {
  const beta = 10.5;
  const denominator = besselI0(beta);
  const phases = [];
  for (let phase = 0; phase < factor; phase += 1) {
    const fraction = phase / factor;
    const coefficients = new Float64Array(halfTaps * 2 + 1);
    let sum = 0;
    for (let tap = -halfTaps; tap <= halfTaps; tap += 1) {
      const distance = fraction - tap;
      const sinc = Math.abs(distance) < 1e-12 ? 1 : Math.sin(Math.PI * distance) / (Math.PI * distance);
      const normalized = tap / (halfTaps + 1);
      const window = besselI0(beta * Math.sqrt(Math.max(0, 1 - normalized * normalized))) / denominator;
      const coefficient = sinc * window;
      coefficients[tap + halfTaps] = coefficient;
      sum += coefficient;
    }
    for (let index = 0; index < coefficients.length; index += 1) coefficients[index] /= sum;
    phases.push(coefficients);
  }
  return phases;
}

// This reference is deliberately independent of the worklet's 33-tap phases:
// it reconstructs the output using 32x, 33-tap Kaiser-windowed sinc interpolation.
function measureIndependentTruePeak(samples) {
  const phases = makeIndependentSincPhases(32, 16);
  const halfTaps = 16;
  let peak = 0;
  for (let frame = halfTaps; frame < samples.length - halfTaps; frame += 1) {
    for (let phase = 0; phase < phases.length; phase += 1) {
      const coefficients = phases[phase];
      let value = 0;
      for (let tap = -halfTaps; tap <= halfTaps; tap += 1) {
        value += coefficients[tap + halfTaps] * samples[frame + tap];
      }
      const magnitude = Math.abs(value);
      if (magnitude > peak) peak = magnitude;
    }
  }
  return peak;
}

function createSignal(rate, kind, length = 4096) {
  const samples = new Float32Array(length);
  if (kind === 'near-nyquist') {
    for (let index = 0; index < length; index += 1) samples[index] = 0.98 * Math.sin(2 * Math.PI * rate * 0.473 * index / rate);
  } else if (kind === 'multitone') {
    for (let index = 0; index < length; index += 1) {
      samples[index] = 0.61 * Math.sin(2 * Math.PI * 997 * index / rate) + 0.56 * Math.sin(2 * Math.PI * rate * 0.397 * index / rate);
    }
  } else if (kind === 'impulse-pair') {
    samples[2048] = 1.8;
    samples[2049] = -0.82;
    samples[2053] = 0.55;
  } else if (kind === 'noise') {
    let seed = 0x13579bdf;
    for (let index = 0; index < length; index += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      samples[index] = ((seed / 0x100000000) * 2 - 1) * 0.85;
    }
  }
  return samples;
}

const ceilingDbtp = -1.2;
const ceilingLinear = Math.pow(10, ceilingDbtp / 20);
const rates = [44100, 48000, 96000, 192000];
const cases = ['near-nyquist', 'multitone', 'impulse-pair', 'noise'];
const results = [];
for (const rate of rates) {
  for (const kind of cases) {
    const input = createSignal(rate, kind);
    const processor = createLimiter(rate, ceilingDbtp);
    const output = renderLimiter(processor, input);
    assert.ok(output.every(Number.isFinite), `${kind} @ ${rate}: output contains non-finite samples`);
    const independentPeak = measureIndependentTruePeak(output);
    const dbtp = 20 * Math.log10(Math.max(independentPeak, 1e-12));
    assert.ok(independentPeak <= ceilingLinear * Math.pow(10, 0.03 / 20),
      `${kind} @ ${rate}: independent 32x TP ${dbtp.toFixed(3)} dBTP exceeded ${ceilingDbtp} dBTP`);
    assert.ok(processor.gain < 1, `${kind} @ ${rate}: over-ceiling input should trigger gain reduction`);
    results.push({ rate, kind, dbtp });
    process.stdout.write(`✓ independent TP 32x: ${kind} @ ${rate} Hz = ${dbtp.toFixed(3)} dBTP\n`);
  }
}
const worst = results.reduce((a, b) => a.dbtp > b.dbtp ? a : b, results[0]);
assert.ok(worst.dbtp <= ceilingDbtp + 0.03);
assert.match(limiterSource, /ceilingDbtp - 0\.2/);
assert.match(limiterSource, /Float64Array\(66\)/);
assert.match(limiterSource, /subsamplePrevious2/);

// Verify the user-facing True Peak meter independently against the offline
// 32x reference at all four sample rates.
for (const rate of rates) {
  const input = createSignal(rate, 'noise', 4096);
  const limiterOutput = renderLimiter(createLimiter(rate, ceilingDbtp), input);
  const expected = measureIndependentTruePeak(limiterOutput);
  const { processor, messages, source } = createMeter(rate);
  const totalFrames = Math.ceil(rate * 0.1);
  const padded = new Float32Array(totalFrames);
  padded.set(limiterOutput.subarray(0, Math.min(limiterOutput.length, totalFrames)));
  for (let offset = 0; offset < padded.length; offset += 128) {
    const end = Math.min(padded.length, offset + 128);
    const block = padded.subarray(offset, end);
    processor.process([[block]], [[new Float32Array(block.length)]]);
  }
  const latest = messages.filter((message) => message.type === 'VCP_LOUDNESS').at(-1);
  assert.ok(latest && Number.isFinite(latest.truePeakHoldDbtp), `loudness meter must emit a True Peak reading at ${rate} Hz`);
  const expectedDbtp = 20 * Math.log10(expected);
  assert.ok(Math.abs(latest.truePeakHoldDbtp - expectedDbtp) <= 0.06,
    `meter True Peak @ ${rate} Hz ${latest.truePeakHoldDbtp} dBTP differs from independent reference ${expectedDbtp} dBTP`);
  assert.match(source, /for \(let tap = 0; tap < 33; tap \+= 1\)/);
  console.log(`✓ user-facing TP meter vs independent 32x @ ${rate} Hz: ${latest.truePeakHoldDbtp.toFixed(3)} vs ${expectedDbtp.toFixed(3)} dBTP`);
}

console.log(`Independent DSP reference tests passed. Worst case: ${worst.kind} @ ${worst.rate} Hz = ${worst.dbtp.toFixed(3)} dBTP.`);
