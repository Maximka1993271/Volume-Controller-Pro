'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'true-peak-limiter-worklet.js'), 'utf8');
const phases = [
  [0.001708984375, 0.010986328125, -0.0196533203125, 0.033203125, -0.0594482421875, 0.1373291015625, 0.97216796875, -0.102294921875, 0.047607421875, -0.026611328125, 0.014892578125, -0.00830078125],
  [-0.0291748046875, 0.029296875, -0.0517578125, 0.089111328125, -0.16650390625, 0.465087890625, 0.77978515625, -0.2003173828125, 0.1015625, -0.0582275390625, 0.0330810546875, -0.0189208984375],
  [-0.0189208984375, 0.0330810546875, -0.0582275390625, 0.1015625, -0.2003173828125, 0.77978515625, 0.465087890625, -0.16650390625, 0.089111328125, -0.0517578125, 0.029296875, -0.0291748046875],
  [-0.00830078125, 0.014892578125, -0.026611328125, 0.047607421875, -0.102294921875, 0.97216796875, 0.1373291015625, -0.0594482421875, 0.033203125, -0.0196533203125, 0.010986328125, 0.001708984375]
];

function makeProcessor(rate) {
  let Processor;
  class BaseProcessor {
    constructor() { this.port = { onmessage: null, messages: [], postMessage(message) { this.messages.push(message); } }; }
  }
  vm.runInNewContext(source, {
    AudioWorkletProcessor: BaseProcessor,
    sampleRate: rate,
    Float32Array,
    Float64Array,
    Math,
    Number,
    Object,
    registerProcessor: (_name, ctor) => { Processor = ctor; }
  }, { filename: 'true-peak-limiter-worklet.js' });
  assert.equal(typeof Processor, 'function', 'True Peak worklet registers its processor');
  return new Processor({ processorOptions: { ceilingDbtp: -1.2 } });
}

function render(processor, inputs, blockSize = 128) {
  const channels = inputs.length;
  const totalFrames = inputs[0].length;
  const output = Array.from({ length: channels }, () => new Float32Array(totalFrames));
  for (let offset = 0; offset < totalFrames; offset += blockSize) {
    const count = Math.min(blockSize, totalFrames - offset);
    const inputBlock = inputs.map((channel) => channel.subarray(offset, offset + count));
    const outputBlock = output.map((channel) => channel.subarray(offset, offset + count));
    processor.process([inputBlock], [outputBlock]);
  }
  return output;
}

function measureTruePeak(channels) {
  let maximum = 0;
  for (const channel of channels) {
    const history = new Float64Array(24);
    let position = 0;
    let samples = 0;
    for (let index = 0; index < channel.length; index += 1) {
      const sample = channel[index];
      history[position] = sample;
      history[position + 12] = sample;
      position = (position + 1) % 12;
      samples += 1;
      maximum = Math.max(maximum, Math.abs(sample));
      if (samples < 12) continue;
      const base = position + 11;
      for (const phase of phases) {
        let value = 0;
        for (let tap = 0; tap < 12; tap += 1) value += phase[tap] * history[base - tap];
        maximum = Math.max(maximum, Math.abs(value));
      }
    }
  }
  return maximum;
}

function createTransientChannels(channelCount, frames = 8192, rate = 48000) {
  const inputs = Array.from({ length: channelCount }, (_, channel) => {
    const data = new Float32Array(frames);
    for (let index = 0; index < frames; index += 1) {
      data[index] = 0.13 * Math.sin(2 * Math.PI * (190 + channel * 47) * index / rate);
    }
    data[2400] += channel === 0 ? 1.7 : 0.72;
    data[2401] -= channel === 0 ? 0.8 : 0.31;
    return data;
  });
  return inputs;
}

function testChannelCount(channelCount, rate = 48000) {
  const processor = makeProcessor(rate);
  const input = createTransientChannels(channelCount, 8192, rate);
  const output = render(processor, input);
  assert.equal(output.length, channelCount, `${channelCount} input channels must retain their channel count`);
  assert.ok(output.every((channel) => channel.every(Number.isFinite)), 'output must remain finite');
  const ceiling = Math.pow(10, -1.2 / 20);
  const peak = measureTruePeak(output);
  assert.ok(peak <= ceiling + 0.015, `${channelCount}ch true peak ${20 * Math.log10(peak)} dBTP exceeded -1.2 dBTP ceiling`);
  assert.ok(processor.gain < 1, 'limiter must report actual gain reduction for over-ceiling input');
  return { peakDbtp: 20 * Math.log10(peak), reductionDb: -20 * Math.log10(processor.gain) };
}

function main() {
  const rates = [44100, 48000, 96000, 192000];
  const layouts = [1, 2, 6, 32];
  const results = [];
  for (const rate of rates) {
    for (const channels of layouts) {
      const result = testChannelCount(channels, rate);
      results.push({ rate, channels, ...result });
    }
  }
  assert.ok(results.every((result) => result.peakDbtp <= -1.0),
    'all tested sample rates and channel layouts must remain below -1.0 dBTP');
  for (const rate of rates) {
    const processor = makeProcessor(rate);
    assert.equal(processor.lookaheadFrames, Math.max(2, Math.round(rate * 0.003)), `${rate} Hz look-ahead must be 3 ms`);
    assert.equal(processor.delayCapacity, processor.lookaheadFrames);
    assert.ok(processor.currentSamples instanceof Float32Array && processor.delayedSamples instanceof Float32Array,
      'per-channel scratch arrays are allocated outside the render loop');
  }
  const worst = results.reduce((current, result) => result.peakDbtp > current.peakDbtp ? result : current, results[0]);
  console.log(`✓ True Peak limiter verified for ${rates.join('/')} Hz and ${layouts.join('/')} channels; worst ${worst.channels}ch @ ${worst.rate} Hz = ${worst.peakDbtp.toFixed(2)} dBTP`);
  console.log('All True Peak limiter worklet tests passed.');
}

main();
