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
  constructor(name) { this.name = name; this.edges = new Set(); }
  connect(destination) { this.edges.add(destination.name); return destination; }
  disconnect(destination) { if (destination) this.edges.delete(destination.name); else this.edges.clear(); }
  has(destination) { return this.edges.has(destination.name); }
}
const nodeNames = [
  'deviceCalibrationInputNode', 'deviceCalibrationPreamp', 'eqHeadroomGain', 'compressor',
  'compressorMakeupGain', 'abProcessedBoostGain', 'bassEnhancerMixGain', 'bassEnhancerFilter',
  'bassEnhancerWetGain', 'bassEnhancerShaper', 'stereoWidthSplitter', 'stereoWidthMerger',
  'crossfeedSplitter', 'crossfeedMerger', 'spatialConvolver', 'spatialWetGain', 'spatialMixGain'
];
const sandbox = { Boolean, Number, Math, Array, Set };
for (const name of nodeNames) sandbox[name] = new FakeNode(name);
sandbox.stereoWidthMatrixGains = ['widthLL', 'widthLR', 'widthRL', 'widthRR'].map((name) => new FakeNode(name));
sandbox.crossfeedDirectGains = ['directLeft', 'directRight'].map((name) => new FakeNode(name));
sandbox.crossfeedFilters = ['filterLeft', 'filterRight'].map((name) => new FakeNode(name));
sandbox.crossfeedDelays = ['delayLeft', 'delayRight'].map((name) => new FakeNode(name));
sandbox.crossfeedSendGains = ['sendLeft', 'sendRight'].map((name) => new FakeNode(name));
sandbox.deviceCalibrationFilters = Array.from({ length: 20 }, (_, index) => new FakeNode(`cal${index}`));
sandbox.deviceCalibrationProfile = null;
sandbox.deviceTuningType = 'neutral';
sandbox.deviceCalibrationRoutingActive = false;
sandbox.deviceTuningStrength = 50;
sandbox.optionalDspRoutingSignature = '';
sandbox.optionalDspWidthOutputNode = null;
sandbox.optionalDspCrossfeedOutputNode = null;
sandbox.bassEnhancerEnabled = false;
sandbox.bassEnhancerAmount = 0;
sandbox.stereoWidth = 100;
sandbox.crossfeedEnabled = false;
sandbox.crossfeedAmount = 0;
sandbox.spatialEnabled = false;
sandbox.spatialAmount = 0;
// Default flat graph was created during AudioContext initialization.
sandbox.deviceCalibrationInputNode.connect(sandbox.eqHeadroomGain);
sandbox.eqHeadroomGain.connect(sandbox.compressor);
sandbox.compressorMakeupGain.connect(sandbox.abProcessedBoostGain);
vm.createContext(sandbox);
vm.runInContext([extract('disconnectAudioEdge'), extract('setDeviceCalibrationRouting'), extract('rebuildOptionalDspRouting')].join('\n'), sandbox);

sandbox.rebuildOptionalDspRouting({ stereoWidth: 100, crossfeedEnabled: false, crossfeedAmount: 0, spatialEnabled: false, spatialAmount: 0 });
assert.ok(sandbox.eqHeadroomGain.has(sandbox.compressor));
assert.ok(sandbox.compressorMakeupGain.has(sandbox.abProcessedBoostGain));
assert.ok(!sandbox.eqHeadroomGain.has(sandbox.bassEnhancerFilter));
assert.ok(!sandbox.compressorMakeupGain.has(sandbox.stereoWidthSplitter));
assert.ok(!sandbox.compressorMakeupGain.has(sandbox.crossfeedSplitter));
assert.ok(!sandbox.compressorMakeupGain.has(sandbox.spatialConvolver));
assert.ok(sandbox.deviceCalibrationInputNode.has(sandbox.eqHeadroomGain));
assert.ok(!sandbox.deviceCalibrationInputNode.has(sandbox.deviceCalibrationPreamp));

sandbox.bassEnhancerEnabled = true; sandbox.bassEnhancerAmount = 55;
sandbox.rebuildOptionalDspRouting({ stereoWidth: 120, crossfeedEnabled: true, crossfeedAmount: 30, spatialEnabled: true, spatialAmount: 25 });
assert.ok(sandbox.eqHeadroomGain.has(sandbox.bassEnhancerMixGain));
assert.ok(sandbox.bassEnhancerMixGain.has(sandbox.compressor));
assert.ok(sandbox.compressorMakeupGain.has(sandbox.stereoWidthSplitter));
assert.ok(sandbox.stereoWidthMerger.has(sandbox.crossfeedSplitter));
assert.ok(sandbox.crossfeedMerger.has(sandbox.spatialMixGain));
assert.ok(sandbox.spatialConvolver.has(sandbox.spatialWetGain));
assert.ok(sandbox.spatialMixGain.has(sandbox.abProcessedBoostGain));

sandbox.bassEnhancerEnabled = false; sandbox.bassEnhancerAmount = 0;
sandbox.rebuildOptionalDspRouting({ stereoWidth: 100, crossfeedEnabled: false, crossfeedAmount: 0, spatialEnabled: false, spatialAmount: 0 });
assert.ok(sandbox.eqHeadroomGain.has(sandbox.compressor));
assert.ok(!sandbox.eqHeadroomGain.has(sandbox.bassEnhancerMixGain));
assert.ok(sandbox.compressorMakeupGain.has(sandbox.abProcessedBoostGain));
assert.ok(!sandbox.compressorMakeupGain.has(sandbox.stereoWidthSplitter));
assert.ok(!sandbox.stereoWidthMerger.has(sandbox.crossfeedSplitter));
assert.ok(!sandbox.crossfeedMerger.has(sandbox.spatialConvolver));

sandbox.deviceTuningType = 'custom';
sandbox.deviceCalibrationProfile = { name: 'fixture' };
sandbox.rebuildOptionalDspRouting({ stereoWidth: 100 });
assert.ok(!sandbox.deviceCalibrationInputNode.has(sandbox.eqHeadroomGain));
assert.ok(sandbox.deviceCalibrationInputNode.has(sandbox.deviceCalibrationPreamp));
assert.ok(sandbox.deviceCalibrationPreamp.has(sandbox.deviceCalibrationFilters[0]));
assert.ok(sandbox.deviceCalibrationFilters.at(-1).has(sandbox.eqHeadroomGain));
sandbox.deviceTuningType = 'neutral';
sandbox.deviceCalibrationProfile = null;
sandbox.rebuildOptionalDspRouting({ stereoWidth: 100 });
assert.ok(sandbox.deviceCalibrationInputNode.has(sandbox.eqHeadroomGain));
assert.ok(!sandbox.deviceCalibrationInputNode.has(sandbox.deviceCalibrationPreamp));
assert.ok(!sandbox.deviceCalibrationFilters.at(-1).has(sandbox.eqHeadroomGain));
console.log('✓ Optional DSP routes disconnect when off; calibration bank connects only for a selected custom profile');
console.log('All optional DSP routing tests passed.');
