'use strict';

const assert = require('node:assert/strict');
const { loadScripts, readProjectFile } = require('./test-helpers.cjs');

const sandbox = loadScripts(['shared/seasonal-config.js']);
assert.equal(sandbox.VCP_SEASONAL_CONFIG.enabled, true, 'seasonal presentation feature should remain build-enabled');

const popup = readProjectFile('popup.js');
assert.match(popup, /let holidayVisualizerModeEnabled\s*=\s*false;/, 'seasonal decoration must default to opt-in OFF');
assert.match(popup, /needsHolidayDefaultMigration\s*\?\s*false/, 'migration must not silently enable seasonal decoration');
assert.match(popup, /holidayVisualizerModeEnabled:\s*false/, 'new defaults must keep seasonal decoration disabled');

console.log('PASS seasonal-defaults: build support remains available while user opt-in defaults OFF');
