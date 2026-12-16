'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'offscreen.js'), 'utf8');
const match = source.match(/function applyLimiterRouting\(\) \{[\s\S]*?\n\}/);
assert.ok(match, 'applyLimiterRouting must exist');

class FakeNode {
  constructor(name) {
    this.name = name;
    this.edges = new Set();
    this.gain = { setTargetAtTime() {} };
  }
  connect(destination) { this.edges.add(destination.name); return destination; }
  disconnect(destination) {
    if (destination) this.edges.delete(destination.name);
    else this.edges.clear();
  }
  has(destination) { return this.edges.has(destination.name); }
}

const names = [
  'analyserNode', 'outputProtectionAnalyserNode', 'limiter', 'safetyCeilingPreGain',
  'safetyCeilingShaper', 'safetyCeilingPostGain', 'limiterMakeupGain',
  'peakLimiterAttenuationGain', 'nightModeAttenuationGain', 'nightModeCompressor',
  'nightModeCompressorMakeupGain', 'truePeakLimiterNode', 'audioContextDestination'
];
const sandbox = {
  audioContext: { currentTime: 1, destination: new FakeNode('destination') },
  peakLimiterEnabled: true,
  getPeakLimiterOutputGain: (enabled) => enabled ? 0.944 : 1,
  connectLoudnessMeterSource() {}
};
for (const name of names) sandbox[name] = new FakeNode(name);
sandbox.audioContext.destination = sandbox.audioContextDestination;
vm.createContext(sandbox);
vm.runInContext(match[0], sandbox);
sandbox.applyLimiterRouting();

const expected = [
  ['analyserNode', 'nightModeCompressor'],
  ['nightModeCompressor', 'nightModeCompressorMakeupGain'],
  ['nightModeCompressorMakeupGain', 'limiter'],
  ['limiter', 'limiterMakeupGain'],
  ['limiterMakeupGain', 'safetyCeilingPreGain'],
  ['safetyCeilingPreGain', 'safetyCeilingShaper'],
  ['safetyCeilingShaper', 'safetyCeilingPostGain'],
  ['safetyCeilingPostGain', 'peakLimiterAttenuationGain'],
  ['peakLimiterAttenuationGain', 'truePeakLimiterNode'],
  ['truePeakLimiterNode', 'nightModeAttenuationGain'],
  ['nightModeAttenuationGain', 'outputProtectionAnalyserNode'],
  ['outputProtectionAnalyserNode', 'audioContextDestination']
];
for (const [from, to] of expected) {
  assert.ok(sandbox[from].has(sandbox[to]), `${from} must connect to ${to}`);
}

sandbox.peakLimiterEnabled = false;
sandbox.applyLimiterRouting();
assert.ok(sandbox.nightModeCompressor.has(sandbox.nightModeCompressorMakeupGain));
assert.ok(sandbox.nightModeCompressorMakeupGain.has(sandbox.limiterMakeupGain),
  'the Night Mode compressor must remain in path when the separate Peak Limiter is bypassed');
assert.ok(!sandbox.nightModeCompressorMakeupGain.has(sandbox.limiter));
assert.ok(sandbox.limiterMakeupGain.has(sandbox.safetyCeilingPreGain));
assert.ok(sandbox.safetyCeilingPostGain.has(sandbox.peakLimiterAttenuationGain));
assert.ok(sandbox.peakLimiterAttenuationGain.has(sandbox.truePeakLimiterNode),
  'True Peak protection remains connected when Peak Limiter toggle is off');

assert.match(source, /thresholdDb: -24,\s*kneeDb: 6,\s*ratio: 3,\s*attackSeconds: 0\.010,\s*releaseSeconds: 0\.250/);
assert.match(source, /applyDynamicsMakeupCompensation\('night-mode', nightModeCompressorMakeupGain, nightParameters, 0\)/);
assert.match(source, /nightModeAttenuationGain\.gain\.setTargetAtTime\(getNightModeOutputGain/);
console.log('✓ Night Mode compressor, true-peak guard and final trim remain in the correct path with Peak Limiter ON/OFF');
console.log('All Night Mode routing tests passed.');
