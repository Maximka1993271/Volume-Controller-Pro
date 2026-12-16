'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'design-refresh.css'), 'utf8');

function contrastRatio(foreground, background) {
  const luminance = (hex) => {
    const value = hex.replace('#', '');
    assert.match(value, /^[0-9a-f]{6}$/i, `expected a six-digit hex color, got ${hex}`);
    const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255);
    const linear = channels.map((channel) => channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4);
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

function ruleBody(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 's'));
  assert.ok(match, `missing CSS rule: ${selector}`);
  return match[1];
}

const themeTokens = ruleBody('body[data-theme="light"] .profile-presets-section');
const tokens = Object.fromEntries(
  [...themeTokens.matchAll(/(--[a-z-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)].map((match) => [match[1], match[2].toLowerCase()])
);
for (const token of ['--text-primary', '--text-secondary', '--card-bg', '--control-bg', '--panel-border', '--accent', '--success']) {
  assert.ok(tokens[token], `light profile/preset theme must define ${token}`);
}

assert.ok(contrastRatio(tokens['--text-primary'], '#ffffff') >= 7, 'primary copy must have strong contrast on white cards');
assert.ok(contrastRatio(tokens['--text-secondary'], '#ffffff') >= 4.5, 'secondary copy must meet WCAG AA contrast on white cards');

const activeTab = ruleBody('body[data-theme="light"] .profile-presets-section .sound-preset-workspace-tab.is-active');
const activeTextValue = activeTab.match(/color\s*:\s*(#[0-9a-f]{6}|white)\s*;/i)?.[1];
const activeText = activeTextValue?.toLowerCase() === 'white' ? '#ffffff' : activeTextValue;
const activeBackground = activeTab.match(/background\s*:\s*([^;]+);/i)?.[1] || '';
const activeBackgroundColors = [...activeBackground.matchAll(/#[0-9a-f]{6}/gi)].map((match) => match[0]);
assert.ok(activeText && activeBackgroundColors.length >= 2, 'active workspace tab must declare explicit light-theme foreground and gradient background colors');
assert.ok(activeBackgroundColors.every((color) => contrastRatio(activeText, color) >= 4.5), 'active workspace tab text must meet WCAG AA contrast across its gradient');

for (const selector of [
  'body[data-theme="light"] .profile-presets-section .sound-preset-workspace-tabs',
  'body[data-theme="light"] .profile-presets-section .sound-presets-workspace-panel',
  'body[data-theme="light"] .profile-presets-section .sound-presets-intro h4',
  'body[data-theme="light"] .profile-presets-section .sound-presets-intro p',
  'body[data-theme="light"] .profile-presets-section .sound-presets-chain-badge',
  'body[data-theme="light"] .profile-presets-section .sound-preset-card',
  'body[data-theme="light"] .profile-presets-section .sound-preset-card-copy strong',
  'body[data-theme="light"] .profile-presets-section .sound-preset-card-copy small',
  'body[data-theme="light"] .profile-presets-section .sound-preset-remove',
  'body[data-theme="light"] .profile-presets-section .sound-presets-status',
  'body[data-theme="light"] .profile-presets-section .sound-presets-file-actions .settings-file-btn'
]) {
  ruleBody(selector);
}

assert.match(css, /body\[data-theme="light"\]\s+\.profile-presets-section[\s\S]*?\n\s*--text-primary:/, 'light theme overrides must be scoped to the profiles/presets section');
assert.doesNotMatch(css, /body\[data-theme="dark"\]\s+\.profile-presets-section/, 'this pass must not alter dark-theme colors');

console.log('PASS profile-presets-light-theme: scoped light palette, readable card copy, active tab contrast and control coverage');
