'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./test-helpers.cjs');

const source = readProjectFile('offscreen.js');
const levelConstantsStart = source.indexOf('const AB_LEVEL_MATCH_LIMIT_DB =');
const levelConstantsEnd = source.indexOf('let voiceBodyFilter = null;', levelConstantsStart);
const levelHelperStart = source.indexOf('function calculateAbLevelMatchTargetDb(');
const levelHelperEnd = source.indexOf('function calculateBufferRmsDb(', levelHelperStart);
assert.ok(levelConstantsStart >= 0 && levelConstantsEnd > levelConstantsStart, 'A/B constants and boost normalizer must remain available');
assert.ok(levelHelperStart >= 0 && levelHelperEnd > levelHelperStart, 'A/B level-match calculation must remain available');

const sandbox = vm.createContext({ Math, Number });
vm.runInContext(source.slice(levelConstantsStart, levelConstantsEnd), sandbox, { filename: 'offscreen.js#ab-level-constants' });
vm.runInContext(source.slice(levelHelperStart, levelHelperEnd), sandbox, { filename: 'offscreen.js#ab-level-helper' });
const calculate = vm.runInContext('calculateAbLevelMatchTargetDb', sandbox);
const normalizeBoost = vm.runInContext('normalizeProcessedOutputBoostDb', sandbox);

assert.equal(normalizeBoost(-5), 0, 'manual boost cannot be negative');
assert.equal(normalizeBoost(18.26), 18, 'manual boost cannot exceed the graph ceiling');
assert.equal(calculate(Number.NaN, -20, 0), null, 'invalid reference measurement must be ignored');
assert.equal(calculate(-80, -30, 0), null, 'silence below the analysis gate must be ignored');
assert.equal(calculate(-20, -20, 0), 0, 'equal A/B loudness must not add correction');
assert.equal(calculate(-10, -30, 0), 9, 'automatic matching boost must stay within its 9 dB limit');
assert.equal(calculate(-10, -30, 15), 3, 'automatic boost must respect remaining manual headroom');
assert.equal(calculate(-10, 20, 0), -18, 'A/B matching attenuation must stay within its safety bound');

const routeStart = source.indexOf('function applyLimiterRouting() {');
const routeEnd = source.indexOf('\nfunction ', routeStart + 1);
assert.ok(routeStart >= 0 && routeEnd > routeStart, 'the final limiter route builder must exist');
const route = source.slice(routeStart, routeEnd);
const requiredEdges = [
  'finalProtectionNode.connect(safetyCeilingPreGain)',
  'finalProtectionNode.connect(truePeakLimiterNode)',
  'finalProtectionNode.connect(nightModeAttenuationGain)',
  'finalProtectionNode.connect(outputProtectionAnalyserNode)',
  'outputProtectionAnalyserNode.connect(audioContext.destination)'
];
let previousIndex = -1;
for (const edge of requiredEdges) {
  const index = route.indexOf(edge);
  assert.ok(index > previousIndex, `protection routing must preserve this order: ${edge}`);
  previousIndex = index;
}

console.log('PASS audio-path: A/B matching bounds, silence gating, boost headroom, and final protection route order');
