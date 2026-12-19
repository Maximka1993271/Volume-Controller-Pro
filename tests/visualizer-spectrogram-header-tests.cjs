'use strict';

const assert = require('node:assert/strict');
const { readProjectFile } = require('./test-helpers.cjs');

const html = readProjectFile('popup.html');
const js = readProjectFile('popup.js');
const css = readProjectFile('popup.css');

const visualizerStart = html.indexOf('<section class="visualizer-panel"');
const visualizerEnd = html.indexOf('</section>', visualizerStart);
const visualizerMarkup = html.slice(visualizerStart, visualizerEnd);
const spectrogramStart = html.indexOf('<section class="spectrogram-panel"');
const spectrogramEnd = html.indexOf('</section>', spectrogramStart);
const spectrogramMarkup = html.slice(spectrogramStart, spectrogramEnd);

assert.ok(visualizerStart >= 0 && spectrogramStart > visualizerStart, 'both visualization panels must exist');
assert.equal((html.match(/id="visualizerLive"/g) || []).length, 1, 'frequency visualizer keeps one original live badge');
assert.equal((html.match(/id="spectrogramLive"/g) || []).length, 1, 'spectrogram gets one mirrored live badge');
assert.ok(visualizerMarkup.includes('id="visualizerLive"'), 'frequency visualizer live badge remains in its original panel');
assert.ok(visualizerMarkup.indexOf('id="visualizerLive"') < visualizerMarkup.indexOf('id="visualizerEffectSwitcher"'), 'frequency visualizer LIVE badge appears in the shared heading row above its selector');
assert.ok(visualizerMarkup.includes('class="visualization-heading-row"'), 'frequency visualizer title and LIVE badge share the common heading row');
assert.ok(spectrogramMarkup.includes('class="visualization-heading-row spectrogram-heading-row"'), 'spectrogram title and status use the same common heading row');
assert.ok(spectrogramMarkup.includes('id="spectrogramLive"'), 'live badge is shown in spectrogram header');
assert.ok(spectrogramMarkup.indexOf('id="spectrogramLive"') < spectrogramMarkup.indexOf('id="spectrogramEffectSwitcher"'), 'live/title row must be above the spectrogram effect selector');
assert.ok(spectrogramMarkup.includes('data-i18n="spectrogramSubtitle"'), 'spectrogram history and duration subtitle remains dynamic');
assert.ok(!html.includes('Classic Spectrum'), 'legacy Classic Spectrum label is removed from popup markup');

assert.ok(js.includes("bars: 'visualizerStyleBars'"), 'frequency bars effect uses its actual translated name');
assert.ok(js.includes("gta: 'paletteGta'"), 'default GTA spectrogram palette uses its own translated name');
assert.ok(js.includes('[[visualizerLive, visualizerLiveText], [spectrogramLive, spectrogramLiveText]]'), 'both live badges stay synchronized');
assert.ok(js.includes('spectrogramLive.hidden = !showAllMessages'), 'spectrogram live badge follows the existing status-visibility preference');
assert.ok(!js.includes('effectClassicSpectrum'), 'legacy effect label is not used as a runtime fallback');

// Do not reduce or resize the existing effect selector controls.
assert.match(css, /\.visualizer-effect-current\s*\{[^}]*width:\s*178px/s, 'existing effect selector width must remain 178px');
assert.match(css, /\.visualizer-effect-current\s*\{[^}]*min-height:\s*39px/s, 'existing effect selector min-height must remain 39px');
const sharedHeaderLayout = css.slice(css.lastIndexOf('/* 5.2.105'));
assert.ok(sharedHeaderLayout.includes('.visualizer-header,\n.spectrogram-header'), 'both panels use the same header layout rule');
assert.match(sharedHeaderLayout, /\.visualizer-header,[\s\S]*?\.spectrogram-header\s*\{[^}]*gap:\s*8px/s, 'both panels use the same 8px gap between heading row and selector');
assert.match(sharedHeaderLayout, /\.visualization-heading-row\s*\{[^}]*align-items:\s*center;[^}]*justify-content:\s*space-between/s, 'both panels share identical heading-row alignment');
assert.match(sharedHeaderLayout, /\.visualization-heading-row \.visualizer-live,[\s\S]*?\.visualization-heading-row \.spectrogram-live\s*\{[^}]*align-self:\s*center;[^}]*margin:\s*0 1px 0 0/s, 'both LIVE badges use identical alignment and margins');
assert.match(sharedHeaderLayout, /\.visualizer-header-actions \.visualizer-effect-switcher,[\s\S]*?\.spectrogram-effect-switcher\s*\{[^}]*align-self:\s*flex-end;[^}]*margin:\s*0/s, 'both selectors align to the same right edge without changing dimensions');
assert.match(sharedHeaderLayout, /\.spectrogram-heading-row \.spectrogram-copy\s*\{[^}]*translateY\(-2px\)/s, 'spectrogram title and subtitle retain their existing subtle lift');
assert.doesNotMatch(sharedHeaderLayout, /\.visualizer-effect-current\s*\{[^}]*\b(?:width|min-width|max-width|height|min-height)\s*:/s, 'shared layout rules do not change effect control dimensions');
assert.doesNotMatch(sharedHeaderLayout, /visualizer-live\s*\{[^}]*top\s*:/s, 'visualizer LIVE badge has no additional arbitrary vertical offset');

for (const language of ['ru', 'en', 'uk']) {
  const dictionary = JSON.parse(readProjectFile(`lang/${language}.json`));
  assert.equal(typeof dictionary.visualizerStyleBars, 'string', `${language} needs a localized bars effect name`);
  assert.equal(typeof dictionary.paletteGta, 'string', `${language} needs a localized default spectrogram palette name`);
  assert.equal(dictionary.effectClassicSpectrum, undefined, `${language} must not retain the obsolete Classic Spectrum UI label`);
}

const manifest = JSON.parse(readProjectFile('manifest.json'));
assert.equal(manifest.version, '5.2.105', 'manifest version must match this UI release');

console.log('PASS visualizer-spectrogram-header: matching LIVE badge spacing/alignment in both panels, unchanged control dimensions');
