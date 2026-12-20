const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const background = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
const navStart = background.indexOf('const navigateTikTokFeed = async (direction) => {');
const navEnd = background.indexOf("\n\n\n      // SoundCloud's web app", navStart);
assert.ok(navStart >= 0 && navEnd > navStart, 'TikTok navigation adapter must be present');
const navSource = background.slice(navStart, navEnd);

// Current TikTok cinema/player and legacy feed layouts expose different native
// controls. Keep stable data-e2e selectors and accessible button labels.
assert.match(navSource, /\[data-e2e="feed-navigation-next"\]/);
assert.match(navSource, /\[data-e2e="feed-navigation-prev"\]/);
assert.match(navSource, /button\[aria-label="Next video"\]/);
assert.match(navSource, /button\[aria-label="Previous video"\]/);
assert.match(navSource, /\[data-e2e="arrow-right"\]/);
assert.match(navSource, /\[data-e2e="arrow-left"\]/);

// A DOM scroll call can return without changing TikTok's active item. The old
// flow treated `moved: true` as final and skipped the keyboard route. Verify the
// focused keyboard fallback is now executed after both scroll attempts.
const firstScrollAttempt = navSource.indexOf('const scrollResult = scrollTikTokFeed(navigationDirection);');
const keyboardFallback = navSource.indexOf('const keyboardNavigationSent = dispatchTikTokNavigationKey(navigationDirection);');
const finalFailure = navSource.indexOf("error: shuffledCandidate\n            ? 'TikTok could not open");
assert.ok(firstScrollAttempt >= 0 && keyboardFallback > firstScrollAttempt,
  'keyboard fallback must run after a scroll attempt that failed to navigate');
assert.ok(finalFailure > keyboardFallback,
  'navigation failure must only be returned after the keyboard fallback is checked');
assert.match(navSource, /navigationMethod: 'focused-keyboard-fallback'/);

// Run the actual focus/keyboard helper against a minimal DOM stand-in. This
// verifies it focuses the current card and emits the direction-specific keys.
const helperStart = navSource.indexOf('const dispatchTikTokNavigationKey = (keyDirection) => {');
const helperEnd = navSource.indexOf('\n\n        // Shuffle mode first chooses', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'focused keyboard helper must be extractable');
const helperSource = navSource.slice(helperStart, helperEnd);
const emitted = [];
const attributes = new Map();
const fakeDocument = { body: {}, activeElement: null };
const focusTarget = {
  tagName: 'DIV',
  hasAttribute(name) { return attributes.has(name); },
  setAttribute(name, value) { attributes.set(name, value); },
  removeAttribute(name) { attributes.delete(name); },
  focus() { fakeDocument.activeElement = this; },
  dispatchEvent(event) { emitted.push(event); return true; }
};
class FakeKeyboardEvent {
  constructor(type, options) { this.type = type; Object.assign(this, options); }
}
const context = vm.createContext({
  document: fakeDocument,
  focusTarget,
  addedTabIndex: false,
  KeyboardEvent: FakeKeyboardEvent,
  Boolean,
  String
});
vm.runInContext(`${helperSource}\n;globalThis.invokeFallback = dispatchTikTokNavigationKey;`, context);
assert.equal(context.invokeFallback('next'), true);
assert.equal(fakeDocument.activeElement, focusTarget, 'active video card must receive focus');
assert.equal(attributes.get('tabindex'), '-1', 'non-focusable video cards must receive temporary tabindex');
assert.deepEqual(emitted.map((event) => [event.type, event.key, event.keyCode]), [
  ['keydown', 'ArrowDown', 40],
  ['keyup', 'ArrowDown', 40]
]);
emitted.length = 0;
assert.equal(context.invokeFallback('prev'), true);
assert.deepEqual(emitted.map((event) => [event.type, event.key, event.keyCode]), [
  ['keydown', 'ArrowUp', 38],
  ['keyup', 'ArrowUp', 38]
]);

// The TikTok adapter change must stay isolated from YouTube's separate history.
assert.match(background, /navigateToPreviousWatchedYouTubeVideo\(tab\)/);
assert.match(background, /async function navigateToPreviousWatchedYouTubeVideo\(tab\)/);
console.log('TikTok feed navigation reliability tests: 12 assertions passed');
