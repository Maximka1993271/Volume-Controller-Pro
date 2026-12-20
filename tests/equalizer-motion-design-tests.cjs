'use strict';

const assert = require('node:assert/strict');
const { readProjectFile } = require('./test-helpers.cjs');

const html = readProjectFile('popup.html');
const js = readProjectFile('popup.js');
const css = `${readProjectFile('popup.css')}\n${readProjectFile('design-refresh.css')}`;
const manifest = JSON.parse(readProjectFile('manifest.json'));
const packageJson = JSON.parse(readProjectFile('package.json'));

// The three requested EQ sections and every signal readout remain present.
assert.ok(html.includes('id=\"graphicEqPanel\"'), 'graphic EQ panel must remain available');
assert.ok(html.includes('id=\"parametricEqBody\"'), 'parametric EQ disclosure body must remain available');
assert.ok(html.includes('class=\"eq-measurements-panel\"'), 'signal measurement panel must remain available');
for (const id of [
  'visualizerRmsValue', 'visualizerPeakValue', 'visualizerLufsMomentaryValue',
  'visualizerLufsShortTermValue', 'visualizerLufsIntegratedValue',
  'visualizerLraValue', 'visualizerTruePeakValue'
]) assert.ok(html.includes(`id=\"${id}\"`), `${id} must remain in the measurement panel`);

// Motion is scheduled only for expanded panels; quick reversals and reduced-motion preferences are handled.
assert.match(js, /function setAnimatedDisclosurePanel\(panel, expanded\)/);
const animationStateInit = js.indexOf('const disclosurePanelAnimations = new WeakMap();');
const earlySettingsInit = js.indexOf('setSettingsPreferencesReady(false);');
assert.ok(animationStateInit >= 0 && earlySettingsInit > animationStateInit,
  'disclosure animation state must initialize before the first top-level settings refresh');
assert.match(js, /panel\.animate\(\[/);
assert.match(js, /prefers-reduced-motion: reduce/);
assert.ok(js.includes('setAnimatedDisclosurePanel(graphicEqPanel, graphicEqExpanded)'), 'graphic EQ uses the animated disclosure helper');
assert.ok(js.includes('setAnimatedDisclosurePanel(parametricEqBody, parametricEqExpanded)'), 'parametric EQ uses the animated disclosure helper');
assert.ok(js.includes('panel.inert = !shouldExpand'), 'closed disclosure content is made inert');
assert.match(js, /previousState\.expanded === shouldExpand[\s\S]{0,500}return;/,
  'repeated UI refreshes must not restart an active disclosure animation');

// Exercise the disclosure helper: rapid UI refreshes with the same target must
// not restart the animation and leave the panel clipped at a partial height.
const vm = require('node:vm');
const helperStart = js.indexOf('function setAnimatedDisclosurePanel(panel, expanded)');
const helperEnd = js.indexOf('// EN: Highlights a changed automatic EQ value', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'disclosure helper source must be extractable');
const helperContext = {
  WeakMap,
  disclosurePanelAnimations: new WeakMap(),
  Number,
  Math,
  window: {
    getComputedStyle: () => ({ opacity: '1' }),
    matchMedia: () => ({ matches: false })
  },
  document: { hidden: false }
};
vm.runInNewContext(`${js.slice(helperStart, helperEnd)}\nthis.runDisclosure = setAnimatedDisclosurePanel;`, helperContext);
let createdAnimations = 0;
function makePanel() {
  const classes = new Set();
  return {
    hidden: true,
    inert: true,
    scrollHeight: 240,
    parentElement: null,
    style: { overflow: '', removeProperty(name) { if (name === 'overflow') this.overflow = ''; } },
    classList: {
      toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
      remove(...names) { names.forEach((name) => classes.delete(name)); },
      contains(name) { return classes.has(name); }
    },
    getBoundingClientRect() { return { height: this.hidden ? 0 : 240 }; },
    animate() {
      createdAnimations += 1;
      const animation = {
        playState: 'running',
        onfinish: null,
        cancel() { this.playState = 'idle'; },
        finish() { this.playState = 'finished'; if (typeof this.onfinish === 'function') this.onfinish(); }
      };
      this.lastAnimation = animation;
      return animation;
    }
  };
}
const disclosurePanel = makePanel();
helperContext.runDisclosure(disclosurePanel, true);
const openingAnimation = disclosurePanel.lastAnimation;
for (let i = 0; i < 25; i += 1) helperContext.runDisclosure(disclosurePanel, true);
assert.equal(createdAnimations, 1, 'repeated expanded refreshes must keep one in-flight animation');
assert.equal(disclosurePanel.hidden, false, 'expanding must expose the full panel during animation');
openingAnimation.finish();
assert.equal(disclosurePanel.hidden, false, 'finished opening must leave all content visible');
assert.equal(disclosurePanel.style.overflow, '', 'finished opening must release the temporary clipping');
helperContext.runDisclosure(disclosurePanel, false);
const closingAnimation = disclosurePanel.lastAnimation;
for (let i = 0; i < 25; i += 1) helperContext.runDisclosure(disclosurePanel, false);
assert.equal(createdAnimations, 2, 'repeated collapsed refreshes must keep one in-flight animation');
closingAnimation.finish();
assert.equal(disclosurePanel.hidden, true, 'finished closing must hide the panel cleanly');
assert.equal(disclosurePanel.inert, true, 'finished closing must make hidden controls inert');

// FFT columns and measurement tracks animate transform values, not layout dimensions.
const eqReactiveStart = js.indexOf('function updateGraphicEqReactiveMeters(');
const eqReactiveEnd = js.indexOf('function ensureGraphicEqPresetOptions(', eqReactiveStart);
const eqReactiveCode = js.slice(eqReactiveStart, eqReactiveEnd);
assert.ok(eqReactiveCode.includes("setProperty('--eq-meter-level'"), 'EQ reactive meters publish a normalized transform level');
assert.doesNotMatch(eqReactiveCode, /fill\.style\.height\s*=/, 'FFT meter updates must not trigger repeated height layout');

const levelStart = js.indexOf('function updateSpectrumLevelMeters()');
const levelEnd = js.indexOf('function updateVisualizerLiveStatus()', levelStart);
const levelCode = js.slice(levelStart, levelEnd);
assert.ok(levelCode.includes("setProperty('--meter-level'"), 'signal meters publish normalized transform values');
assert.doesNotMatch(levelCode, /\.style\.width\s*=/, 'signal meter updates must not animate width layout');

assert.match(css, /\.media-eq-meter > span\s*\{[^}]*transform:\s*scaleY\(var\(--eq-meter-level,\s*0\)\)/s);
assert.match(css, /\.eq-measurements-panel \.visualizer-level-track span\s*\{[^}]*transform:\s*scaleX\(var\(--meter-level,\s*0\)\)/s);
assert.match(css, /\.parametric-eq-body\.is-opening \.parametric-eq-row/);
assert.match(css, /@keyframes vcp-peq-row-reveal/);
assert.match(css, /\.parametric-eq-preamp-row\s*\{[^}]*display:\s*grid/);
assert.match(css, /\.parametric-eq-preamp-row input\[type="range"\]\s*\{[^}]*grid-column:\s*1 \/ -1/s);
assert.match(css, /body\[data-theme=\"light\"\] \.eq-measurements-panel/);
assert.match(css, /body\[data-theme=\"light\"\] \.parametric-eq-row/);
assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);

assert.equal(manifest.version, '5.2.105', 'extension version must not change');
assert.equal(packageJson.version, '5.2.105', 'build package version must not change');
assert.ok(packageJson.scripts['test:all'].includes('equalizer-motion-design-tests.cjs'), 'motion/design regression test must be part of test:all');

console.log('PASS equalizer-motion-design: smooth transform meters, accessible animated disclosures, unified responsive EQ styling, reduced-motion support');
