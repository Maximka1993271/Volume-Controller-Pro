import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { minify } from 'terser';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(scriptDir, '..');
const parentDir = path.dirname(projectDir);
const projectName = path.basename(projectDir);
const defaultOutput = path.join(parentDir, 'Volume_Controller_Pro_5.2.85_production.zip');
const outputArgIndex = process.argv.indexOf('--output');
const outputZip = outputArgIndex >= 0 && process.argv[outputArgIndex + 1]
  ? path.resolve(process.argv[outputArgIndex + 1])
  : defaultOutput;

const EXCLUDED_DIRS = new Set(['tests', 'scripts', '.git', 'node_modules']);
const EXCLUDED_FILES = new Set([
  'Claude_Volume_Controller_Pro_Audit_Report.txt',
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'requirements-e2e.txt'
]);

async function listRuntimeJs(dir, relative = '') {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      results.push(...await listRuntimeJs(path.join(dir, entry.name), path.join(relative, entry.name)));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(path.join(relative, entry.name));
    }
  }
  return results;
}

async function copyProductionTree(sourceDir, targetDir) {
  await fs.mkdir(targetDir, { recursive: true });
  const entries = await fs.readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && EXCLUDED_DIRS.has(entry.name)) continue;
    if (entry.isFile() && EXCLUDED_FILES.has(entry.name)) continue;
    const source = path.join(sourceDir, entry.name);
    const target = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      await copyProductionTree(source, target);
    } else if (entry.isFile()) {
      await fs.copyFile(source, target);
    }
  }
}

function checkSyntax(filePath) {
  const result = spawnSync(process.execPath, ['--check', filePath], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`Syntax validation failed for ${path.relative(projectDir, filePath)}:\n${result.stderr || result.stdout}`);
  }
}

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'vcp-prod-'));
const stagedProject = path.join(tempRoot, projectName);

try {
  await copyProductionTree(projectDir, stagedProject);
  const jsFiles = await listRuntimeJs(stagedProject);
  let originalBytes = 0;
  let minifiedBytes = 0;

  for (const relativeFile of jsFiles) {
    const filePath = path.join(stagedProject, relativeFile);
    const source = await fs.readFile(filePath, 'utf8');
    originalBytes += Buffer.byteLength(source);

    const result = await minify(source, {
      ecma: 2022,
      compress: { passes: 2 },
      mangle: true,
      format: { comments: /^!/ }
    });
    if (!result.code || !result.code.trim()) {
      throw new Error(`Terser returned empty output for ${relativeFile}`);
    }

    await fs.writeFile(filePath, `${result.code}\n`, 'utf8');
    checkSyntax(filePath);
    minifiedBytes += Buffer.byteLength(result.code);
  }

  if (!jsFiles.length) throw new Error('No runtime JavaScript files were found to minify.');
  if (minifiedBytes >= originalBytes) {
    throw new Error(`Minification did not reduce JavaScript size (${originalBytes} -> ${minifiedBytes} bytes).`);
  }

  await fs.mkdir(path.dirname(outputZip), { recursive: true });
  await fs.rm(outputZip, { force: true });
  const zip = spawnSync('zip', ['-qr', outputZip, projectName], {
    cwd: tempRoot,
    encoding: 'utf8'
  });
  if (zip.status !== 0) throw new Error(`zip failed: ${zip.stderr || zip.stdout}`);

  const verify = spawnSync('unzip', ['-t', outputZip], { encoding: 'utf8' });
  if (verify.status !== 0) throw new Error(`ZIP integrity check failed: ${verify.stderr || verify.stdout}`);

  const reduction = ((1 - minifiedBytes / originalBytes) * 100).toFixed(1);
  console.log(`Production package created: ${outputZip}`);
  console.log(`Minified ${jsFiles.length} runtime JavaScript files: ${originalBytes} -> ${minifiedBytes} bytes (${reduction}% reduction).`);
  console.log('JavaScript syntax and ZIP integrity checks passed.');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
