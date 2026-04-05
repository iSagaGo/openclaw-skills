const fs = require('fs');
const path = require('path');

const DEFAULT_BASELINE_ROOT = path.resolve(__dirname, 'baselines');
const DEFAULT_BASELINE_INCLUDE = Object.freeze([
  'market-data',
  'backtest-runner.js',
  'backtest-runner.baseline.js',
  'simulation-replay.js',
  'simulation-replay.baseline.js',
  'strategy-replay.js',
  'strategy-replay.baseline.js',
  'strategy-replay.optimized.js',
  'signal-template-cache.optimized.js',
  'round3-baseline-replay.js',
  'trading-engine.js',
  'trading-functions.js',
  'config-simulation.js',
  'compare-mode-presets.js',
  'parity-check.js',
  'optimization-compare.js',
  'strategy-version-compare.js',
  'package.json',
]);

function ensureEmptyDir(targetDir) {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
}

function copyEntry(sourceDir, targetDir, entry) {
  const from = path.join(sourceDir, entry);
  const to = path.join(targetDir, entry);

  if (!fs.existsSync(from)) {
    throw new Error(`Baseline source entry not found: ${from}`);
  }

  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

function createBaselineSnapshot(options = {}) {
  const name = String(options.name || '').trim();
  if (!name) {
    throw new Error('Baseline snapshot name is required');
  }

  const sourceDir = path.resolve(options.sourceDir || __dirname);
  const outputRoot = path.resolve(options.outputRoot || DEFAULT_BASELINE_ROOT);
  const include = Array.isArray(options.include) && options.include.length > 0
    ? [...options.include]
    : [...DEFAULT_BASELINE_INCLUDE];
  const baselineDir = path.join(outputRoot, name);

  ensureEmptyDir(baselineDir);
  for (const entry of include) {
    copyEntry(sourceDir, baselineDir, entry);
  }

  const manifest = {
    name,
    createdAt: new Date().toISOString(),
    sourceDir,
    baselineDir,
    include,
    ...options.metadata,
  };

  fs.writeFileSync(
    path.join(baselineDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );

  return {
    name,
    baselineDir,
    manifestPath: path.join(baselineDir, 'manifest.json'),
    include,
  };
}

function loadBaselineManifest(baselineDir) {
  const manifestPath = path.join(path.resolve(baselineDir), 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Baseline manifest not found: ${manifestPath}`);
  }
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
}

module.exports = {
  DEFAULT_BASELINE_INCLUDE,
  DEFAULT_BASELINE_ROOT,
  createBaselineSnapshot,
  loadBaselineManifest,
};
