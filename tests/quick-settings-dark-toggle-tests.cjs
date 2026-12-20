'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'design-refresh.css'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

const quickPanel = html.match(/<section\b(?=[^>]*id="quickSettingsPanel")[\s\S]*?<\/section>/);
assert.ok(quickPanel, 'Quick Settings panel must exist');
const quickToggles = [...quickPanel[0].matchAll(/<label\b(?=[^>]*class="[^"]*\bquick-setting-toggle\b[^"]*")[^>]*>([\s\S]*?)<\/label>/g)];
assert.ok(quickToggles.length >= 7, `Expected at least 7 quick setting switches, got ${quickToggles.length}`);
for (const [index, match] of quickToggles.entries()) {
  assert.match(match[1], /<input\b(?=[^>]*type="checkbox")/i, `Quick switch ${index + 1} must use a native checkbox`);
  assert.match(match[1], /class="toggle-slider"/, `Quick switch ${index + 1} must retain its visual track`);
}

const start = css.lastIndexOf('5.2.105 — Quick Settings switches: dark-theme contrast and precise hit targets.');
assert.notEqual(start, -1, 'The dark-theme Quick Settings switch layer must be present at the end of design-refresh.css');
const layer = css.slice(start);
assert.match(layer, /body:not\(\[data-theme="light"\]\) #quickSettingsPanel \.quick-setting-toggle/, 'Fix must apply only to dark mode Quick Settings switches');
assert.match(layer, /border:\s*1px solid #64748b/, 'OFF switch track must have a clearly visible dark-theme border');
assert.match(layer, /background:\s*linear-gradient\(105deg, #0891b2 0%, #2563eb 55%, #6366f1 100%\)/, 'ON switch track must use a high-contrast accent');
assert.match(layer, /:checked\s*\+\s*\.toggle-slider::after\s*\{[^}]*translate3d\(14px,0,0\)/s, 'ON thumb must travel within the compact 36px track');
assert.match(layer, /input\[type="checkbox"\]:focus-visible\s*\+\s*\.toggle-slider/, 'Keyboard focus must remain visible');
assert.match(layer, /input\[type="checkbox"\]:disabled/, 'Disabled quick switches must retain disabled behavior');
assert.match(layer, /input\[type="checkbox"\]\s*\{[^}]*width:\s*100%[^}]*height:\s*100%/s, 'Native checkbox must cover the complete hit area');
assert.match(html, /id="quickCompressorToggle"/); // Keep the existing runtime control IDs intact.
assert.equal(pkg.version, '5.2.105', 'Package version must remain unchanged');
assert.equal(manifest.version, '5.2.105', 'Extension version must remain unchanged');

console.log(`PASS quick-settings-dark-toggles: ${quickToggles.length} native switches, contrast, hit targets, keyboard focus, and disabled state.`);
