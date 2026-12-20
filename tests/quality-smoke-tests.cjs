'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { projectRoot, readProjectFile } = require('./test-helpers.cjs');

const manifest = JSON.parse(readProjectFile('manifest.json'));
const packageJson = JSON.parse(readProjectFile('package.json'));
const html = readProjectFile('popup.html');
const popupJs = readProjectFile('popup.js');
const popupCss = readProjectFile('popup.css');
const readme = readProjectFile('README.md');
const packageLock = JSON.parse(readProjectFile('package-lock.json'));
const ciWorkflow = readProjectFile('.github/workflows/ci.yml');

assert.equal(manifest.manifest_version, 3, 'the extension must remain Manifest V3');
assert.equal(manifest.version, packageJson.version, 'manifest and package versions must match');
assert.equal(packageLock.lockfileVersion, 3, 'npm lockfile must use v3');
assert.equal(packageLock.version, packageJson.version, 'lockfile and package versions must match');
assert.deepEqual(packageLock.packages[''].engines, packageJson.engines, 'lockfile must pin the root Node engine contract');
assert.deepEqual(packageJson.dependencies || {}, {}, 'the extension build should not introduce runtime npm dependencies');
assert.deepEqual(packageJson.devDependencies || {}, {}, 'the default reproducible build should not depend on optional minifiers');
assert.match(ciWorkflow, /actions\/checkout@v6/);
assert.match(ciWorkflow, /actions\/setup-node@v7/);
assert.match(ciWorkflow, /npm ci/);
assert.match(ciWorkflow, /npm run test:all/);
assert.match(ciWorkflow, /npm run build:production:zip/);
assert.match(ciWorkflow, /actions\/upload-artifact@v7/);
const buildScriptPath = fs.existsSync(path.join(projectRoot, 'developer', 'scripts', 'build-production.mjs'))
  ? 'developer/scripts/build-production.mjs'
  : 'scripts/build-production.mjs';
assert.ok(fs.existsSync(path.join(projectRoot, buildScriptPath)), 'production build script must exist in the active repository layout');
assert.match(readProjectFile(buildScriptPath), /\.github/, 'production builds must exclude CI workflow files');
assert.match(readProjectFile(buildScriptPath), /'Screenshot'/, 'production builds must exclude repository screenshots');
assert.match(packageJson.version, /^\d+\.\d+\.\d+$/, 'package metadata must contain a valid release version');
assert.match(readme, /Microsoft Edge/);
assert.match(readme, /Microsoft Edge 159\.0\.4402\.55/);
assert.match(readme, /npm run test:all/);
assert.match(readme, /ручн|Ручн/);
assert.match(readme, /не заменяют ручную приёмку/);
assert.equal(packageJson.scripts.test, 'npm run test:all', 'npm test should run the full regression suite');
assert.match(packageJson.scripts['test:all'], /audio-path-regression-tests\.cjs/);
assert.match(packageJson.scripts['test:all'], /volume-persistence-race-tests\.cjs/);
assert.match(packageJson.scripts['test:all'], /capture-lifecycle-regression-tests\.cjs/);
assert.match(packageJson.scripts['test:all'], /profile-presets-light-theme-tests\.cjs/);
assert.match(packageJson.scripts['test:all'], /profiles-reserve-light-theme-tests\.cjs/);
assert.match(packageJson.scripts['test:all'], /ab-audio-controls-light-theme-tests\.cjs/);
assert.ok(fs.existsSync(path.join(projectRoot, 'LICENSE')), 'LICENSE must exist');
const executableTests = fs.readdirSync(path.join(projectRoot, 'tests')).filter((name) => name.endsWith('.cjs') && name !== 'test-helpers.cjs');
for (const testFile of executableTests) assert.ok(packageJson.scripts['test:all'].includes(`tests/${testFile}`), `test:all must include ${testFile}`);
assert.match(html, new RegExp(`<span id="extensionVersion">${manifest.version.replaceAll('.', '\\.')}<\\/span>`), 'HTML fallback version must match the manifest');

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(new Set(ids).size, ids.length, 'popup markup must not contain duplicate IDs');
const idSet = new Set(ids);
for (const match of popupJs.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) {
  assert.ok(idSet.has(match[1]), `popup.js references missing element #${match[1]}`);
}

const scriptSources = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map((match) => match[1]);
assert.ok(scriptSources.every((source) => !/^https?:\/\//i.test(source)), 'extension popup must not load remote JavaScript');
assert.doesNotMatch(html, /\bon(?:click|change|input|submit|load|error)\s*=/i, 'popup markup must not use inline event handlers');

const localReferences = [...html.matchAll(/\b(?:src|href)="([^"#]+)"/g)]
  .map((match) => match[1])
  .filter((value) => !/^https?:\/\//i.test(value) && !/^data:/i.test(value));
for (const reference of localReferences) {
  assert.ok(fs.existsSync(path.join(projectRoot, reference)), `missing local popup resource: ${reference}`);
}

const locales = {};
for (const language of ['en', 'ru', 'uk']) {
  locales[language] = JSON.parse(readProjectFile(`lang/${language}.json`));
}
const localeKeys = Object.fromEntries(Object.entries(locales).map(([name, dictionary]) => [name, new Set(Object.keys(dictionary))]));
for (const language of ['ru', 'uk']) {
  assert.deepEqual([...localeKeys[language]].sort(), [...localeKeys.en].sort(), `${language} locale keys must match English`);
}
const htmlTranslationKeys = new Set();
for (const match of html.matchAll(/\bdata-i18n(?:-[a-z-]+)?="([^"]+)"/g)) htmlTranslationKeys.add(match[1]);
for (const key of htmlTranslationKeys) {
  for (const [language, dictionary] of Object.entries(locales)) {
    assert.ok(Object.hasOwn(dictionary, key), `translation key '${key}' is missing from ${language}`);
  }
}
for (const match of popupJs.matchAll(/\bt\(['"]([^'"]+)['"]/g)) {
  for (const [language, dictionary] of Object.entries(locales)) {
    assert.ok(Object.hasOwn(dictionary, match[1]), `popup.js translation '${match[1]}' is missing from ${language}`);
  }
}

const settingsPanelStart = html.indexOf('<section id="settingsPanel"');
const mainContentStart = html.indexOf('<main id="mainContent"');
assert.ok(settingsPanelStart >= 0 && mainContentStart > settingsPanelStart, 'settings must be a separate view before the dashboard markup');
const settingsMarkup = html.slice(settingsPanelStart, mainContentStart);
assert.ok(settingsMarkup.includes('id="settingsSearchInput"'), 'settings search must be inside the settings view');
assert.ok(settingsMarkup.includes('id="processedOutputBoostSlider"'), 'processed output boost must remain in settings');
assert.ok(settingsMarkup.indexOf('id="settingsSearchInput"') < settingsMarkup.indexOf('class="settings-category-menu"'), 'settings search must precede category sections');
assert.match(popupCss, /body\.settings-only-mode\s+#mainContent|body\.settings-only-mode\s+#showcasePreviewRibbon[\s\S]*?#mainContent\s*\{\s*display:\s*none\s*!important/s, 'settings-only mode must hide the dashboard');
const earlyPreferencesCall = popupJs.search(/^\s*setSettingsPreferencesReady\(false\);/m);
assert.ok(earlyPreferencesCall > 0 && popupJs.indexOf("const processedOutputBoostSlider") < earlyPreferencesCall, 'processed-output slider reference must be declared before early preference initialization');

for (const [name, script] of Object.entries(packageJson.scripts)) {
  const matches = [...script.matchAll(/tests\/([a-z0-9-]+\.cjs)/g)];
  for (const match of matches) {
    assert.ok(fs.existsSync(path.join(projectRoot, 'tests', match[1])), `package script '${name}' points to missing ${match[1]}`);
  }
}

console.log(`PASS quality-smoke: manifest ${manifest.version}, ${ids.length} unique IDs, ${htmlTranslationKeys.size} markup translation keys, three locales, settings structure`);
