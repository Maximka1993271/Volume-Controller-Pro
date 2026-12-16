'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'offscreen.js'), 'utf8');
const start = source.indexOf('async function runActiveGraphSelfCalibration() {');
const marker = '\n}\n\n// EN: This listener accepts control messages only from the extension service worker';
const end = source.indexOf(marker, start);
assert.ok(start >= 0 && end > start, 'active graph self-calibration function must exist');
const functionSource = source.slice(start, end + 2);

class FakeParam {
  constructor(value = 1) { this.value = value; }
  setValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value) { this.value = value; }
  cancelScheduledValues() {}
}
class FakeNode {
  constructor(name) { this.name = name; this.edges = new Set(); this.gain = new FakeParam(1); }
  connect(destination) { this.edges.add(destination); return destination; }
  disconnect(destination) { if (destination) this.edges.delete(destination); else this.edges.clear(); }
}
class FakeContext {
  constructor() { this.currentTime = 10; this.state = 'running'; this.sampleRate = 48000; this.destination = new FakeNode('destination'); this.gains = []; this.oscillators = []; }
  createGain() { const node = new FakeNode(`gain-${this.gains.length}`); this.gains.push(node); return node; }
  createOscillator() {
    const oscillator = new FakeNode(`osc-${this.oscillators.length}`);
    oscillator.frequency = new FakeParam(440);
    oscillator.type = 'sine';
    oscillator.start = () => {};
    oscillator.stop = () => {};
    this.oscillators.push(oscillator);
    return oscillator;
  }
}

async function run() {
  const context = new FakeContext();
  const sourceNode = new FakeNode('source');
  const rumbleFilter = new FakeNode('rumble');
  sourceNode.connect(rumbleFilter);
  const outputProtectionAnalyserNode = new FakeNode('output-analyser');
  outputProtectionAnalyserNode.fftSize = 4096;
  outputProtectionAnalyserNode.connect(context.destination);
  let isolatedAndMutedDuringRead = false;
  outputProtectionAnalyserNode.getFloatTimeDomainData = (buffer) => {
    const muteSink = [...outputProtectionAnalyserNode.edges].find((edge) => edge.name === 'gain-0');
    isolatedAndMutedDuringRead = !sourceNode.edges.has(rumbleFilter) && Boolean(muteSink && muteSink.gain.value === 0);
    for (let i = 0; i < buffer.length; i += 1) buffer[i] = 0.05 * Math.sin(2 * Math.PI * 997 * i / context.sampleRate);
  };
  const abProcessedGain = new FakeNode('processed-branch');
  abProcessedGain.gain.value = 0;
  const abDryGain = new FakeNode('dry-branch');
  abDryGain.gain.value = 1;
  const sandbox = {
    Math, Number, Float32Array, Promise, setTimeout,
    audioContext: context, currentStream: { active: true }, sourceNode, rumbleFilter,
    abProcessedGain, abDryGain, outputProtectionAnalyserNode,
    outputProtectionTimeDomainBuffer: new Float32Array(4096),
    abMode: 'original', activeGraphCalibration: null,
    currentMuted: false, currentVolume: 100,
    loudnessMetrics: { truePeakDbtp: null },
    errorMessage: (error) => String(error?.message || error)
  };
  vm.createContext(sandbox);
  vm.runInContext(functionSource, sandbox);
  const result = await sandbox.runActiveGraphSelfCalibration();
  assert.equal(result.success, true, result.error);
  assert.equal(result.inputRmsDbfs, -20);
  assert.ok(Math.abs(result.outputRmsDbfs - (-29.03)) < 0.15,
    `post-protection analyser RMS should match synthetic output, got ${result.outputRmsDbfs}`);
  assert.ok(Math.abs(result.outputPeakDbfs - (-26.02)) < 0.15,
    `post-protection sample peak should match synthetic output, got ${result.outputPeakDbfs}`);
  assert.ok(Math.abs(result.gainDeltaDb - (-9.03)) < 0.15);
  assert.equal(result.sampleRate, 48000);
  assert.equal(Object.hasOwn(result, 'truePeakDbtp'), false, 'self-calibration must not report stale programme True Peak as the test tone result');
  assert.match(result.measurementPoint, /post-protection Web Audio graph/);
  assert.equal(isolatedAndMutedDuringRead, true, 'test tone must be read from the isolated graph while the destination is connected through zero gain');
  assert.equal(sourceNode.edges.has(rumbleFilter), true, 'captured programme route must be restored');
  assert.equal(outputProtectionAnalyserNode.edges.has(context.destination), true, 'normal output route must be restored');
  assert.equal(outputProtectionAnalyserNode.edges.size, 1, 'temporary silent sink edge must be removed');
  assert.equal(abProcessedGain.gain.value, 0, 'processed A/B gain must return to its previous value');
  assert.equal(abDryGain.gain.value, 1, 'original A/B gain must return to its previous value');
  assert.equal(sandbox.abMode, 'original');
  assert.equal(sandbox.activeGraphCalibration, null);
  assert.equal(context.oscillators[0] && context.oscillators[0].edges.size, 0, 'temporary oscillator must be disconnected');

  // Failure after route isolation must also restore the programme and output paths.
  outputProtectionAnalyserNode.getFloatTimeDomainData = () => { throw new Error('Injected analyser failure'); };
  const failed = await sandbox.runActiveGraphSelfCalibration();
  assert.equal(failed.success, false, 'an analyser exception must be reported');
  assert.match(failed.error, /Injected analyser failure/);
  assert.equal(sourceNode.edges.has(rumbleFilter), true, 'programme route must be restored on failure');
  assert.equal(outputProtectionAnalyserNode.edges.has(context.destination), true, 'output route must be restored on failure');
  assert.equal(outputProtectionAnalyserNode.edges.size, 1, 'failed calibration must remove the temporary silent sink');
  assert.equal(abProcessedGain.gain.value, 0);
  assert.equal(abDryGain.gain.value, 1);
  assert.equal(sandbox.activeGraphCalibration, null);
  console.log('✓ Active-graph calibration measures post-protection RMS/peak silently and restores routes after success or failure');
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
