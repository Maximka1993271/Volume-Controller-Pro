'use strict';

const assert = require('node:assert/strict');
const { readProjectFile } = require('./test-helpers.cjs');

const html = readProjectFile('popup.html');
const js = readProjectFile('popup.js');
const css = `${readProjectFile('popup.css')}\n${readProjectFile('design-refresh.css')}`;
const capture = readProjectFile('shared/showcase-capture.js');
const mode = readProjectFile('shared/showcase-mode.js');
const readme = readProjectFile('README.md');
const packageJson = JSON.parse(readProjectFile('package.json'));
const manifest = JSON.parse(readProjectFile('manifest.json'));
require('../shared/showcase-capture.js');
const captureApi = globalThis.VCPShowcaseTools;
assert.deepEqual(captureApi.computeRasterSize(200, 100, 0.5), { width: 100, height: 50, scale: 0.5 },
  'GIF export must be able to downscale large source panels below 1× when required by the frame-pixel limit');
assert.deepEqual(captureApi.normalizeFixedDimensions({ width: 800.1, height: 600.2 }), { width: 801, height: 601 });
assert.throws(() => captureApi.normalizeFixedDimensions({ width: 0, height: 10 }), /positive/);

assert.match(html, /shared\/gif-encoder\.js/);
assert.match(html, /id="showcasePresetSelect"/);
assert.match(html, /id="showcaseCaptureFormat"/);
for (const preset of [
  'github-main', 'github-settings', 'github-ab-oscilloscope', 'github-audio-tools',
  'github-graphic-eq', 'github-quick-settings', 'github-monitoring', 'github-spectrogram'
]) {
  assert.ok(html.includes(`value="${preset}"`), `Missing capture preset ${preset}`);
  assert.ok(mode.includes(`'${preset}'`), `Showcase mode must recognize ${preset}`);
  assert.ok(js.includes(`'${preset}'`), `Popup capture routing must support ${preset}`);
}

assert.match(capture, /async function captureElementToGif\(/);
assert.match(capture, /encoder\.encode\(frames, \{ delayMs: frameDelayMs \}\)/);
assert.match(capture, /inlineCanvases\(sourceRoot, clone, win, warnings\)/,
  'Every GIF frame must snapshot animated canvas content');
assert.match(capture, /syncAnimationSnapshot\(sourceRoot, clone, doc\)/,
  'CSS/WAAPI animation and transition values must be frozen at their current frame');
assert.match(capture, /animation\.transitionProperty/);
assert.match(capture, /animation\.effect\?\.getKeyframes/);
assert.match(capture, /clone\.style\.animation = 'none'/,
  'Exports must freeze animated properties instead of resetting them to their initial CSS state');
assert.match(capture, /options\.fixedDimensions \? normalizeFixedDimensions/);
assert.match(capture, /fixedDimensions,\s*scale: gifSafeScale/);
assert.match(capture, /options\.beforeFrame\(frameIndex, frameCount\)/);
assert.match(capture, /await waitForPaint\(win\)/);
assert.match(capture, /captureElementToGif,/);
assert.match(capture, /captureElementToPng,/);

assert.match(js, /startShowcaseAbWaveformDemo\(\)/);
assert.match(js, /showcaseAbWaveformDemoTimer = window\.setInterval\(updateDemo, 110\)/);
assert.match(js, /startShowcasePreviewAnimations\(\)/);
assert.match(js, /captureElementToGif\(root/);
assert.match(js, /showcaseCaptureFormatSelect\?\.value === 'gif'/);
assert.match(js, /showcasePresetSelect\.addEventListener\('change'/);
assert.match(js, /getShowcaseCaptureConfig\(preset\)/);
assert.match(js, /'github-spectrogram': \{ selector: '\.spectrogram-panel'/);
assert.match(js, /resolveShowcaseSourceTabId\(\)/);
assert.match(js, /sourceTabId=\$\{encodeURIComponent\(sourceTabId\)\}/);
assert.match(js, /drawDemoFrequencyVisualizer/);
assert.doesNotMatch(js, /drawDemoVisualizations/);
assert.doesNotMatch(capture, /spectrogramCanvas|spectrogramEmpty/);
assert.match(js, /waitForRenderedSpectrogramRevision/);
assert.match(js, /frameCount: isSpectrogramPreset \? 16 : 20/);
assert.match(js, /preserveVisualizerSamplingOnPageHide/);
assert.match(js, /frameCount: isSpectrogramPreset \? 16 : 20,[\s\S]*?frameDelayMs: isSpectrogramPreset \? 120 : 100/);
assert.match(js, /mainDashboardExpanded = true;[\s\S]*?updateMainDashboardExpandedUI\(\)/,
  'GitHub showcase must temporarily expand the main dashboard');
assert.match(js, /showQuickSettings = true;[\s\S]*?updateQuickSettingsVisibilityUI\(\)/,
  'Quick-settings capture must temporarily reveal the panel without persisting preferences');
assert.match(js, /showFrequencyVisualizer = true;[\s\S]*?showSpectrogram = true;[\s\S]*?updateVisualizerSettingsUI\(\)/,
  'Monitoring capture must reveal both visualizer panels');

assert.doesNotMatch(css, /settings-category-panel,\s*html\.settings-showcase-page \.settings-category-panel \*\s*\{\s*animation:\s*none/s,
  'Settings showcase must not suppress live animations before GIF recording');
assert.match(css, /\.vcp-capture-static[\s\S]*?animation:\s*none\s*!important/,
  'Still PNG export must remain deterministic');
assert.match(css, /data-showcase-preset="github-ab-oscilloscope"/);
assert.match(css, /data-showcase-preset="github-graphic-eq"/);
assert.match(css, /data-showcase-preset="github-quick-settings"/);

assert.match(readme, /Анимированные GIF|Animated GIF|GIF/);
assert.match(readme, /Осциллограф A\/B|A\/B oscilloscope/);
assert.match(readme, /Быстрые настройки/);
assert.match(readme, /Аудиомониторинг/);
assert.match(readme, /не перезаписывают пользовательские настройки/);
assert.match(readme, /существующий `#spectrogramCanvas`/);
assert.match(readme, /синтетические данные не подставляются/);
assert.doesNotMatch(readme, /отдельный экспортный рендерер формирует/);
assert.equal(manifest.version, '5.2.105');
assert.equal(packageJson.version, '5.2.105');
assert.ok(packageJson.scripts['test:all'].includes('gif-encoder-tests.cjs'));
assert.ok(packageJson.scripts['test:all'].includes('showcase-capture-tests.cjs'));

console.log('PASS showcase-capture: PNG/GIF modes, eight GitHub presets, live-canvas snapshots, source-tab handoff, and version preserved.');
