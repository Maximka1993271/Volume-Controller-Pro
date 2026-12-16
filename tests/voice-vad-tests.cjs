'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'voice-dynamics-worklet.js'), 'utf8');

function createProcessor(rate = 48000) {
  let Processor = null;
  const context = {
    sampleRate: rate,
    AudioWorkletProcessor: class { constructor() { this.port = { onmessage: null, postMessage() {} }; } },
    registerProcessor: (_name, ctor) => { Processor = ctor; },
    Math, Number, Float32Array
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'voice-dynamics-worklet.js' });
  assert.equal(typeof Processor, 'function');
  return new Processor();
}

function render(kind, rate = 48000, durationSeconds = 3) {
  const processor = createProcessor(rate);
  processor.port.onmessage({ data: {
    type: 'SETTINGS', enabled: true, deEsserEnabled: false,
    compressionEnabled: true, detectorEnabled: true, compressionAmount: 40,
    deEsserAmount: 0, detectorSensitivity: 100, mode: 'auto', scene: ''
  }});
  const frames = Math.floor(rate * durationSeconds);
  const block = 128;
  for (let offset = 0; offset < frames; offset += block) {
    const length = Math.min(block, frames - offset);
    const input = new Float32Array(length);
    const output = new Float32Array(length);
    for (let index = 0; index < length; index += 1) {
      const time = (offset + index) / rate;
      let value;
      if (kind === 'speech') {
        const syllable = 0.24 + 0.76 * Math.pow(Math.max(0, Math.sin(2 * Math.PI * 2.1 * time)), 1.25);
        value = syllable * (
          0.24 * Math.sin(2 * Math.PI * 135 * time) +
          0.14 * Math.sin(2 * Math.PI * 270 * time) +
          0.10 * Math.sin(2 * Math.PI * 405 * time) +
          0.075 * Math.sin(2 * Math.PI * 810 * time) +
          0.05 * Math.sin(2 * Math.PI * 1350 * time) +
          0.035 * Math.sin(2 * Math.PI * 2160 * time) +
          0.018 * Math.sin(2 * Math.PI * 2970 * time)
        );
      } else {
        // Dense, non-harmonic instrumental fixture with a modulated high-frequency component.
        value = 0.16 * Math.sin(2 * Math.PI * 440 * time) +
          0.12 * Math.sin(2 * Math.PI * 733 * time) +
          0.10 * Math.sin(2 * Math.PI * 1900 * time) +
          0.07 * Math.sin(2 * Math.PI * 3110 * time) +
          0.06 * Math.sin(2 * Math.PI * 7200 * time) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 3.3 * time));
      }
      input[index] = value;
    }
    processor.process([[input]], [[output]]);
  }
  return processor;
}

const speech = render('speech');
assert.equal(speech.vadReady, true, 'VAD must fill its 64 ms pitch history');
assert.ok(speech.vadPitchHz >= 80 && speech.vadPitchHz <= 300,
  `speech F0 should be in 80-300 Hz, got ${speech.vadPitchHz.toFixed(1)} Hz`);
assert.ok(speech.vadPeriodicity > 0.35, `speech should show harmonicity, got ${speech.vadPeriodicity.toFixed(3)}`);
assert.ok(speech.vadSpeechBandRatio > 0.2, `speech-band ratio should be meaningful, got ${speech.vadSpeechBandRatio.toFixed(3)}`);
assert.ok(speech.vadConfidence >= 0.42, `speech confidence should cross gate, got ${speech.vadConfidence.toFixed(3)}`);
assert.equal(speech.vadSpeech, true, 'speech hold should remain open on voiced material');

const music = render('music');
assert.equal(music.vadReady, true);
assert.ok(music.vadPeriodicity < speech.vadPeriodicity,
  `non-harmonic music fixture should be less periodic than speech (${music.vadPeriodicity.toFixed(3)} vs ${speech.vadPeriodicity.toFixed(3)})`);
assert.ok(music.vadConfidence < speech.vadConfidence,
  `non-harmonic music fixture should score below speech (${music.vadConfidence.toFixed(3)} vs ${speech.vadConfidence.toFixed(3)})`);

const musicScene = createProcessor();
musicScene.port.onmessage({ data: { type: 'SETTINGS', enabled: true, scene: 'music', compressionAmount: 100, deEsserAmount: 100 } });
const input = [Float32Array.from({ length: 128 }, (_v, i) => 0.2 * Math.sin(i * 0.2))];
const output = [new Float32Array(128)];
musicScene.process([input], [output]);
assert.equal(musicScene.vadRingSamples, 0, 'Music scene should bypass the speech-only VAD work before dynamics');
assert.equal(musicScene.compressorGain, 1);

assert.match(source, /updateVadPitch\(\)/);
assert.match(source, /calculateVadSpectrum\(\)/);
assert.match(source, /vadSpeechBandRatio/);
assert.match(source, /vadSpectralFlux/);
assert.match(source, /vadConfidence\s*>=\s*0\.42/);
console.log(`✓ VAD F0 ${speech.vadPitchHz.toFixed(1)} Hz, periodicity ${speech.vadPeriodicity.toFixed(3)}, band ratio ${speech.vadSpeechBandRatio.toFixed(3)}, confidence ${speech.vadConfidence.toFixed(3)}`);
console.log(`✓ Instrumental separation confidence ${music.vadConfidence.toFixed(3)} remains below speech ${speech.vadConfidence.toFixed(3)}`);
console.log('All Voice Activity Detection tests passed.');
