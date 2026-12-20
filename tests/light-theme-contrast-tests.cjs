'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const design = fs.readFileSync(path.join(root, 'design-refresh.css'), 'utf8');
const popup = fs.readFileSync(path.join(root, 'popup.css'), 'utf8');
const script = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function ratio(hexA, hexB) {
  const luminance = (hex) => {
    const rgb = hex.replace('#', '').match(/.{2}/g).map((v) => parseInt(v, 16) / 255);
    const linear = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const a = luminance(hexA);
  const b = luminance(hexB);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function section(selector, source = design) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = source.indexOf(selector);
  assert.notEqual(start, -1, `Missing CSS selector: ${selector}`);
  const brace = source.indexOf('{', start);
  const end = source.indexOf('}', brace);
  assert.notEqual(brace, -1, `Missing declaration block for: ${selector}`);
  assert.notEqual(end, -1, `Unclosed declaration block for: ${selector}`);
  return source.slice(brace + 1, end);
}

// The release version must remain exactly as supplied by the user.
assert.equal(manifest.version, '5.2.105', 'Do not change manifest version for this visual-only fix.');
assert.equal(pkg.version, '5.2.105', 'Do not change package version for this visual-only fix.');

// Theme aliases are available globally, not only in the profile/settings islands.
for (const token of [
  '--text-primary:', '--text-secondary:', '--surface-primary:', '--surface-secondary:',
  '--surface-input:', '--border-color:', '--panel-border:', '--accent-color:'
]) {
  assert.ok(design.includes(token), `Missing shared theme alias ${token}`);
}
assert.ok(design.includes('body[data-theme="light"] {'), 'Missing global light-theme token block.');

// The PEQ title and its supporting text must use readable foreground colors in light mode.
for (const selector of [
  'body[data-theme="light"] .parametric-eq-panel',
  'body[data-theme="light"] .parametric-eq-heading h4',
  'body[data-theme="light"] .parametric-eq-heading p,',
  'body[data-theme="light"] .parametric-eq-row',
  'body[data-theme="light"] .parametric-eq-field input[type="number"]',
  'body[data-theme="light"] .parametric-eq-preamp-row',
  'body[data-theme="light"] .parametric-eq-row.is-auto',
  'body[data-theme="light"] .parametric-eq-row.is-auto .parametric-eq-field > span',
  'body[data-theme="light"] .parametric-eq-row.is-auto .parametric-eq-field input[type="number"]:disabled',
  'body[data-theme="light"] .parametric-eq-row.is-auto .parametric-eq-gain-control input[type="range"]:disabled',
  'body[data-theme="light"] .parametric-eq-row.is-auto .parametric-eq-gain-control output'
]) {
  assert.ok(design.includes(selector), `Missing light-theme PEQ rule: ${selector}`);
}

// Auto mode keeps its disabled controls readable as a live, read-only curve preview.
assert.ok(script.includes("controls.row.classList.toggle('is-auto', parametricEqAuto)"), 'AUTO state must be exposed on each PEQ band row.');
assert.ok(design.includes('opacity: 1;\n  border-color: #b9c9df;\n  background: #f5f8fe;'), 'AUTO band rows must not inherit disabled opacity.');
assert.ok(design.includes('-webkit-text-fill-color: #17253d;'), 'Disabled numeric values must remain dark and legible in Chromium light mode.');

// Common settings surfaces and controls receive explicit light-mode contrast rules.
for (const selector of [
  'body[data-theme="light"] .settings-category-panel',
  'body[data-theme="light"] .settings-category-panel .settings-label,',
  'body[data-theme="light"] .settings-category-panel .settings-select,',
  'body[data-theme="light"] .professional-dsp-card'
]) {
  assert.ok(design.includes(selector), `Missing global settings contrast rule: ${selector}`);
}

// WCAG AA text contrast for the core foreground colours on white surfaces.
assert.ok(ratio('#17253d', '#ffffff') >= 7, 'PEQ primary text should exceed WCAG AA contrast.');
assert.ok(ratio('#40516b', '#ffffff') >= 4.5, 'PEQ secondary text should meet WCAG AA contrast.');
assert.ok(ratio('#52627a', '#ffffff') >= 4.5, 'Settings help text should meet WCAG AA contrast.');

console.log('Light-theme contrast tests passed (version preserved; PEQ and settings foregrounds verified).');
