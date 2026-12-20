'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readProjectFile } = require('./test-helpers.cjs');

const popup = readProjectFile('popup.js');
const offscreen = readProjectFile('offscreen.js');
const html = readProjectFile('popup.html');
const css = `${readProjectFile('popup.css')}\n${readProjectFile('design-refresh.css')}`;
const manifest = JSON.parse(readProjectFile('manifest.json'));
const pkg = JSON.parse(readProjectFile('package.json'));

// EQ measurements must sample independently of whether the canvas visualizer is on screen.
const sampleStart = popup.indexOf('function shouldSampleSpectrum()');
const sampleEnd = popup.indexOf('// Keep offscreen spectrum sampling alive', sampleStart);
assert.ok(sampleStart >= 0 && sampleEnd > sampleStart, 'popup spectrum sampling policy must exist');
const sampleSource = popup.slice(sampleStart, sampleEnd);
assert.doesNotMatch(sampleSource, /isAnyVisualizerInViewport\(\)/,
  'offscreen visualizer viewport must not gate the independent Graphic EQ measurement cards');
assert.match(sampleSource, /showFrequencyVisualizer:\s*frequencyVisible/);
assert.match(sampleSource, /graphicEqPanelVisible: Boolean\(graphicEqPanel && !graphicEqPanel\.hidden\)/);

const uiModesSource = readProjectFile('shared/ui-modes.js');
const sampleContext = {
  document: { hidden: false },
  settingsPanel: { hidden: true },
  VCPUiModes: null,
  uiMode: 'advanced',
  visualizerAnimationEnabled: false,
  showFrequencyVisualizer: false,
  showSpectrogram: false,
  frequencyVisualizerInViewport: false,
  spectrogramInViewport: false,
  showMediaControls: true,
  mediaControlsExpanded: true,
  graphicEqExpanded: true,
  graphicEqPanel: { hidden: false }
};
vm.runInNewContext(uiModesSource, sampleContext);
vm.runInNewContext(`${sampleSource}\nthis.sample = shouldSampleSpectrum;`, sampleContext);
assert.equal(sampleContext.sample(), true,
  'expanded Graphic EQ must keep RMS/Peak sampling active even with both visualizers hidden/offscreen');
sampleContext.graphicEqPanel.hidden = true;
assert.equal(sampleContext.sample(), false,
  'sampling should stop when neither visualizer nor the Graphic EQ meter panel is available');

// Expanding EQ after capture has already started must send the first enable command
// even though spectrumState.captureActive stays false until the first data packet.
const syncStart = popup.indexOf('async function syncSpectrumSampling()');
const syncEnd = popup.indexOf('// EN: Schedules one visualizer render', syncStart);
assert.ok(syncStart >= 0 && syncEnd > syncStart, 'spectrum synchronization function must exist');
const syncSource = popup.slice(syncStart, syncEnd);
assert.match(syncSource, /if \(currentTabHasCapture\(\)\)/,
  'sampling control must use authoritative current-tab capture state, not the first meter packet');
assert.doesNotMatch(syncSource, /if \(spectrumState\.captureActive\)/,
  'the first spectrum packet cannot be a prerequisite for sending VISUALIZER_CONTROL');
const heartbeatStart = popup.indexOf('const visualizerHeartbeatTimer = window.setInterval');
const heartbeatEnd = popup.indexOf('}, 900);', heartbeatStart);
const heartbeatSource = popup.slice(heartbeatStart, heartbeatEnd);
assert.match(heartbeatSource, /currentTabHasCapture\(\) && shouldSampleSpectrum\(\)/,
  'heartbeat must stay alive for a valid capture before the first spectrum packet');

// RMS/Peak must read the final analyser tap and its output-stage time-domain buffer.
assert.match(offscreen, /outputProtectionAnalyserNode\s*\|\|\s*analyserNode/,
  'metering should prefer the final post-protection output analyser');
assert.match(offscreen, /outputProtectionTimeDomainBuffer\s*\|\|\s*timeDomainBuffer/,
  'metering should prefer the final output analyser buffer');
const levelStart = offscreen.indexOf('function readTimeDomainDbLevels(');
const levelEnd = offscreen.indexOf('\n}\n', levelStart) + 3;
assert.ok(levelStart >= 0 && levelEnd > levelStart, 'post-output RMS/Peak helper must exist');
const levelContext = { Math, Number };
vm.runInNewContext(`${offscreen.slice(levelStart, levelEnd)}\nthis.readLevels = readTimeDomainDbLevels;`, levelContext);
const fakeSamples = new Float32Array([0.5, -0.5, 0.5, -0.5]);
const measured = levelContext.readLevels({ getFloatTimeDomainData(buffer) { buffer.set(fakeSamples); } }, new Float32Array(4));
assert.ok(Math.abs(measured.rmsDb - (-6.0206)) < 0.02, `expected -6.02 dBFS RMS, got ${measured.rmsDb}`);
assert.ok(Math.abs(measured.peakDb - (-6.0206)) < 0.02, `expected -6.02 dBFS Peak, got ${measured.peakDb}`);
const silence = levelContext.readLevels({ getFloatTimeDomainData(buffer) { buffer.fill(0); } }, new Float32Array(4));
assert.equal(silence.rmsDb, -90, 'digital silence should report the calibrated noise floor');
assert.equal(silence.peakDb, -90, 'digital silence should report the calibrated noise floor');

// Keep actual native checkbox hit targets and visible ON/OFF motion in all themes.
assert.match(css, /\.toggle input\[type="checkbox"\][\s\S]{0,900}pointer-events:\s*auto\s*!important/,
  'native switches must remain clickable over their complete label hit area');
assert.match(css, /\.toggle-slider::after\s*\{[^}]*transition:[^;]*transform/s,
  'switch thumb needs a transform transition');
assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.toggle-slider[\s\S]*?transition-duration:\s*130ms\s*!important/s,
  'reduced-motion mode should shorten switch motion to 130ms, not remove state feedback');
assert.doesNotMatch(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.toggle-slider,\s*\.toggle-slider::after\s*\{\s*transition:\s*none\s*!important/s,
  'no reduced-motion rule may make toggles appear completely inert');
assert.doesNotMatch(css, /#quickSettingsPanel[\s\S]{0,1400}@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]{0,260}transition:\s*none\s*!important/s,
  'dark quick settings switches must retain reduced-duration state feedback');
assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.media-eq-meter > span,[\s\S]*?transition-duration:\s*120ms\s*!important/s,
  'EQ meter bars should keep a short live response when reduced motion is enabled');
for (const id of ['quickAutoGenreToggle', 'quickCompressorToggle', 'quickPeakLimiterToggle', 'showMeterRmsToggle', 'showMeterPeakToggle']) {
  assert.ok(html.includes(`id="${id}"`), `${id} must remain present`);
}

assert.equal(manifest.version, '5.2.105');
assert.equal(pkg.version, '5.2.105');
assert.ok(pkg.scripts['test:all'].includes('live-meter-switch-motion-tests.cjs'),
  'new live meter/switch regression suite must run in test:all');

console.log('PASS live meters and switch motion: EQ sampling independent of canvas viewport, post-output RMS/Peak, working click targets, and reduced-motion state feedback.');
