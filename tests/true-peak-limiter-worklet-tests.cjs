'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'true-peak-limiter-worklet.js'), 'utf8');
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

function measureSamplePeak(channels) {
  let maximum = 0;
  for (const channel of channels) {
    for (let index = 0; index < channel.length; index += 1) {
      maximum = Math.max(maximum, Math.abs(channel[index]));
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
  assert.equal(processor.truePeakHistory.length, channelCount, 'detector history must be allocated for every active channel');
  assert.ok(processor.truePeakHistory.every((history) => history.buffer.length === 66), 'all active channels must use a 33-tap history buffer');
  const ceiling = Math.pow(10, -1.2 / 20);
  const peak = measureSamplePeak(output);
  assert.ok(peak <= ceiling + 0.015, `${channelCount}ch sample peak ${20 * Math.log10(peak)} dBFS exceeded -1.2 dBFS ceiling`);
  assert.ok(processor.gain < 1, 'limiter must report actual gain reduction for over-ceiling input');
  processor.port.onmessage({ data: { type: 'RESET' } });
  assert.ok(processor.truePeakHistory.every((history) => history.samples === 0 && history.subsampleCount === 0), 'RESET must clear all 33-tap and interpolation state');
  return { peakDbfs: 20 * Math.log10(peak), reductionDb: -20 * Math.log10(processor.gain) };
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
  assert.ok(results.every((result) => result.peakDbfs <= -1.0),
    'all tested sample rates and channel layouts must remain below -1.0 dBFS sample peak');
  for (const rate of rates) {
    const processor = makeProcessor(rate);
    assert.equal(processor.lookaheadFrames, Math.max(2, Math.round(rate * 0.003)), `${rate} Hz look-ahead must be 3 ms`);
    assert.equal(processor.delayCapacity, processor.lookaheadFrames);
    assert.ok(processor.truePeakHistory.length === 0 || processor.truePeakHistory.every((history) => history.buffer.length === 66), 'true-peak history ring must match the 33-tap detector');
    assert.ok(processor.currentSamples instanceof Float32Array && processor.delayedSamples instanceof Float32Array,
      'per-channel scratch arrays are allocated outside the render loop');
  }
  const worst = results.reduce((current, result) => result.peakDbfs > current.peakDbfs ? result : current, results[0]);
  console.log(`✓ True Peak limiter sample-peak/channel continuity verified for ${rates.join('/')} Hz and ${layouts.join('/')} channels; worst ${worst.channels}ch @ ${worst.rate} Hz = ${worst.peakDbfs.toFixed(2)} dBFS`);
  console.log('All True Peak limiter worklet tests passed.');
}

main();
