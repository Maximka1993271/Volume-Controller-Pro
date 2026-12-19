'use strict';

const assert = require('node:assert/strict');
const { readProjectFile } = require('./test-helpers.cjs');

const html = readProjectFile('popup.html');
const navMatch = html.match(/<nav\b(?=[^>]*class="settings-category-menu")[\s\S]*?<\/nav>/);
assert.ok(navMatch, 'settings category navigation must exist');
const nav = navMatch[0];
const buttonIds = [...nav.matchAll(/<button\b[^>]*\bid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(buttonIds.filter((id) => id === 'settingsTabProfiles').length, 1, 'profiles/reserve tab must exist once');
assert.equal(buttonIds.filter((id) => id === 'settingsTabFeatures').length, 1, 'full functionality tab must exist once');
assert.equal(buttonIds[0], 'settingsTabProfiles', 'profiles/reserve must occupy the first (former Full functionality) position');
assert.equal(buttonIds.at(-1), 'settingsTabFeatures', 'full functionality must occupy the last (former Profiles and reserve) position');

for (const [tabId, category] of [['settingsTabProfiles', 'profiles'], ['settingsTabFeatures', 'features']]) {
  assert.match(nav, new RegExp(`id="${tabId}"[^>]*data-settings-category="${category}"`), `${tabId} must keep its category binding`);
  assert.ok(html.includes(`id="settingsCategory${category[0].toUpperCase()}${category.slice(1)}"`), `${category} panel must remain present`);
  assert.ok(html.includes(`aria-labelledby="${tabId}"`), `${category} panel must remain labelled by its original tab`);
}
assert.match(nav, /id="settingsTabProfiles"[^>]*data-ui-level="advanced"/, 'Profiles and reserve must keep its existing visibility level');
assert.doesNotMatch(nav, /id="settingsTabFeatures"[^>]*data-ui-level=/, 'Full functionality must retain its existing visibility');

console.log('PASS settings-category-order: Profiles and reserve first; Full functionality last; bindings preserved');
