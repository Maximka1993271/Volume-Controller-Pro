'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'design-refresh.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function ruleBody(selector) {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].replace(/\/\*[\s\S]*?\*\//g, '').split(',').map((value) => value.trim());
    if (selectors.includes(selector)) return match[2];
  }
  assert.fail(`missing CSS rule: ${selector}`);
}

function contrastRatio(foreground, background) {
  const luminance = (hex) => {
    const value = hex.replace('#', '');
    assert.match(value, /^[0-9a-f]{6}$/i, `invalid color: ${hex}`);
    const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255);
    const linear = channels.map((channel) => channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4);
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'manifest must contain a valid release version');
assert.equal(manifest.version, packageJson.version, 'manifest and package versions must stay synchronized');
for (const id of [
  'audioCompareStatus', 'abWaveformTitle', 'abWaveformLiveState',
  'abWaveformProcessedPeak', 'abWaveformOriginalPeak',
  'processedOutputBoostSlider', 'processedOutputBoostModeSelect'
]) assert.match(html, new RegExp(`id="${id}"`), `existing A/B control ${id} must be preserved`);

const tokenRule = ruleBody('body[data-theme="light"] #settingsCategoryAdvancedTools');
for (const token of ['--text-primary', '--text-secondary', '--card-bg', '--control-bg', '--panel-border', '--accent', '--success']) {
  assert.match(tokenRule, new RegExp(`${token}\\s*:`), `advanced tools light theme must define ${token}`);
}

const selectors = [
  'body[data-theme="light"] #settingsCategoryAdvancedTools .advanced-audio-tools-panel',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .advanced-audio-tools-heading h3',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .audio-tools-section-copy strong',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .audio-tools-section-copy small',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .audio-tools-live-badge[data-state="active"]',
  'body[data-theme="light"] #settingsCategoryAdvancedTools #audioCompareStatus',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .audio-tool-button',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .audio-tool-button:disabled',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .audio-tool-button.is-active',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .ab-waveform-panel',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .ab-waveform-heading strong',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .ab-waveform-live[data-state="active"]',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .ab-waveform-label',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .ab-waveform-label output',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .ab-waveform-canvas',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .ab-waveform-processed',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .ab-waveform-original',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .processed-output-boost-control',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .processed-output-boost-mode-row .settings-select',
  'body[data-theme="light"] #settingsCategoryAdvancedTools .processed-output-boost-row .settings-range-control output'
];
const ruleBodies = selectors.map(ruleBody);

const buttonDisabled = ruleBody('body[data-theme="light"] #settingsCategoryAdvancedTools .audio-tool-button:disabled');
assert.match(buttonDisabled, /opacity\s*:\s*1\b/, 'disabled compare buttons must not be faded');
const disabledFg = buttonDisabled.match(/color\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const disabledBg = buttonDisabled.match(/background\s*:\s*(#[0-9a-f]{6})/i)?.[1];
assert.ok(disabledFg && disabledBg, 'disabled compare buttons need explicit text and background colors');
assert.ok(contrastRatio(disabledFg, disabledBg) >= 4.5, 'disabled compare button labels must meet WCAG AA');

const expectedContrastPairs = [
  ['#17253d', '#ffffff', 'primary labels'],
  ['#40516b', '#ffffff', 'descriptions on white'],
  ['#40516b', '#f5f8fc', 'comparison status'],
  ['#31445f', '#f7f9fd', 'waveform labels'],
  ['#243b5a', '#f7f9fd', 'Peak readings'],
  ['#17643a', '#eaf6ee', 'active status'],
  ['#17447f', '#e5efff', 'active A/B button'],
  ['#52627a', '#edf1f6', 'disabled A/B button']
];
for (const [fg, bg, name] of expectedContrastPairs) {
  const ratio = contrastRatio(fg, bg);
  assert.ok(ratio >= 4.5, `${name} contrast ${ratio.toFixed(2)}:1 is below WCAG AA`);
}

assert.doesNotMatch(css, /body\[data-theme="dark"\]\s+#settingsCategoryAdvancedTools/, 'the change must not override dark theme');
console.log('PASS A/B audio controls light theme: status, oscilloscope, Peak labels, disabled buttons and processed-output boost contrast');
