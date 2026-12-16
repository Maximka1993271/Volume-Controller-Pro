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

const panel = ruleBody('body[data-theme="light"] #settingsCategoryProfiles');
for (const token of ['--text-primary', '--text-secondary', '--card-bg', '--control-bg', '--panel-border', '--accent', '--success']) {
  assert.match(panel, new RegExp(`${token}\\s*:`), `Profiles & Backup light theme must define ${token}`);
}

const rules = {
  label: ruleBody('body[data-theme="light"] #settingsCategoryProfiles .track-profile-current-label'),
  title: ruleBody('body[data-theme="light"] #settingsCategoryProfiles .track-profile-current strong'),
  status: ruleBody('body[data-theme="light"] #settingsCategoryProfiles .track-profile-status'),
  actionDisabled: ruleBody('body[data-theme="light"] #settingsCategoryProfiles .track-profile-action:disabled')
};
for (const name of ['label', 'title', 'status']) {
  assert.match(rules[name], /color\s*:\s*#[0-9a-f]{6}/i, `${name} must have explicit readable light-theme text`);
}

const disabledOpacity = Number(rules.actionDisabled.match(/opacity\s*:\s*([0-9.]+)/i)?.[1] ?? 0);
assert.ok(disabledOpacity >= 0.95, 'disabled track-profile action must remain readable rather than washing out its label');
const disabledFg = rules.actionDisabled.match(/color\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const disabledBg = rules.actionDisabled.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{6})/i)?.[1];
assert.ok(disabledFg && disabledBg, 'disabled track-profile action needs explicit foreground and background colors');
assert.ok(contrastRatio(disabledFg, disabledBg) >= 4.5, 'disabled track-profile action label must meet WCAG AA contrast');

for (const selector of [
  'body[data-theme="light"] #settingsCategoryProfiles .track-profile-card',
  'body[data-theme="light"] #settingsCategoryProfiles .track-profile-count',
  'body[data-theme="light"] #settingsCategoryProfiles .track-profile-current',
  'body[data-theme="light"] #settingsCategoryProfiles .track-profile-action',
  'body[data-theme="light"] #settingsCategoryProfiles .track-profile-action.is-primary',
  'body[data-theme="light"] #settingsCategoryProfiles .track-profile-action.is-danger',
  'body[data-theme="light"] #settingsCategoryProfiles .track-profile-suggestion',
  'body[data-theme="light"] #settingsCategoryProfiles .recommended-settings-section'
]) ruleBody(selector);

assert.doesNotMatch(css, /body\[data-theme="dark"\]\s+#settingsCategoryProfiles/, 'this fix must not add dark-theme overrides');

const backupHeading = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .settings-backup-section .settings-subsection-heading h3');
const backupDescription = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .settings-backup-section .settings-subsection-heading p');
const backupButton = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .settings-backup-section .settings-file-btn');
const backupButtonDisabled = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .settings-backup-section .settings-file-btn:disabled');
const backupExportButton = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .settings-backup-section .export-settings-btn');
const backupImportButton = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .settings-backup-section .import-settings-btn');
const resetSection = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .factory-reset-section');
const resetLabel = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .factory-reset-section .settings-label');
const resetHelp = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .factory-reset-section .settings-help');
const resetButton = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .factory-reset-btn');
const resetButtonDisabled = ruleBody('body[data-theme="light"] #settingsCategoryProfiles .factory-reset-btn:disabled');

for (const [name, body] of Object.entries({ backupHeading, backupDescription, resetLabel, resetHelp })) {
  assert.match(body, /color\s*:\s*#[0-9a-f]{6}/i, `${name} must have explicit readable light-theme text`);
}
for (const [name, body] of Object.entries({ backupButton, resetButton })) {
  assert.match(body, /color\s*:\s*#[0-9a-f]{6}/i, `${name} must define its foreground color`);
  assert.match(body, /background(?:-color)?\s*:\s*#[0-9a-f]{6}/i, `${name} must define its background color`);
}
for (const [name, body] of Object.entries({ backupButtonDisabled, resetButtonDisabled })) {
  const opacity = Number(body.match(/opacity\s*:\s*([0-9.]+)/i)?.[1] ?? 0);
  assert.ok(opacity >= 0.95, `${name} must not wash out disabled action labels`);
}
assert.match(resetSection, /border\s*:\s*1px\s+solid/i, 'factory reset section needs a visible boundary in light theme');
assert.match(resetSection, /background\s*:\s*#[0-9a-f]{6}/i, 'factory reset section needs a distinct light surface');
ruleBody('body[data-theme="light"] #settingsCategoryProfiles .settings-backup-section .settings-file-btn:hover:not(:disabled)');
ruleBody('body[data-theme="light"] #settingsCategoryProfiles .settings-backup-section .settings-file-btn:focus-visible');
ruleBody('body[data-theme="light"] #settingsCategoryProfiles .factory-reset-btn:hover:not(:disabled)');
ruleBody('body[data-theme="light"] #settingsCategoryProfiles .factory-reset-btn:focus-visible');
const backupFg = backupButton.match(/color\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const backupBg = backupButton.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const exportFg = backupExportButton.match(/color\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const exportBg = backupExportButton.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const importFg = backupImportButton.match(/color\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const importBg = backupImportButton.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const resetFg = resetButton.match(/color\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const resetBg = resetButton.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const backupDisabledFg = backupButtonDisabled.match(/color\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const backupDisabledBg = backupButtonDisabled.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const resetDisabledFg = resetButtonDisabled.match(/color\s*:\s*(#[0-9a-f]{6})/i)?.[1];
const resetDisabledBg = resetButtonDisabled.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{6})/i)?.[1];
assert.ok(backupFg && backupBg && contrastRatio(backupFg, backupBg) >= 4.5, 'backup action text must meet WCAG AA contrast');
assert.ok(exportFg && exportBg && contrastRatio(exportFg, exportBg) >= 4.5, 'export action text must meet WCAG AA contrast');
assert.ok(importFg && importBg && contrastRatio(importFg, importBg) >= 4.5, 'import action text must meet WCAG AA contrast');
assert.ok(resetFg && resetBg && contrastRatio(resetFg, resetBg) >= 4.5, 'factory reset action text must meet WCAG AA contrast');
assert.ok(backupDisabledFg && backupDisabledBg && contrastRatio(backupDisabledFg, backupDisabledBg) >= 4.5, 'disabled backup action text must meet WCAG AA contrast');
assert.ok(resetDisabledFg && resetDisabledBg && contrastRatio(resetDisabledFg, resetDisabledBg) >= 4.5, 'disabled factory reset text must meet WCAG AA contrast');

console.log('PASS profiles-reserve-light-theme: track profile, recommendation, backup/import/export, factory reset and disabled-state contrast');
