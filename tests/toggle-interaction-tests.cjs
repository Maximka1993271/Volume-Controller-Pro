const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'design-refresh.css'), 'utf8');
const popupCss = fs.readFileSync(path.join(root, 'popup.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const toggleMarkup = [...html.matchAll(/<label\b[^>]*class="[^"]*\btoggle\b[^"]*"[^>]*>[\s\S]*?<\/label>/g)].map((m) => m[0]);
assert.ok(toggleMarkup.length >= 20, `Expected a broad set of switch controls; found ${toggleMarkup.length}`);
for (const [index, block] of toggleMarkup.entries()) {
  assert.match(block, /<input\b(?=[^>]*\btype="checkbox")/i, `Toggle ${index + 1} must contain a native checkbox`);
  assert.match(block, /class="[^"]*\btoggle-slider\b/i, `Toggle ${index + 1} must contain its decorative track`);
}

const fixStart = css.lastIndexOf('5.2.105 — reliable switch hit area and native checkbox interaction');
assert.notEqual(fixStart, -1, 'The reliable switch-interaction layer must be present at the end of design-refresh.css');
const switchFix = css.slice(fixStart);
assert.match(switchFix, /\.toggle\s*\{[^}]*position:\s*relative/s, 'Switch labels must anchor the invisible native control');
assert.match(switchFix, /\.toggle input\[type="checkbox"\]\s*\{[^}]*inset:\s*0[^}]*pointer-events:\s*auto\s*!important/s, 'The native checkbox must cover the complete switch hit area');
assert.match(switchFix, /\.toggle-slider,\s*\.toggle-slider::after\s*\{\s*pointer-events:\s*none;?\s*\}/s, 'Decorative switch layers must not intercept clicks');
assert.match(switchFix, /:focus-visible\s*\+\s*\.toggle-slider/, 'Keyboard focus must remain visible');
assert.match(switchFix, /:disabled/, 'Disabled switches must keep their disabled cursor state');
assert.match(popupCss, /\.toggle input:checked\s*\+\s*\.toggle-slider/, 'Checked state must still drive the visual switch state');
assert.match(js, /addEventListener\('change'/, 'The application must retain native checkbox change handlers');
assert.equal(manifest.version, '5.2.105', 'Manifest version must remain unchanged');
assert.equal(pkg.version, '5.2.105', 'Package version must remain unchanged');

console.log(`Toggle interaction regression tests passed (${toggleMarkup.length} native switch controls; version ${manifest.version}).`);
