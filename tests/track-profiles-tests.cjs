'use strict';

const assert = require('node:assert/strict');
const { loadScripts } = require('./test-helpers.cjs');

const sandbox = loadScripts(['shared/parametric-eq.js', 'shared/track-profiles.js']);
const api = sandbox.VCPTrackProfiles;
assert.ok(api, 'track profile API must be exposed');

const now = Date.now();
const settings = api.normalizeAudioSettings({});
assert.ok(settings, 'default audio settings should normalize');
const raw = {
  trackId: 'youtube:video_123',
  title: 'Demo track',
  platform: 'youtube',
  settings,
  createdAt: now - 1000,
  updatedAt: now - 1000
};

const normalized = api.normalizeProfile(raw);
assert.ok(normalized, 'valid platform-qualified track identity should normalize');
assert.equal(api.normalizeProfile({ ...raw, trackId: 'spotify:video_123' }), null, 'track IDs must match their declared platform');
assert.equal(api.normalizeProfile({ ...raw, platform: 'unsupported' }), null, 'unsupported platforms must be rejected');

const first = api.upsert([], raw, now);
assert.equal(first.saved, true);
assert.equal(first.profiles.length, 1);
const second = api.upsert(first.profiles, { ...raw, title: 'Renamed track' }, now + 1000);
assert.equal(second.profiles.length, 1, 'upsert should replace, not duplicate, a track');
assert.equal(second.profiles[0].title, 'Renamed track');
assert.equal(second.profiles[0].createdAt, first.profiles[0].createdAt, 'updates should preserve original creation time');
assert.equal(api.get(second.profiles, raw.trackId).title, 'Renamed track');
assert.equal(api.remove(second.profiles, raw.trackId).length, 0, 'remove should delete the requested track');

const duplicateStore = api.normalizeStore([
  { ...raw, title: 'Older', updatedAt: now - 500 },
  { ...raw, title: 'Newer', updatedAt: now - 100 }
]);
assert.equal(duplicateStore.length, 1);
assert.equal(duplicateStore[0].title, 'Newer', 'store normalization should keep the latest duplicate');

console.log('PASS track-profiles: validation, deduplication, upsert, and removal');
