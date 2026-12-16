'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
require(path.join(root, 'shared/eq-headroom.js'));
const helper = globalThis.VCPEqHeadroom;
const stack = [
  { type: 'lowshelf', frequency: 95, q: 0.707, gain: 5 },
  { type: 'peaking', frequency: 75, q: 1.15, gain: 3.5 },
  { type: 'peaking', frequency: 140, q: 0.9, gain: 2 }
];
const before = helper.estimateRegionPeakBoostDb(stack, 48000, 50, 150, 192);
const scale = helper.limitRegionBoostScale(stack, 48000, 50, 150, 5);
const limited = stack.map((filter) => ({ ...filter, gain: filter.gain * scale }));
const after = helper.estimateRegionPeakBoostDb(limited, 48000, 50, 150, 192);
assert.ok(before > 5, `fixture must exceed 5 dB before limiting, got ${before}`);
assert.ok(scale > 0 && scale < 1, `expected reduction scale between 0 and 1, got ${scale}`);
assert.ok(after <= 5.01, `50–150 Hz correction must be capped at +5 dB, got ${after}`);
assert.equal(helper.limitRegionBoostScale([], 48000, 50, 150, 5), 1, 'empty profile remains unchanged');
console.log(`✓ Bass correction stack reduced from ${before.toFixed(2)} dB to ${after.toFixed(2)} dB in 50–150 Hz (scale ${scale.toFixed(3)})`);
console.log('All EQ headroom region tests passed.');
