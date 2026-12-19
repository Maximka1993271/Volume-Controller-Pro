const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const popupHtml = read('popup.html');
const popupJs = read('popup.js');
const contentJs = read('content.js');
const backgroundJs = read('background.js');
const designCss = read('design-refresh.css');
const popupCss = read('popup.css');

const count = (source, expression) => (source.match(expression) || []).length;
assert.equal(count(popupHtml, /id="mediaNowPlayingCard"/g), 1, 'player track card should appear exactly once');
assert.equal(count(popupHtml, /id="mediaTrackArtwork"/g), 1, 'artwork image should appear exactly once');
assert.equal(count(popupHtml, /id="autoGenreStatusCard"/g), 1, 'genre status should not be duplicated');

const sourceContextStart = popupHtml.indexOf('class="source-context-group"');
const sourceContextEnd = popupHtml.indexOf('</div>', sourceContextStart);
const sourceContextMarkup = popupHtml.slice(sourceContextStart, sourceContextEnd);
assert.equal(sourceContextMarkup.includes('id="autoGenreStatusCard"'), false, 'genre/profile status must be removed from the top source-context block');

const mediaBodyStart = popupHtml.indexOf('id="mediaControlsBody"');
const nowPlayingPosition = popupHtml.indexOf('id="mediaNowPlayingCard"', mediaBodyStart);
const genrePosition = popupHtml.indexOf('id="autoGenreStatusCard"', mediaBodyStart);
const transportPosition = popupHtml.indexOf('class="media-transport-row"', mediaBodyStart);
assert.ok(mediaBodyStart >= 0 && nowPlayingPosition > mediaBodyStart, 'track card must be inside the media player');
assert.ok(genrePosition > nowPlayingPosition && genrePosition < transportPosition, 'genre/profile status must be inside the track card above transport controls');

for (const platform of ['youtube', 'spotify', 'soundcloud', 'tiktok', 'twitch', 'kick']) {
  assert.ok(contentJs.includes(`${platform}: [`), `artwork selectors must cover ${platform}`);
}
assert.ok(contentJs.includes("parsed.protocol !== 'https:'"), 'content script must reject non-HTTPS artwork URLs');
assert.ok(contentJs.includes('artworkUrl: getPageArtworkUrl'), 'track snapshots must include detected artwork');
assert.ok(contentJs.includes('const key = `${snapshot.trackId}\\n${snapshot.title}\\n${artworkUrl}'), 'artwork changes must refresh track metadata');
assert.ok(backgroundJs.includes('function normalizePageArtworkUrl'), 'background must independently validate artwork URLs');
assert.ok(backgroundJs.includes("chrome.storage.session.set({ mediaTrackMetadata:"), 'background must persist current track metadata for popup reopen');
assert.ok(backgroundJs.includes('artworkUrl: safeArtworkUrl'), 'background must forward validated artwork to popup');
assert.ok(popupJs.includes('function acceptMediaTrackMetadata'), 'popup must accept current track metadata');
assert.ok(popupJs.includes("changes.mediaTrackMetadata"), 'popup must respond to live track metadata updates');
assert.ok(popupJs.includes("'mediaTrackMetadata'"), 'popup must restore current track metadata when reopened');
assert.ok(designCss.includes('.media-now-playing-artwork'), 'album artwork needs player-specific styling');
assert.ok(designCss.includes('.media-now-playing-card .auto-genre-status-copy small'), 'genre details need player-scoped responsive wrapping');
assert.ok(designCss.includes('white-space: normal !important'), 'long genre descriptions must wrap inside the player');
assert.ok(designCss.includes('grid-template-columns: minmax(56px, 76px) minmax(0, 1fr)'), 'player card grid must allow its text column to shrink');
assert.match(popupCss, /#autoGenreStatusDescription\s*\{[^}]*white-space:\s*normal\s*!important/s, 'legacy genre description rule must allow line wrapping');
assert.ok(popupJs.includes("autoGenreStatusTitle.removeAttribute('title')"), 'genre heading should not create a native overflow tooltip');
const manifest = JSON.parse(read('manifest.json'));
assert.match(manifest.content_security_policy.extension_pages, /img-src[^;]*https:/, 'extension CSP must permit HTTPS album-art images');
assert.match(popupHtml, /referrerpolicy="no-referrer"/, 'cover requests should not send a referrer');

for (const language of ['ru', 'en', 'uk']) {
  const strings = JSON.parse(read(`lang/${language}.json`));
  for (const key of ['mediaNowPlayingLabel', 'mediaArtworkUnavailable', 'mediaArtworkAlt', 'mediaTrackUnavailable']) {
    assert.equal(typeof strings[key], 'string', `${language} translation missing ${key}`);
  }
}

console.log('Media artwork UI tests passed.');
