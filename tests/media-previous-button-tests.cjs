const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const helperSource = read('shared/youtube-watch-history.js');
const sandbox = { URL, Date };
vm.runInNewContext(helperSource, sandbox, { filename: 'youtube-watch-history.js' });
const historyApi = sandbox.VCPYouTubeWatchHistory;
assert.ok(historyApi, 'YouTube watch history helper must be exported');
const entry = (id, title = id) => historyApi.createEntry(`https://www.youtube.com/watch?v=${id}`, title, `youtube:${id}`);
let history = historyApi.normalizeHistory(null);
history = historyApi.recordVisit(history, entry('videoAA001', 'Video A'));
history = historyApi.recordVisit(history, entry('videoBB002', 'Video B'));
history = historyApi.recordVisit(history, entry('videoCC003', 'Video C'));
assert.equal(history.entries.length, 3);
assert.equal(history.index, 2);
let previous = historyApi.stepPrevious(history, entry('videoCC003', 'Video C'));
assert.equal(previous.success, true);
assert.equal(previous.entry.videoId, 'videoBB002');
previous = historyApi.stepPrevious(previous.history, entry('videoBB002', 'Video B'));
assert.equal(previous.success, true);
assert.equal(previous.entry.videoId, 'videoAA001');
assert.equal(historyApi.stepPrevious(previous.history, entry('videoAA001')).success, false);

// A stale history pointer must not truncate later videos. The currently open
// video can be anywhere in the stack after SPA events arrive out of order.
const stalePointerHistory = {
  version: 1,
  entries: [entry('videoAA001'), entry('videoBB002'), entry('videoCC003')],
  index: 0
};
const stalePointerPrevious = historyApi.stepPrevious(stalePointerHistory, entry('videoCC003'));
assert.equal(stalePointerPrevious.success, true, 'stepPrevious must locate the current video outside the stale pointer position');
assert.equal(stalePointerPrevious.entry.videoId, 'videoBB002', 'Previous must return the item immediately before the actual current video');
assert.deepEqual(Array.from(stalePointerPrevious.history.entries, (item) => item.videoId), ['videoAA001', 'videoBB002', 'videoCC003'],
  're-anchoring must preserve the complete history stack');
assert.equal(stalePointerPrevious.history.index, 1);
assert.equal(historyApi.findEntryIndex(stalePointerHistory.entries, 'videoCC003'), 2);
assert.equal(historyApi.findEntryIndex(stalePointerHistory.entries, ''), -1);

// After going back, a new watch truncates the forward branch.
history = historyApi.recordVisit(historyApi.normalizeHistory(null), entry('videoAA001'));
history = historyApi.recordVisit(history, entry('videoBB002'));
let back = historyApi.stepPrevious(history, entry('videoBB002'));
assert.equal(back.history.index, 0);
back.history = historyApi.recordVisit(back.history, entry('videoAA001'));
back.history = historyApi.recordVisit(back.history, entry('videoDD004'));
assert.deepEqual(Array.from(back.history.entries, (item) => item.videoId), ['videoAA001', 'videoDD004']);
assert.equal(back.history.index, 1);

// Accept standard YouTube videos/Shorts and reject Music/lookalike origins.
assert.equal(historyApi.createEntry('https://youtube.com/watch?v=videoEE005&t=142s&list=PL123', '', 'youtube:videoEE005').videoId, 'videoEE005');
assert.equal(historyApi.createEntry('https://youtube.com/watch?v=videoEE005&t=142s&list=PL123', '', 'youtube:videoEE005').url,
  'https://www.youtube.com/watch?v=videoEE005', 'watch URLs must drop playback/playlist parameters');
assert.equal(historyApi.createEntry('https://www.youtube.com/shorts/videoFF006?si=tracking', '', 'youtube:videoFF006').videoId, 'videoFF006');
assert.equal(historyApi.createEntry('https://www.youtube.com/shorts/videoFF006?si=tracking', '', 'youtube:videoFF006').url,
  'https://www.youtube.com/shorts/videoFF006', 'Shorts URLs must drop tracking parameters');
assert.equal(historyApi.MAX_ENTRIES, 50, 'the per-tab stack must retain up to 50 videos');
let longHistory = historyApi.normalizeHistory(null);
for (let index = 0; index < 55; index += 1) {
  const id = `v${String(index).padStart(8, '0')}`;
  longHistory = historyApi.recordVisit(longHistory, entry(id));
}
assert.equal(longHistory.entries.length, 50, 'history must be bounded to 50 entries');
assert.equal(longHistory.entries[0].videoId, 'v00000005', 'oldest entries must be trimmed first');
assert.equal(historyApi.createEntry('https://music.youtube.com/watch?v=videoGG007', '', 'youtube:videoGG007'), null);
assert.equal(historyApi.createEntry('https://youtube.com.attacker.example/watch?v=videoAA001', '', 'youtube:videoAA001'), null);

const html = read('popup.html');
const popup = read('popup.js');
const css = read('popup.css');
const background = read('background.js');
assert.match(html, /id="mediaPreviousBtn"/);
assert.doesNotMatch(html, /mediaPreviousModeToggle|mediaPreviousModeMenu|mediaPreviousControl/, 'only the existing Previous button may remain');
assert.doesNotMatch(css, /media-previous-mode-menu|media-previous-mode-toggle|media-previous-control/, 'split-button/dropdown CSS must be removed');
assert.match(popup, /mediaPreviousBtn\.addEventListener\('click',\s*\(\)\s*=>\s*\{\s*void runMediaControl\('previous'\);/, 'existing Previous button must call the previous action directly');
assert.doesNotMatch(popup, /mediaPreviousButtonMode|mediaPreviousModeMenu|previousMode:/, 'no action selector or mode payload may remain');
assert.match(popup, /isYouTubeTab[\s\S]*?t\('mediaPreviousWatchedVideo'\)/, 'YouTube button must identify its previous-video behavior');
assert.match(background, /importScripts\([^;]*shared\/youtube-watch-history\.js/);
assert.match(background, /recordYouTubeWatchHistory\(tabId, message\.trackId, safeTitle, capturedTab\.url\)/);
assert.match(background, /recordYouTubeWatchHistory\(tabId, sourceTrackId, sourceTitle, captureTab\.url\)/);
assert.match(background, /await startPageTrackWatcher\(tabId, 'capture-start'\)/);
const content = read('content.js');
assert.match(content, /message\.type === 'START_TRACK_WATCHER'[\s\S]*?startTrackWatcher\(\)/);
assert.match(content, /yt-navigate-finish/);
assert.match(content, /yt-page-data-updated/);
assert.match(background, /navigateToPreviousWatchedYouTubeVideo\(tab\)/);
assert.doesNotMatch(background, /restartCurrentYouTubeVideo|video\.currentTime\s*=\s*0/, 'restart-current-video path must be removed');
assert.match(background, /if \(action === 'previous' && isRegularYouTubeVideo\)\s*\{\s*return navigateToPreviousWatchedYouTubeVideo\(tab\);/);
assert.match(background, /chrome\.tabs\.update\(tab\.id, \{ url: step\.result\.entry\.url \}\)/);
assert.match(background, /async function readYouTubeNavigationHistory\(tabId, expectedCurrentVideoId\)/, 'Previous must be able to recover missed history from the page');
assert.match(background, /world: 'MAIN'[\s\S]*?navigation\.entries\(\)/, 'recovery must read YouTube same-origin navigation entries in the page world');
assert.match(background, /handleMediaControl\(message\.action, message\.tabId, message\.seekTargetTime\)/);
assert.match(background, /youtubeWatchHistoryStorageKey\(tabId\)/);
assert.match(background, /chrome\.storage\.session\.remove\(youtubeWatchHistoryStorageKey\(tabId\)\)/);

for (const lang of ['ru', 'en', 'uk']) {
  const dict = JSON.parse(read(`lang/${lang}.json`));
  for (const key of ['mediaPreviousWatchedVideo', 'mediaPreviousVideoDone', 'mediaErrorPreviousVideoUnavailable', 'mediaErrorPreviousVideoNavigation']) {
    assert.ok(typeof dict[key] === 'string' && dict[key].length, `${lang} missing ${key}`);
  }
  for (const retired of ['mediaPreviousActionLabel', 'mediaPreviousRestartCurrent', 'mediaPreviousModeHint', 'mediaPreviousModeToggle', 'mediaPreviousModeSaved', 'mediaPreviousRestartDone']) {
    assert.equal(Object.hasOwn(dict, retired), false, `${lang} still has retired menu string ${retired}`);
  }
}

const navStart = background.indexOf('async function navigateToPreviousWatchedYouTubeVideo(tab) {');
const navEndMarker = '\n}\n\nfunction normalizePageArtworkUrl';
const navEnd = background.indexOf(navEndMarker, navStart);
assert.ok(navStart >= 0 && navEnd > navStart);
const navFunctionSource = background.slice(navStart, navEnd + 2);
const browserHistoryStart = background.indexOf('async function readYouTubeNavigationHistory(tabId, expectedCurrentVideoId) {');
assert.ok(browserHistoryStart >= 0 && browserHistoryStart < navStart, 'page-navigation history recovery helper must exist before Previous handler');
const browserHistorySource = background.slice(browserHistoryStart, navStart);
const lockStart = background.indexOf('function withYouTubeWatchHistoryLock(tabId, operation) {');
const lockEnd = background.indexOf('\nasync function recordYouTubeWatchHistory', lockStart);
assert.ok(lockStart >= 0 && lockEnd > lockStart, 'history lock must exist');
const lockFunctionSource = background.slice(lockStart, lockEnd);
const suppressionStart = background.indexOf('const youtubeWatchHistoryIgnoreUntil = new Map();');
const suppressionEnd = background.indexOf('\nfunction youtubeWatchHistoryStorageKey', suppressionStart);
assert.ok(suppressionStart >= 0 && suppressionEnd > suppressionStart, 'per-tab navigation suppression must exist');
const suppressionSource = background.slice(suppressionStart, suppressionEnd);
let persistedHistory = { version: 1, entries: [
  { videoId: 'videoAA001', url: 'https://www.youtube.com/watch?v=videoAA001', title: 'Video A', visitedAt: 100 },
  { videoId: 'videoBB002', url: 'https://www.youtube.com/watch?v=videoBB002', title: 'Video B', visitedAt: 200 }
], index: 1 };
let requestedNavigation = null;
let pageNavigationEntries = [];
let pageCurrentVideoId = '';
const backgroundSandbox = {
  URL, Date, Set, Object, Array, String, Number, Math, RegExp,
  VCPYouTubeWatchHistory: historyApi,
  getTrackIdFromUrl(url) { const id = new URL(url).searchParams.get('v') || ''; return id ? `youtube:${id}` : ''; },
  youtubeWatchHistoryQueues: new Map(),
  withYouTubeWatchHistoryLock(tabId, operation) { const previous = this.youtubeWatchHistoryQueues.get(tabId) || Promise.resolve(); const result = previous.catch(() => undefined).then(operation); const settled = result.then(() => undefined, () => undefined); this.youtubeWatchHistoryQueues.set(tabId, settled); return result.finally(() => { if (this.youtubeWatchHistoryQueues.get(tabId) === settled) this.youtubeWatchHistoryQueues.delete(tabId); }); },
  youtubeWatchHistoryStorageKey(tabId) { return `vcpYouTubeWatchHistory:${tabId}`; },
  errorMessage(error) { return String(error && error.message || error); },
  chrome: {
    storage: { session: {
      async get(key) { return { [key]: persistedHistory }; },
      async set(value) { persistedHistory = value[Object.keys(value)[0]]; }
    } },
    scripting: { async executeScript(options) {
      const args = Array.isArray(options.args) ? options.args : [];
      const expectedId = args[0] || '';
      const navigationEntries = pageNavigationEntries.map((item) => ({ url: item.url, key: item.videoId }));
      const currentIndex = navigationEntries.length - 1;
      const result = vm.runInNewContext(`(${options.func.toString()})(...${JSON.stringify(args)})`, {
        URL, location: { href: `https://www.youtube.com/watch?v=${expectedId}` },
        window: { navigation: { entries: () => navigationEntries, currentEntry: { index: currentIndex, key: currentIndex >= 0 ? navigationEntries[currentIndex].key : 'none' } } }
      });
      return [{ result }];
    } },
    tabs: { async update(tabId, properties) { requestedNavigation = { tabId, ...properties }; return { id: tabId, ...properties }; } }
  }
};
vm.runInNewContext(`${suppressionSource}\n${lockFunctionSource}\n${browserHistorySource}\n${navFunctionSource}\nglobalThis.__navigatePrevious = navigateToPreviousWatchedYouTubeVideo; globalThis.__ignoreMap = youtubeWatchHistoryIgnoreUntil;`, backgroundSandbox, { filename: 'background-previous-navigation.js' });
(async () => {
  const result = await backgroundSandbox.__navigatePrevious({ id: 77, url: 'https://www.youtube.com/watch?v=videoBB002' });
  assert.equal(result.success, true);
  assert.equal(requestedNavigation.tabId, 77);
  assert.equal(requestedNavigation.url, 'https://www.youtube.com/watch?v=videoAA001');
  assert.equal(persistedHistory.index, 0);
  assert.equal(backgroundSandbox.__ignoreMap.has(77), true, 'programmatic Previous must suppress immediate duplicate navigation events');

  // Reproduce the reported failure: browser URL is already on C, but an older
  // asynchronous history event left the stored pointer on A. Previous must
  // re-anchor on C and navigate to B without discarding the stack.
  persistedHistory = { version: 1, entries: [
    { videoId: 'videoAA001', url: 'https://www.youtube.com/watch?v=videoAA001', title: 'Video A', visitedAt: 100 },
    { videoId: 'videoBB002', url: 'https://www.youtube.com/watch?v=videoBB002', title: 'Video B', visitedAt: 200 },
    { videoId: 'videoCC003', url: 'https://www.youtube.com/watch?v=videoCC003', title: 'Video C', visitedAt: 300 }
  ], index: 0 };
  requestedNavigation = null;
  const stalePointerResult = await backgroundSandbox.__navigatePrevious({ id: 77, url: 'https://www.youtube.com/watch?v=videoCC003' });
  assert.equal(stalePointerResult.success, true, 'background Previous must recover from a stale stored index');
  assert.equal(requestedNavigation.url, 'https://www.youtube.com/watch?v=videoBB002');
  assert.deepEqual(Array.from(persistedHistory.entries, (item) => item.videoId), ['videoAA001', 'videoBB002', 'videoCC003']);
  assert.equal(persistedHistory.index, 1);

  // Reproduce the user's persistent failure: background history contains only
  // the current item because SPA navigation events were missed. Recover A/B/C
  // from YouTube's same-origin Navigation API and navigate C -> B.
  persistedHistory = { version: 1, entries: [
    { videoId: 'videoCC003', url: 'https://www.youtube.com/watch?v=videoCC003', title: 'Video C', visitedAt: 300 }
  ], index: 0 };
  pageNavigationEntries = [
    { videoId: 'videoAA001', url: 'https://www.youtube.com/watch?v=videoAA001' },
    { videoId: 'videoBB002', url: 'https://www.youtube.com/watch?v=videoBB002' },
    { videoId: 'videoCC003', url: 'https://www.youtube.com/watch?v=videoCC003' }
  ];
  pageCurrentVideoId = 'videoCC003';
  requestedNavigation = null;
  const recoveredResult = await backgroundSandbox.__navigatePrevious({ id: 77, url: 'https://www.youtube.com/watch?v=videoCC003' });
  assert.equal(recoveredResult.success, true, 'Previous must recover when extension storage has only the current video');
  assert.equal(requestedNavigation.url, 'https://www.youtube.com/watch?v=videoBB002', 'recovered navigation must go to the previous same-origin YouTube video');
  assert.deepEqual(Array.from(persistedHistory.entries, (item) => item.videoId), ['videoAA001', 'videoBB002', 'videoCC003']);
  assert.equal(persistedHistory.index, 1);
  console.log('Previous button recovers the missing extension history from YouTube same-origin navigation entries.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
