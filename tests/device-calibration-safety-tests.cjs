'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
require(path.join(root, 'shared/device-calibration.js'));
const VCPDeviceCalibration = globalThis.VCPDeviceCalibration;

const profile = VCPDeviceCalibration.parse([
  'Preamp: -2 dB',
  'Filter 1: ON PK Fc 60 Hz Gain +6 dB Q 1',
  'Filter 2: ON PK Fc 100 Hz Gain +4 dB Q 4',
  'Filter 3: ON PK Fc 1000 Hz Gain -8 dB Q 5',
  'Filter 4: ON LSC Fc 45 Hz Gain +2 dB Q 0.7'
].join('\n'));

assert.equal(profile.filters.length, 3, 'valid broad filters and narrow cuts are retained');
assert.equal(profile.filters.find((filter) => filter.frequency === 60).gain, 3, 'positive AutoEQ gain is capped at +3 dB');
assert.ok(!profile.filters.some((filter) => filter.frequency === 100), 'narrow positive filters are skipped');
assert.equal(profile.filters.find((filter) => filter.frequency === 1000).gain, -8, 'negative narrow cuts remain allowed');
assert.deepEqual({ ...profile.importStats }, {
  imported: 3, total: 4, skipped: 1, limitedBoosts: 1, skippedNarrowBoosts: 1
});
console.log('✓ AutoEQ caps positive correction at +3 dB, skips narrow positive boosts and preserves narrow cuts');
console.log('All device calibration safety tests passed.');
