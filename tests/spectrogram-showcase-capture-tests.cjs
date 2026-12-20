'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readProjectFile } = require('./test-helpers.cjs');

const html = readProjectFile('popup.html');
const popup = readProjectFile('popup.js');
const background = readProjectFile('background.js');
const offscreen = readProjectFile('offscreen.js');
const mode = readProjectFile('shared/showcase-mode.js');
const capture = readProjectFile('shared/showcase-capture.js');
const readme = readProjectFile('README.md');
const changelogPath = path.resolve(__dirname, '..', 'CHANGELOG.md');
const changelog = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : null;
const locales = ['ru', 'en', 'uk'].map((locale) => JSON.parse(readProjectFile(`lang/${locale}.json`)));
const manifest = JSON.parse(readProjectFile('manifest.json'));
const pkg = JSON.parse(readProjectFile('package.json'));
require('../shared/showcase-capture.js');
const captureApi = globalThis.VCPShowcaseTools;

assert.match(html, /<option value="github-spectrogram" data-i18n="showcasePresetSpectrogram">/);
assert.match(mode, /'github-spectrogram'/);
assert.match(popup, /'github-spectrogram': \{ selector: '\.spectrogram-panel'/);
assert.match(popup, /showcasePreset === 'github-spectrogram'[\s\S]*?showSpectrogram = true;[\s\S]*?spectrogramPanel\?\.scrollIntoView/);
assert.match(popup, /async function resolveShowcaseSourceTabId\(\)[\s\S]*?GET_CAPTURE_STATUS[\s\S]*?chrome\.tabs\.get/);
assert.match(popup, /preserveVisualizerSamplingOnPageHide = Number\.isInteger\(sourceTabId\) && extensionCaptureActive && capturedTabId === sourceTabId/);
assert.match(popup, /if \(preserveVisualizerSamplingOnPageHide\) \{\s*await chrome\.runtime\.sendMessage\(\{ type: 'VISUALIZER_HANDOFF' \}\)/);
assert.match(popup, /async function navigateToShowcasePreset[\s\S]*?await chrome\.runtime\.sendMessage\(\{ type: 'VISUALIZER_HANDOFF' \}\)[\s\S]*?window\.location\.href = url/);
assert.match(popup, /if \(!preserveVisualizerSamplingOnPageHide\) \{[\s\S]*?VISUALIZER_CONTROL', enabled: false/);
assert.match(popup, /let preserveVisualizerSamplingOnPageHide = false/);
assert.match(background, /message\.type === 'VISUALIZER_HANDOFF'[\s\S]*?trustedPopup[\s\S]*?VISUALIZER_HANDOFF/);
assert.match(offscreen, /message\.type === 'VISUALIZER_HANDOFF'[\s\S]*?visualizerHandoffUntil = Date\.now\(\) \+ graceMs/);
assert.match(offscreen, /Date\.now\(\) > visualizerHandoffUntil/);
assert.match(offscreen, /visualizerHandoffUntil = 0/);
assert.match(popup, /await chrome\.runtime\.sendMessage\(\{ type: 'VISUALIZER_HANDOFF' \}\)/);

assert.match(popup, /function isLiveSpectrogramAvailable\(\)[\s\S]*?spectrogramState\.history[\s\S]*?currentTabHasCapture\(\)[\s\S]*?spectrumState\.hasSignal === true[\s\S]*?spectrogramState\.lastFrameAt/);
assert.match(popup, /async function waitForRenderedSpectrogramRevision[\s\S]*?spectrogramState\.renderedRevision > afterRevision/);
assert.match(popup, /async function waitForLiveSpectrogram[\s\S]*?renderedRevision >= spectrogramState\.frameRevision[\s\S]*?isLiveSpectrogramAvailable\(\)/);
assert.match(popup, /const samplingStarted = await syncSpectrumSampling\(\);[\s\S]*?await waitForLiveSpectrogram\(7500\)/);
assert.match(popup, /error\.code = 'NO_LIVE_SPECTROGRAM_DATA'/);
assert.match(popup, /const hasNewLiveRender = await waitForRenderedSpectrogramRevision/);
assert.match(popup, /spectrogramState\.frameRevision \+= 1/);
assert.match(popup, /spectrogramState\.lastFrameAt = performance\.now\(\)/);
assert.match(popup, /spectrogramState\.renderedRevision = Math\.max\(spectrogramState\.renderedRevision, renderRevision\)/);
assert.doesNotMatch(popup, /drawDemoVisualizations|captureDemoPhase/);
assert.match(popup, /drawDemoFrequencyVisualizer/);
assert.doesNotMatch(capture, /spectrogramCanvas|spectrogramEmpty|drawDemoVisualizations/,
  'The generic showcase renderer must never fabricate or overwrite spectrogram pixels');
assert.match(capture, /source\.toDataURL\('image\/png'\)/,
  'Canvas snapshots must copy the exact current source canvas pixels');
assert.match(capture, /inlineCanvases\(sourceRoot, clone, win, warnings\)/);
assert.match(popup, /showcaseCaptureFormatSelect\.value = showcasePreset === 'github-spectrogram' \? 'gif' : 'png'/);
assert.match(popup, /frameCount: isSpectrogramPreset \? 16 : 20,[\s\S]*?frameDelayMs: isSpectrogramPreset \? 120 : 100/);
assert.match(readme, /штатный аудиоанализатор обновляет реальными FFT-данными/);
assert.match(readme, /синтетические данные не подставляются/);
if (changelog !== null) {
  assert.match(changelog, /Синтетический водопад частот и подмена пикселей спектрограммы удалены/);
}
for (const locale of locales) {
  assert.ok(locale.showcaseSpectrogramNoLiveData, 'Each locale must explain when a real live spectrum is unavailable');
  assert.ok(locale.showcaseSpectrogramLiveDescription, 'Each locale must identify the live source spectrum');
}
assert.equal(manifest.version, '5.2.105');
assert.equal(pkg.version, '5.2.105');

// The frequency preview helper must not even look up the spectrogram canvas.
// This prevents a future demo-preview change from painting over the live waterfall.
function makeFrequencyCanvas() {
  const canvas = { width: 64, height: 32, getBoundingClientRect: () => ({ width: 80, height: 36 }) };
  const context = {
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}
  };
  canvas.getContext = () => context;
  return canvas;
}
const frequencyCanvas = makeFrequencyCanvas();
const accessedIds = [];
const fakeDoc = {
  defaultView: { devicePixelRatio: 1 },
  getElementById(id) {
    accessedIds.push(id);
    if (id === 'frequencyCanvas') return frequencyCanvas;
    if (id === 'visualizerEmpty') return { hidden: false };
    if (id === 'spectrogramCanvas' || id === 'spectrogramEmpty') {
      throw new Error(`Frequency preview must not touch ${id}`);
    }
    return null;
  }
};
captureApi.drawDemoFrequencyVisualizer(fakeDoc, 0.4);
assert.ok(accessedIds.includes('frequencyCanvas'));
assert.ok(!accessedIds.includes('spectrogramCanvas'));
assert.ok(!accessedIds.includes('spectrogramEmpty'));

// Exercise the real canvas snapshot helper: the exported image must contain
// the exact data URL from the existing spectrogram canvas, not a generated replacement.
const realCanvasDataUrl = 'data:image/png;base64,REAL_LIVE_SPECTROGRAM_PIXELS';
let canvasReadCount = 0;
const sourceCanvas = {
  id: 'spectrogramCanvas',
  className: 'spectrogram-canvas',
  ownerDocument: {
    createElement(tag) {
      assert.equal(tag, 'img');
      return { style: {}, setAttribute(name, value) { this[name] = value; } };
    }
  },
  toDataURL(type) {
    assert.equal(type, 'image/png');
    canvasReadCount += 1;
    return realCanvasDataUrl;
  },
  getBoundingClientRect: () => ({ width: 720, height: 190 })
};
const sourceRoot = { querySelectorAll: () => [sourceCanvas] };
let replacementImage = null;
const cloneCanvas = { replaceWith(image) { replacementImage = image; } };
const cloneRoot = { querySelectorAll: () => [cloneCanvas] };
const browserWindow = { getComputedStyle: () => ({ display: 'block', maxWidth: '100%', borderRadius: '8px', opacity: '1' }) };
const warnings = [];
captureApi.inlineCanvases(sourceRoot, cloneRoot, browserWindow, warnings);
assert.equal(canvasReadCount, 1, 'The real canvas must be read exactly once per captured frame');
assert.equal(replacementImage.src, realCanvasDataUrl, 'The exported image must be the exact live canvas snapshot');
assert.deepEqual(warnings, []);

console.log('PASS spectrogram-showcase: real captured tab handoff, existing live canvas only, no synthetic spectrogram, and explicit no-data handling.');
