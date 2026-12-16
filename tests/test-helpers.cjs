'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function readProjectFile(relativePath) {
  return fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
}

function loadScripts(relativePaths, globals = {}) {
  const sandbox = {
    console,
    Date,
    Map,
    Set,
    Math,
    Number,
    Array,
    Object,
    String,
    Boolean,
    JSON,
    RegExp,
    URL,
    Error,
    TypeError,
    RangeError,
    Float32Array,
    Float64Array,
    Uint8Array,
    Int16Array,
    ...globals
  };
  vm.createContext(sandbox);
  for (const relativePath of relativePaths) {
    vm.runInContext(readProjectFile(relativePath), sandbox, { filename: relativePath, timeout: 3000 });
  }
  return sandbox;
}

module.exports = { projectRoot, readProjectFile, loadScripts };
