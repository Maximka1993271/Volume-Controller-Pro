'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'offscreen.js'), 'utf8');

function extract(name) {
  const match = source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`));
  assert.ok(match, `missing function ${name}`);
  return match[0];
}

class FakeNode {
  constructor(name) {
    this.name = name;
    this.edges = new Set();
    this.port = { onmessage: null, closed: false, close() { this.closed = true; } };
    this.gain = { setTargetAtTime() {} };
  }
  connect(destination) { this.edges.add(destination.name); return destination; }
  disconnect(destination) {
    if (destination) this.edges.delete(destination.name);
    else this.edges.clear();
  }
  has(destination) { return this.edges.has(destination.name); }
}

function testVoiceDynamicsCrashBypassesTheDeadNode() {
  const sibilance = new FakeNode('sibilance');
  const dead = new FakeNode('voice-worklet');
  const eqInput = new FakeNode('graphic-eq-input');
  sibilance.connect(dead);
  dead.connect(eqInput);
  const sandbox = {
    voiceDynamicsNode: dead,
    voiceDynamicsDownstreamNode: eqInput,
    voiceDynamicsConnected: true,
    voiceDynamicsStatus: 'active',
    voiceSibilanceFilter: sibilance,
    publishProtectionStatus() {},
    console: { error() {}, warn() {}, log() {} },
    errorMessage: (error) => String(error?.message || error)
  };
  vm.createContext(sandbox);
  vm.runInContext(extract('handleVoiceDynamicsProcessorError'), sandbox);
  assert.equal(sandbox.handleVoiceDynamicsProcessorError(dead), true);
  assert.equal(sandbox.voiceDynamicsNode, null);
  assert.equal(sandbox.voiceDynamicsConnected, false);
  assert.equal(sandbox.voiceDynamicsStatus, 'runtime-error');
  assert.ok(sibilance.has(eqInput), 'the pre-EQ signal must connect directly to the downstream EQ after failure');
  assert.ok(!sibilance.has(dead), 'the crashed worklet must be removed from the signal path');
  assert.equal(dead.edges.size, 0, 'the crashed worklet must have no outgoing graph edge');
  assert.equal(dead.port.closed, true, 'the crashed worklet message port must be closed');
  assert.equal(sandbox.handleVoiceDynamicsProcessorError(dead), false, 'a stale error event must not mutate a replacement graph');
}

function testTruePeakCrashRebuildsTheSamplePeakRoute() {
  const analyser = new FakeNode('analyser');
  const nightCompressor = new FakeNode('night-compressor');
  const nightMakeup = new FakeNode('night-makeup');
  const pre = new FakeNode('clip-pre');
  const shaper = new FakeNode('clip-shaper');
  const post = new FakeNode('clip-post');
  const limiterTrim = new FakeNode('limiter-trim');
  const nightTrim = new FakeNode('night-trim');
  const outputAnalyser = new FakeNode('output-analyser');
  const destination = new FakeNode('destination');
  const dead = new FakeNode('true-peak-worklet');
  const sandbox = {
    truePeakLimiterNode: dead,
    truePeakLimiterStatus: 'active',
    truePeakLimiterReductionDb: 2.5,
    analyserNode: analyser,
    nightModeCompressor: nightCompressor,
    nightModeCompressorMakeupGain: nightMakeup,
    limiter: new FakeNode('native-limiter'),
    limiterMakeupGain: new FakeNode('limiter-makeup'),
    safetyCeilingPreGain: pre,
    safetyCeilingShaper: shaper,
    safetyCeilingPostGain: post,
    peakLimiterAttenuationGain: limiterTrim,
    nightModeAttenuationGain: nightTrim,
    outputProtectionAnalyserNode: outputAnalyser,
    audioContext: { currentTime: 1, destination },
    nightModeEnabled: true,
    peakLimiterEnabled: true,
    loudnessConnectedSourceNode: null,
    applyLimiterRouting() { throw new Error('simulated normal graph rebuild failure'); },
    connectLoudnessMeterSource() {},
    getPeakLimiterOutputGain() { return 0.95; },
    publishProtectionStatus: () => { sandbox.published = true; },
    console: { error() {}, warn() {}, log() {} },
    errorMessage: (error) => String(error?.message || error)
  };
  // A previously built output route exists and contains the failed node.
  analyser.connect(dead);
  dead.connect(nightTrim);
  vm.createContext(sandbox);
  vm.runInContext([extract('connectSamplePeakFallbackRoute'), extract('handleTruePeakLimiterProcessorError')].join('\n'), sandbox);
  assert.equal(sandbox.handleTruePeakLimiterProcessorError(dead), true);
  assert.equal(sandbox.truePeakLimiterNode, null);
  assert.equal(sandbox.truePeakLimiterStatus, 'runtime-error');
  assert.equal(sandbox.truePeakLimiterReductionDb, 0);
  assert.equal(dead.port.closed, true);
  assert.equal(sandbox.published, true);
  assert.ok(analyser.has(nightCompressor));
  assert.ok(nightCompressor.has(nightMakeup));
  assert.ok(nightMakeup.has(pre));
  assert.ok(pre.has(shaper));
  assert.ok(shaper.has(post));
  assert.ok(post.has(limiterTrim));
  assert.ok(limiterTrim.has(nightTrim));
  assert.ok(nightTrim.has(outputAnalyser));
  assert.ok(outputAnalyser.has(destination));
  assert.ok(!analyser.has(dead), 'the failed True Peak node must not remain connected');
  assert.ok(!nightTrim.has(dead), 'the failed True Peak node must not retain a stale output route');
}


function testTruePeakCrashUsesNormalClipGuardRebuildWhenAvailable() {
  const dead = new FakeNode('true-peak-worklet');
  const sandbox = {
    truePeakLimiterNode: dead,
    truePeakLimiterStatus: 'active',
    truePeakLimiterReductionDb: 1.75,
    audioContext: { state: 'running' },
    analyserNode: new FakeNode('analyser'),
    limiter: new FakeNode('limiter'),
    publishProtectionStatus: () => { sandbox.published = true; },
    applyLimiterRouting: () => {
      assert.equal(sandbox.truePeakLimiterNode, null, 'the graph is rebuilt only after the failed node has been removed');
      sandbox.rebuilt = true;
    },
    console: { error() {}, warn() {}, log() {} },
    errorMessage: (error) => String(error?.message || error)
  };
  vm.createContext(sandbox);
  vm.runInContext(extract('handleTruePeakLimiterProcessorError'), sandbox);
  assert.equal(sandbox.handleTruePeakLimiterProcessorError(dead), true);
  assert.equal(sandbox.rebuilt, true, 'normal graph routing should be attempted first');
  assert.equal(sandbox.truePeakLimiterStatus, 'runtime-error');
  assert.equal(sandbox.truePeakLimiterReductionDb, 0);
  assert.equal(sandbox.published, true);
}

function testWorkletStatusIsPublishedAndQueryable() {
  assert.match(source, /node\.onprocessorerror\s*=\s*\(\)\s*=>\s*handleVoiceDynamicsProcessorError\(node\)/);
  assert.match(source, /node\.onprocessorerror\s*=\s*\(\)\s*=>\s*handleTruePeakLimiterProcessorError\(node\)/);
  assert.match(source, /truePeakLimiterStatus,\s*samplePeakProtectionActive,\s*voiceDynamicsStatus/);
  assert.match(source, /truePeakLimiterStatus,\s*samplePeakProtectionActive:\s*samplePeakProtectionRoutingActive/);
  assert.match(source, /'True Peak Limiter AudioWorklet processor crashed; sample-peak Clip Guard remains the active fallback\.'/);
  const popup = fs.readFileSync(path.join(__dirname, '..', 'popup.js'), 'utf8');
  assert.match(popup, /\['unavailable', 'runtime-error'\]\.includes\(truePeakLimiterRuntimeStatus\)/);
  assert.match(popup, /\['unavailable', 'runtime-error', 'fallback-error'\]\.includes\(voiceDynamicsRuntimeStatus\)/);
  for (const locale of ['ru', 'en', 'uk']) {
    const translations = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lang', `${locale}.json`), 'utf8'));
    for (const key of ['truePeakStatusActive', 'truePeakStatusFallback', 'truePeakStatusFallbackMissing', 'truePeakStatusLoading', 'truePeakStatusInactive', 'voiceDynamicsStatusFallback']) assert.ok(translations[key], `${locale} missing ${key}`);
  }
}

testVoiceDynamicsCrashBypassesTheDeadNode();
testTruePeakCrashRebuildsTheSamplePeakRoute();
testTruePeakCrashUsesNormalClipGuardRebuildWhenAvailable();
testWorkletStatusIsPublishedAndQueryable();
console.log('✓ Voice Dynamics processorerror automatically reconnects the direct EQ path');
console.log('✓ True Peak processorerror rebuilds through the permanent sample-peak Clip Guard');
console.log('✓ True Peak processorerror prefers the standard protection graph rebuild');
console.log('✓ Worklet availability and fallback status are published and queryable');
console.log('All AudioWorklet resilience tests passed.');
