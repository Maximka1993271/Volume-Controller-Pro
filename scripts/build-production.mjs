import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectCandidates = [
  path.resolve(scriptDir, '..'),
  path.resolve(scriptDir, '..', '..')
];
let projectDir = null;
for (const candidate of projectCandidates) {
  try {
    await fs.access(path.join(candidate, 'manifest.json'));
    projectDir = candidate;
    break;
  } catch {
    // This script can live in either /scripts or /developer/scripts.
  }
}
if (!projectDir) throw new Error('Could not locate the extension project root (manifest.json not found).');
const parentDir = path.dirname(projectDir);
const projectName = path.basename(projectDir);
const manifestPath = path.join(projectDir, 'manifest.json');
const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
const version = manifest.version;
if (!/^\d+\.\d+\.\d+$/.test(version || '')) throw new Error('manifest.json contains an invalid extension version.');
const defaultOutput = path.join(parentDir, `Volume_Controller_Pro_${version}_production.zip`);
const outputArgIndex = process.argv.indexOf('--output');
const outputZip = outputArgIndex >= 0 && process.argv[outputArgIndex + 1]
  ? path.resolve(process.argv[outputArgIndex + 1])
  : defaultOutput;
const minifyRequested = process.argv.includes('--minify');
const noMinify = !minifyRequested;
let minify = null;
if (minifyRequested) {
  try {
    ({ minify } = await import('terser'));
  } catch (error) {
    throw new Error(`Optional Terser minification was requested but Terser is not installed. Use the dependency-free default build, or install terser@5.44.0 locally.\n${error.message}`);
  }
}

const EXCLUDED_DIRS = new Set(['developer', 'tests', 'scripts', '.github', '.git', 'node_modules', '__pycache__', 'Screenshot', 'screenshots']);
const EXCLUDED_FILES = new Set([
  'Claude_Volume_Controller_Pro_Audit_Report.txt',
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'requirements-e2e.txt',
  'CHANGELOG.md',
  'Full Readme.md'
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
  const entries = (await fs.readdir(sourceDir, { withFileTypes: true }))
    .sort((left, right) => left.name.localeCompare(right.name, 'en')); 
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

// Normalize ZIP input metadata so identical source trees produce byte-identical archives.
async function normalizeProductionTreeMetadata(dir) {
  const fixedTime = new Date('1980-01-01T00:00:00.000Z');
  const entries = (await fs.readdir(dir, { withFileTypes: true }))
    .sort((left, right) => left.name.localeCompare(right.name, 'en'));
  for (const entry of entries) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await normalizeProductionTreeMetadata(target);
      await fs.chmod(target, 0o755);
    } else if (entry.isFile()) {
      await fs.chmod(target, 0o644);
    }
    await fs.utimes(target, fixedTime, fixedTime);
  }
  await fs.utimes(dir, fixedTime, fixedTime);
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
  await normalizeProductionTreeMetadata(stagedProject);
  if (!(await fs.stat(path.join(stagedProject, 'manifest.json')).catch(() => null))) {
    throw new Error('Production staging folder is missing manifest.json at its root.');
  }
  const jsFiles = await listRuntimeJs(stagedProject);
  let originalBytes = 0;
  let minifiedBytes = 0;

  for (const relativeFile of jsFiles) {
    const filePath = path.join(stagedProject, relativeFile);
    const source = await fs.readFile(filePath, 'utf8');
    originalBytes += Buffer.byteLength(source);

    if (noMinify) {
      checkSyntax(filePath);
      minifiedBytes += Buffer.byteLength(source);
      continue;
    }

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
  if (!noMinify && minifiedBytes >= originalBytes) {
    throw new Error(`Minification did not reduce JavaScript size (${originalBytes} -> ${minifiedBytes} bytes).`);
  }

  await fs.mkdir(path.dirname(outputZip), { recursive: true });
  await fs.rm(outputZip, { force: true });
  const zip = spawnSync('zip', ['-X', '-q', '-r', outputZip, projectName], {
    cwd: tempRoot,
    encoding: 'utf8',
    env: { ...process.env, TZ: 'UTC' }
  });
  if (zip.status !== 0) throw new Error(`zip failed: ${zip.stderr || zip.stdout}`);

  const verify = spawnSync('unzip', ['-t', outputZip], { encoding: 'utf8' });
  if (verify.status !== 0) throw new Error(`ZIP integrity check failed: ${verify.stderr || verify.stdout}`);
  const listing = spawnSync('unzip', ['-Z1', outputZip], { encoding: 'utf8' });
  if (listing.status !== 0) throw new Error(`Could not inspect production ZIP: ${listing.stderr || listing.stdout}`);
  const entries = listing.stdout.split(/\r?\n/).filter(Boolean);
  const requiredManifest = `${projectName}/manifest.json`;
  if (!entries.includes(requiredManifest)) throw new Error(`Production ZIP must contain ${requiredManifest} at the package root.`);
  const forbidden = entries.filter((entry) => /^(?:[^/]+\/)?(?:developer|tests|scripts|\.github)\//.test(entry) || /(?:^|\/)(?:CHANGELOG|Full Readme)\.md$/.test(entry));
  if (forbidden.length) throw new Error(`Production ZIP contains development or duplicate documentation files: ${forbidden.join(', ')}`);

  const reduction = noMinify ? '0.0' : ((1 - minifiedBytes / originalBytes) * 100).toFixed(1);
  console.log(`Production package created: ${outputZip}`);
  if (noMinify) {
    console.log(`Validated and packaged ${jsFiles.length} runtime JavaScript files without minification (${originalBytes} bytes).`);
  } else {
    console.log(`Minified ${jsFiles.length} runtime JavaScript files: ${originalBytes} -> ${minifiedBytes} bytes (${reduction}% reduction).`);
  }
  console.log(`Production ZIP root verified: ${projectName}/manifest.json`);
  console.log('ZIP timestamps, permissions and traversal order normalized for reproducible output.');
  console.log('Excluded developer tooling and historical documentation verified.');
  console.log('JavaScript syntax and ZIP integrity checks passed.');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
