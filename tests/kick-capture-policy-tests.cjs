'use strict';

const assert = require('node:assert/strict');
require('../shared/site-policy.js');

const policy = globalThis.VCPSitePolicy;
assert.ok(policy, 'shared site policy must load');

const acceptedKickUrls = [
  'https://kick.com/',
  'https://www.kick.com/',
  'https://kick.com/browse',
  'https://kick.com/browse/categories',
  'https://kick.com/following',
  'https://kick.com/category/just-chatting',
  'https://kick.com/my-channel',
  'https://kick.com/my_channel',
  'https://kick.com/my-channel/videos',
  'https://kick.com/my-channel/clips',
  'https://kick.com/video/abc123',
  `https://kick.com/${'a'.repeat(48)}`
];
for (const url of acceptedKickUrls) {
  assert.equal(policy.isSupportedCaptureUrl(url), true, `Kick content route should be supported: ${url}`);
  assert.equal(policy.shouldStopCaptureForNavigation(url), false, `Kick content navigation must not stop capture: ${url}`);
}

const rejectedUrls = [
  'http://kick.com/my-channel',
  'https://kick.com.evil.example/my-channel',
  'https://evil-kick.com/my-channel',
  'https://user:pass@kick.com/my-channel',
  'https://kick.com:444/my-channel',
  'https://kick.com/login',
  'https://kick.com/signup',
  'https://kick.com/settings',
  'https://kick.com/terms',
  'https://kick.com/privacy'
];
for (const url of rejectedUrls) {
  assert.equal(policy.isSupportedCaptureUrl(url), false, `Unsafe/non-player route must stay unsupported: ${url}`);
}

// Regression guard: this patch is deliberately Kick-only. YouTube/TikTok policy
// remains at the same supported/rejected boundaries as the existing build.
assert.equal(policy.isSupportedCaptureUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
assert.equal(policy.isSupportedCaptureUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'), true);
assert.equal(policy.isSupportedCaptureUrl('https://www.youtube.com/'), false);
assert.equal(policy.isSupportedCaptureUrl('https://www.tiktok.com/@creator/video/1234567890123456789'), true);
assert.equal(policy.isSupportedCaptureUrl('https://www.tiktok.com/login'), false);

console.log(`Kick capture policy tests passed (${acceptedKickUrls.length} accepted, ${rejectedUrls.length} rejected, YouTube/TikTok guards unchanged).`);
