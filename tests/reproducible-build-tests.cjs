'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { projectRoot, readProjectFile } = require('./test-helpers.cjs');

const manifest = JSON.parse(readProjectFile('manifest.json'));
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vcp-repro-build-'));
const first = path.join(tempRoot, 'first.zip');
const second = path.join(tempRoot, 'second.zip');
const buildScriptPath = fs.existsSync(path.join(projectRoot, 'developer', 'scripts', 'build-production.mjs'))
  ? path.join(projectRoot, 'developer', 'scripts', 'build-production.mjs')
  : path.join(projectRoot, 'scripts', 'build-production.mjs');

function build(output) {
  const result = spawnSync(process.execPath, [
    buildScriptPath, '--output', output
  ], { cwd: projectRoot, encoding: 'utf8', timeout: 120000 });
  assert.equal(result.status, 0, `production build must succeed:\n${result.stdout}\n${result.stderr}`);
  assert.ok(fs.existsSync(output), 'production archive must be created');
}

try {
  build(first);
  build(second);
  const firstBytes = fs.readFileSync(first);
  const secondBytes = fs.readFileSync(second);
  const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
  assert.equal(sha256(firstBytes), sha256(secondBytes), 'same source tree must produce byte-identical production ZIPs');
  assert.ok(firstBytes.length > 100_000, 'production archive must have a plausible size');
  console.log(`PASS reproducible-build: two identical version ${manifest.version} archives (${firstBytes.length} bytes, SHA-256 ${sha256(firstBytes)}).`);
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
