const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

const content = read('content.js');
const background = read('background.js');
const popup = read('popup.js');
const manifestText = read('manifest.json');
const helperSource = read('shared/youtube-watch-history.js');
const helperSandbox = { URL, Date };
vm.runInNewContext(helperSource, helperSandbox, { filename: 'youtube-watch-history.js' });
const historyApi = helperSandbox.VCPYouTubeWatchHistory;

assert.match(manifestText, /webNavigation/, 'manifest must request browser navigation events for reliable YouTube SPA history');
assert.match(background, /chrome\.webNavigation\.onCommitted\.addListener\(handleYouTubeBrowserNavigation/,
  'full document YouTube navigations must be captured by the browser event API');
assert.match(background, /chrome\.webNavigation\.onHistoryStateUpdated\.addListener\(handleYouTubeBrowserNavigation/,
  'YouTube SPA history.pushState transitions must be captured by the browser event API');
assert.match(background, /recordYouTubeWatchHistoryFromNavigation\(details\)/,
  'browser navigation event must be persisted even if the content script event is missed');
assert.match(background, /Use the URL supplied by webNavigation, not tabs\.get\(\)\.url/,
  'history must use the navigation event URL instead of a possibly stale tab URL');
assert.match(background, /function withYouTubeWatchHistoryLock\(tabId, operation\)/,
  'history writes and Previous navigation must be serialized per tab');
assert.match(background, /async function seedYouTubeWatchHistoryForTab\(tabId\)/,
  'the popup must be able to seed its explicitly selected YouTube tab');
assert.match(background, /message\.type === 'SEED_YOUTUBE_WATCH_HISTORY'/,
  'the popup seed request must be accepted only through the trusted popup router');
assert.match(popup, /type: 'SEED_YOUTUBE_WATCH_HISTORY', tabId: currentTabId/,
  'opening the popup on an existing YouTube video must seed its ID before the next transition');
assert.doesNotMatch(background, /seedOpenYouTubeTabHistories|chrome\.tabs\.onActivated\.addListener/,
  'history seeding must not depend on broad tab URL access');

const publishStart = content.indexOf('function publishTrackSnapshot(force = false) {');
const publishEnd = content.indexOf('\n  // EN: Starts watching media metadata', publishStart);
assert.ok(publishStart >= 0 && publishEnd > publishStart, 'track snapshot publisher must exist');
const publisher = content.slice(publishStart, publishEnd);
assert.match(publisher, /Promise\.resolve\(pending\)\.then\(\(response\)\s*=>/,
  'content script must await an explicit background acknowledgement');
assert.match(publisher, /response\.success === true && response\.trackId === snapshot\.trackId/,
  'a snapshot is accepted only when the background acknowledges the same video');
assert.ok(publisher.indexOf('lastTrackSnapshotKey = key') > publisher.indexOf('Promise.resolve(pending).then'),
  'lastTrackSnapshotKey must be updated only after acknowledgement');
assert.match(publisher, /scheduleTrackSnapshotRetry\(/,
  'transient failures and stale SPA URLs must retry delivery');
assert.match(publisher, /trackSnapshotPublishInFlight/,
  'duplicate messages must be serialized');
assert.match(publisher, /if \(!trackWatcherActive\)[\s\S]*?return;/,
  'stopped watcher must not publish stale in-flight snapshots');

const messageStart = background.indexOf("if (message.type === 'MEDIA_TRACK_CHANGED') {");
const messageEnd = background.indexOf('\n  // Only the extension popup may issue commands.', messageStart);
assert.ok(messageStart >= 0 && messageEnd > messageStart, 'MEDIA_TRACK_CHANGED handler must exist');
const handler = background.slice(messageStart, messageEnd);
assert.match(handler, /return \{ success: false, retry: true, retryAfterMs: 450, reason: 'stale-spa-url' \}/,
  'URL race must explicitly request content-script retry');
assert.match(handler, /task\.then\([\s\S]*?sendResponse\(result\)/,
  'background must acknowledge completion to content script');
assert.match(handler, /return true;\s*\}/,
  'message channel must remain open until background finishes recording');
assert.match(handler, /return \{ success: true, trackId: message\.trackId, recorded: message\.platform === 'youtube' \}/,
  'success acknowledgement must identify the persisted track');
assert.match(content, /if \(!title\) title = 'YouTube video';/,
  'a transiently missing YouTube title must not prevent recording a valid video ID');
assert.match(background, /recordYouTubeWatchHistory\(tabId, message\.trackId, safeTitle, capturedTab\.url\)/,
  'watch history must be persisted against the validated current tab URL');



// Exercise the browser navigation fallback as a real ordered A -> B history feed.
const lockFnStart = background.indexOf('function withYouTubeWatchHistoryLock(tabId, operation) {');
const lockFnEnd = background.indexOf('\nasync function recordYouTubeWatchHistory', lockFnStart);
assert.ok(lockFnStart >= 0 && lockFnEnd > lockFnStart, 'per-tab history lock must be extractable');
const lockFunctionSource = background.slice(lockFnStart, lockFnEnd);
const suppressionStart = background.indexOf('const youtubeWatchHistoryIgnoreUntil = new Map();');
const suppressionEnd = background.indexOf('\nfunction youtubeWatchHistoryStorageKey', suppressionStart);
assert.ok(suppressionStart >= 0 && suppressionEnd > suppressionStart, 'per-tab navigation suppression must be extractable');
const suppressionSource = background.slice(suppressionStart, suppressionEnd);
const unlockedFnStart = background.indexOf('async function recordYouTubeWatchHistoryUnlocked(tabId, trackId, title, pageUrl) {');
const unlockedFnEnd = background.indexOf('\nasync function recordYouTubeWatchHistory(', unlockedFnStart);
assert.ok(unlockedFnStart >= 0 && unlockedFnEnd > unlockedFnStart, 'unlocked history writer must exist');
const unlockedFunctionSource = background.slice(unlockedFnStart, unlockedFnEnd);
const recordFnStart = background.indexOf('async function recordYouTubeWatchHistory(tabId, trackId, title, pageUrl) {');
const recordFnEnd = background.indexOf('\n// Browser-level navigation is authoritative', recordFnStart);
assert.ok(recordFnStart >= 0 && recordFnEnd > recordFnStart, 'history storage function must exist');
const recordFunctionSource = background.slice(recordFnStart, recordFnEnd);
const navFnStart = background.indexOf('async function recordYouTubeWatchHistoryFromNavigation(details) {');
const navFnEnd = background.indexOf('\nfunction handleYouTubeBrowserNavigation', navFnStart);
assert.ok(navFnStart >= 0 && navFnEnd > navFnStart, 'browser navigation recorder must be extractable');
assert.doesNotMatch(background.slice(navFnStart, navFnEnd), /currentCapturedTabId|reconcileCapturedTabState|enqueueCaptureTask/,
  'YouTube browser history must not be dropped while audio capture state is inactive or reconciling');
const navFunctionSource = background.slice(navFnStart, navFnEnd);
const seedFnStart = background.indexOf('async function seedYouTubeWatchHistoryForTab(tabId) {');
const seedFnEnd = background.indexOf('\nfunction handleYouTubeBrowserNavigation', seedFnStart);
assert.ok(seedFnStart >= 0 && seedFnEnd > seedFnStart, 'active-tab seeder must be extractable');
const seedFunctionSource = background.slice(seedFnStart, seedFnEnd);
const navStart2 = background.indexOf('async function navigateToPreviousWatchedYouTubeVideo(tab) {');
const navEnd2 = background.indexOf('\n}\n\nfunction normalizePageArtworkUrl', navStart2);
assert.ok(navStart2 >= 0 && navEnd2 > navStart2, 'Previous navigation function must be extractable');
const browserHistoryStart = background.indexOf('async function readYouTubeNavigationHistory(tabId, expectedCurrentVideoId) {');
assert.ok(browserHistoryStart >= 0 && browserHistoryStart < navStart2, 'Navigation API recovery helper must exist before Previous handler');
const browserHistorySource = background.slice(browserHistoryStart, navStart2);
const previousFunctionSource = background.slice(navStart2, navEnd2 + 2);
const sessionStore = {};
let requestedNavigation = null;
let reconcileCalled = false;
let metadataReadCount = 0;
const navigationSandbox = {
  URL, Date, Set, Object, Array, String, Number, Math, RegExp, Map, Promise, setTimeout,
  VCPYouTubeWatchHistory: historyApi,
  youtubeWatchHistoryQueues: new Map(),
  getTrackIdFromUrl(url) {
    const parsed = new URL(url);
    const id = parsed.searchParams.get('v') || (parsed.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/i) || [])[1] || '';
    return id ? `youtube:${id}` : '';
  },
  youtubeWatchHistoryStorageKey(tabId) { return `vcpYouTubeWatchHistory:${tabId}`; },
  errorMessage(error) { return String(error && error.message || error); },
  // These throw if called: navigation history must not depend on audio capture.
  async reconcileCapturedTabState() { reconcileCalled = true; throw new Error('capture reconciliation must not be required'); },
  enqueueCaptureTask() { throw new Error('capture queue must not be required'); },
  chrome: {
    storage: { session: {
      async get(key) {
        if (key === 'mediaTrackMetadata') {
          metadataReadCount += 1;
          const delay = metadataReadCount === 1 ? 25 : 0;
          await new Promise((resolve) => setTimeout(resolve, delay));
          return { mediaTrackMetadata: null };
        }
        return { [key]: sessionStore[key] ?? null };
      },
      async set(value) { Object.assign(sessionStore, value); },
      async remove(key) { delete sessionStore[key]; }
    } },
    tabs: {
      async update(tabId, properties) { requestedNavigation = { tabId, ...properties }; return { id: tabId, ...properties }; },
      async get(tabId) { return { id: tabId, url: 'https://www.youtube.com/watch?v=videoAA001', title: 'Video A' }; }
    }
  }
};
vm.runInNewContext(`${suppressionSource}\n${lockFunctionSource}\n${unlockedFunctionSource}\n${recordFunctionSource}\n${navFunctionSource}\n${seedFunctionSource}\n${browserHistorySource}\n${previousFunctionSource}\nglobalThis.__recordNavigation = recordYouTubeWatchHistoryFromNavigation;\nglobalThis.__navigatePrevious = navigateToPreviousWatchedYouTubeVideo;`, navigationSandbox,
  { filename: 'youtube-web-navigation-history.js' });
(async () => {
  const base = { tabId: 77, frameId: 0, transitionType: 'link' };
  // No audio capture is active and capture reconciliation deliberately throws.
  // Opening the popup on an already-open A video seeds it using the activeTab grant.
  await navigationSandbox.seedYouTubeWatchHistoryForTab(77);
  // Browser-level SPA events record B and C even if audio capture is not running.
  // The first metadata read is deliberately slower; the per-tab queue must still preserve arrival order.
  await Promise.all([
    navigationSandbox.__recordNavigation({ ...base, url: 'https://www.youtube.com/watch?v=videoBB002' }),
    navigationSandbox.__recordNavigation({ ...base, url: 'https://www.youtube.com/watch?v=videoCC003' })
  ]);
  assert.equal(reconcileCalled, false, 'browser history recording must be independent of audio capture');
  const storedHistory = historyApi.normalizeHistory(sessionStore['vcpYouTubeWatchHistory:77']);
  assert.deepEqual(Array.from(storedHistory.entries, (item) => item.videoId), ['videoAA001', 'videoBB002', 'videoCC003']);
  assert.equal(storedHistory.index, 2);
  const previous = await navigationSandbox.__navigatePrevious({ id: 77, url: 'https://www.youtube.com/watch?v=videoCC003' });
  assert.equal(previous.success, true);
  assert.equal(requestedNavigation.tabId, 77);
  assert.equal(requestedNavigation.url, 'https://www.youtube.com/watch?v=videoBB002');
  assert.equal(historyApi.normalizeHistory(sessionStore['vcpYouTubeWatchHistory:77']).index, 1);
  const previousAgain = await navigationSandbox.__navigatePrevious({ id: 77, url: 'https://www.youtube.com/watch?v=videoBB002' });
  assert.equal(previousAgain.success, true);
  assert.equal(requestedNavigation.url, 'https://www.youtube.com/watch?v=videoAA001');
  assert.equal(historyApi.normalizeHistory(sessionStore['vcpYouTubeWatchHistory:77']).index, 0);
  const ignoredMusic = await navigationSandbox.__recordNavigation({ ...base, url: 'https://music.youtube.com/watch?v=videoCC003' });
  assert.equal(ignoredMusic.reason, 'not-regular-youtube');
  const ignoredChildFrame = await navigationSandbox.__recordNavigation({ ...base, frameId: 5, url: 'https://www.youtube.com/watch?v=videoDD004' });
  assert.equal(ignoredChildFrame.reason, 'invalid-navigation-event');
  console.log('Capture-independent browser YouTube history and real Previous tab navigation passed (A -> B -> Previous -> A).');
})().catch((error) => { console.error(error); process.exitCode = 1; });

console.log('YouTube watch-history delivery tests passed.');
