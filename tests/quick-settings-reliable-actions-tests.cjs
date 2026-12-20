'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'design-refresh.css'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

const panel = html.match(/<section\b(?=[^>]*id="quickSettingsPanel")[\s\S]*?<\/section>/);
assert.ok(panel, 'Quick Settings panel must remain present');
const ids = [...panel[0].matchAll(/<input\b(?=[^>]*id="(quick[^" ]+Toggle)")/g)].map((match) => match[1]);
assert.equal(ids.length, 9, `Expected nine quick switches, found ${ids.length}`);

for (const id of ids) {
  assert.match(panel[0], new RegExp(`<input\\b(?=[^>]*id="${id}")(?=[^>]*type="checkbox")`), `${id} must remain a native checkbox`);
}

for (const id of [
  'quickRgbGlowToggle', 'quickBassBoostToggle', 'quickVoiceBoostToggle', 'quickAutoGenreToggle',
  'quickCompressorToggle', 'quickPeakLimiterToggle', 'quickNightModeToggle'
]) {
  assert.match(js, new RegExp(`bindQuickSettingToggle\\(${id},`), `${id} must use the serialized action queue`);
}
assert.match(js, /bindQuickSettingToggle\(controls\.quickEnabled,/, 'YouTube/Spotify quick profile switches must use the same queue');
assert.match(js, /quickSettingsGrid\.addEventListener\('click'/, 'Quick setting cards must support a reliable larger click target');
assert.match(js, /const control = card\.querySelector\('\.quick-setting-toggle input\[type="checkbox"\]'\)/, 'Card click must activate its own checkbox');
assert.match(js, /async function setBassBoostEnabledFromControl[\s\S]*?await markAudioPresetCustom\(\)[\s\S]*?await sendVolume\(/, 'Bass toggle must await preset persistence and audio application');
assert.match(js, /async function setVoiceBoostEnabledFromControl[\s\S]*?await markAudioPresetCustom\(\)[\s\S]*?await sendVolume\(/, 'Voice toggle must await preset persistence and audio application');

const helper = js.match(/let quickSettingsActionQueue = Promise\.resolve\(\);[\s\S]*?function bindQuickSettingToggle\(control, setter\) \{[\s\S]*?\n\}/);
assert.ok(helper, 'Serialized Quick Settings action helper must exist');
const context = { console, setTimeout, clearTimeout };
const resultPromise = vm.runInNewContext(`
  (async () => {
    ${helper[0]}
    const order = [];
    let active = 0;
    let maxActive = 0;
    let finalState = null;
    const control = {
      checked: true,
      addEventListener(type, listener) { this.listener = listener; }
    };
    bindQuickSettingToggle(control, async (next) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      order.push('start:' + next);
      await new Promise((resolve) => setTimeout(resolve, 8));
      finalState = next;
      order.push('end:' + next);
      active -= 1;
    });
    control.checked = false;
    control.listener({ currentTarget: control, target: control });
    control.checked = true;
    control.listener({ currentTarget: control, target: control });
    control.checked = false;
    control.listener({ currentTarget: control, target: control });
    await quickSettingsActionQueue;
    return { order, maxActive, finalState };
  })();
`, context);

resultPromise.then(({ order, maxActive, finalState }) => {
  assert.equal(maxActive, 1, 'Rapid quick-toggle operations must never overlap');
  assert.deepEqual(Array.from(order), [
    'start:false', 'end:false', 'start:true', 'end:true', 'start:false', 'end:false'
  ], 'Rapid toggles must apply in the exact user-click order');
  assert.equal(finalState, false, 'The last quick-toggle request must remain the final state');

  const quickCssStart = css.lastIndexOf('5.2.105 — reliable Quick Settings activation in both themes.');
  assert.notEqual(quickCssStart, -1, 'Final Quick Settings interaction styles must be present');
  const quickCss = css.slice(quickCssStart);
  assert.match(quickCss, /#quickSettingsPanel \.quick-setting-toggle input\[type="checkbox"\][\s\S]*?pointer-events:\s*none\s*!important/, 'Quick switches must use native label activation, not an unreliable full-size overlay');
  assert.match(quickCss, /body\[data-theme="light"\] #quickSettingsPanel \.quick-setting-toggle input\[type="checkbox"\]:checked/, 'ON state must be styled in light theme');
  assert.match(quickCss, /#quickSettingsPanel \.quick-setting-toggle input\[type="checkbox"\]:checked/, 'ON state must be styled in dark theme too');
  assert.match(quickCss, /prefers-reduced-motion[\s\S]*?transition-duration:\s*130ms/, 'Reduced-motion mode must keep visible state feedback');
  assert.equal(pkg.version, '5.2.105');
  assert.equal(manifest.version, '5.2.105');
  console.log(`PASS quick-settings-reliable-actions: ${ids.length} controls, full-card activation, serialized rapid clicks, both themes, unchanged version.`);
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
