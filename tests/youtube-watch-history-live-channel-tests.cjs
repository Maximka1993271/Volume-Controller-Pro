const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const background = read('background.js');
const content = read('content.js');
const helperSource = read('shared/youtube-watch-history.js');
const helperSandbox = { URL, Date };
vm.runInNewContext(helperSource, helperSandbox, { filename: 'youtube-watch-history.js' });
const historyApi = helperSandbox.VCPYouTubeWatchHistory;

assert.match(content, /type: 'YT_VIDEO_SEEN'/, 'content script must publish a dedicated YouTube video visit message');
assert.match(content, /publishYouTubeHistoryVisit\(\);[\s\S]*scheduleYouTubeHistoryPoll\(\)/,
  'content script must seed the current video and poll for missed SPA URL changes');
assert.match(content, /yt-navigate-finish/);
assert.match(content, /yt-page-data-updated/);
assert.match(content, /popstate/);
assert.match(background, /message\.type === 'YT_VIDEO_SEEN'/,
  'background must handle video visits independently of MEDIA_TRACK_CHANGED');
assert.match(background, /chrome\.tabs\.onUpdated\.addListener\(\(tabId, changeInfo, tab\) => \{[\s\S]*?recordYouTubeWatchHistory\(tabId, trackId/,
  'tabs.onUpdated must provide a fallback for full navigations');

function extract(source, startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, `Could not extract ${startText}`);
  return source.slice(start, end);
}
const suppressionSource = extract(background,
  'const youtubeWatchHistoryIgnoreUntil = new Map();',
  '\nfunction youtubeWatchHistoryStorageKey');
const lockSource = extract(background,
  'function withYouTubeWatchHistoryLock(tabId, operation) {',
  '\nasync function recordYouTubeWatchHistoryUnlocked');
const unlockedSource = extract(background,
  'async function recordYouTubeWatchHistoryUnlocked(tabId, trackId, title, pageUrl) {',
  '\nasync function recordYouTubeWatchHistory(');
const recordSource = extract(background,
  'async function recordYouTubeWatchHistory(tabId, trackId, title, pageUrl) {',
  '\n// Record a YouTube visit from the isolated content script.');
const contentRecordSource = extract(background,
  'async function recordYouTubeVideoSeenFromContent(message, sender) {',
  '\n// Browser-level navigation is authoritative');
const previousStart = background.indexOf('async function navigateToPreviousWatchedYouTubeVideo(tab) {');
const browserHistoryStart = background.indexOf('async function readYouTubeNavigationHistory(tabId, expectedCurrentVideoId) {');
assert.ok(browserHistoryStart >= 0 && browserHistoryStart < previousStart, 'Navigation API recovery helper must be defined before Previous handler');
const browserHistorySource = background.slice(browserHistoryStart, previousStart);
const previousSource = extract(background,
  'async function navigateToPreviousWatchedYouTubeVideo(tab) {',
  '\nfunction normalizePageArtworkUrl');

const store = {};
let requestedNavigation = null;
const sandbox = {
  URL, Date, Set, Object, Array, String, Number, Math, RegExp, Map, Promise,
  VCPYouTubeWatchHistory: historyApi,
  youtubeWatchHistoryQueues: new Map(),
  youtubeWatchHistoryStorageKey(tabId) { return `vcpYouTubeWatchHistory:${tabId}`; },
  getTrackIdFromUrl(rawUrl) {
    const parsed = new URL(rawUrl);
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(parsed.hostname)) return '';
    const id = parsed.searchParams.get('v') || (parsed.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/i) || [])[1] || '';
    return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? `youtube:${id}` : '';
  },
  errorMessage(error) { return String(error && error.message || error); },
  chrome: {
    runtime: { id: 'extension-id' },
    storage: { session: {
      async get(key) { return { [key]: store[key] ?? null }; },
      async set(values) { Object.assign(store, values); },
      async remove(key) { delete store[key]; }
    } },
    tabs: {
      async update(tabId, properties) {
        requestedNavigation = { tabId, ...properties };
        return { id: tabId, ...properties };
      }
    }
  }
};
vm.runInNewContext(`${suppressionSource}\n${lockSource}\n${unlockedSource}\n${recordSource}\n${contentRecordSource}\n${browserHistorySource}\n${previousSource}\n` +
  `globalThis.__recordSeen = recordYouTubeVideoSeenFromContent;\n` +
  `globalThis.__previous = navigateToPreviousWatchedYouTubeVideo;`, sandbox,
  { filename: 'youtube-watch-history-live-channel.js' });

(async () => {
  const tabId = 912;
  const trustedSender = (url) => ({
    id: 'extension-id', tab: { id: tabId }, frameId: 0, url
  });

  let response = await sandbox.__recordSeen(
    { type: 'YT_VIDEO_SEEN', url: 'https://www.youtube.com/watch?v=videoAA001&t=12s', title: 'Video A - YouTube' },
    trustedSender('https://www.youtube.com/watch?v=videoAA001')
  );
  assert.equal(response.success, true);
  assert.equal(response.videoId, 'videoAA001');

  // Record B through the independent message path while metadata/audio capture is irrelevant.
  response = await sandbox.__recordSeen(
    { type: 'YT_VIDEO_SEEN', url: 'https://www.youtube.com/watch?v=videoBB002&list=PL123', title: 'Video B - YouTube' },
    trustedSender('https://www.youtube.com/watch?v=videoAA001')
  );
  assert.equal(response.success, true);
  assert.equal(response.videoId, 'videoBB002');

  let stored = historyApi.normalizeHistory(store[`vcpYouTubeWatchHistory:${tabId}`]);
  assert.deepEqual(Array.from(stored.entries, (item) => item.videoId), ['videoAA001', 'videoBB002']);
  assert.equal(stored.index, 1);

  const previous = await sandbox.__previous({ id: tabId, url: 'https://www.youtube.com/watch?v=videoBB002' });
  assert.equal(previous.success, true);
  assert.equal(previous.videoId, 'videoAA001');
  assert.equal(requestedNavigation.tabId, tabId);
  assert.equal(requestedNavigation.url, 'https://www.youtube.com/watch?v=videoAA001');

  // A browser/content report caused by the programmatic return is acknowledged but ignored.
  response = await sandbox.__recordSeen(
    { type: 'YT_VIDEO_SEEN', url: 'https://www.youtube.com/watch?v=videoAA001', title: 'Video A' },
    trustedSender('https://www.youtube.com/watch?v=videoAA001')
  );
  assert.equal(response.success, true);
  assert.equal(historyApi.normalizeHistory(store[`vcpYouTubeWatchHistory:${tabId}`]).entries.length, 2);

  // Duplicate reports from webNavigation, tabs.onUpdated and content.js must not add duplicate history rows.
  await sandbox.__recordSeen(
    { type: 'YT_VIDEO_SEEN', url: 'https://www.youtube.com/watch?v=videoAA001', title: 'Video A' },
    trustedSender('https://www.youtube.com/watch?v=videoAA001')
  );
  stored = historyApi.normalizeHistory(store[`vcpYouTubeWatchHistory:${tabId}`]);
  assert.equal(stored.entries.length, 2);

  const untrusted = await sandbox.__recordSeen(
    { type: 'YT_VIDEO_SEEN', url: 'https://www.youtube.com/watch?v=videoCC003', title: 'X' },
    { id: 'attacker', tab: { id: tabId }, frameId: 0, url: 'https://www.youtube.com/watch?v=videoCC003' }
  );
  assert.equal(untrusted.success, false);

  const invalidHost = await sandbox.__recordSeen(
    { type: 'YT_VIDEO_SEEN', url: 'https://youtube.com.attacker.example/watch?v=videoCC003', title: 'X' },
    trustedSender('https://www.youtube.com/watch?v=videoBB002')
  );
  assert.equal(invalidHost.success, false);

  console.log('Dedicated YT_VIDEO_SEEN channel records A/B and existing Previous button navigates B -> A without duplicate rows.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
