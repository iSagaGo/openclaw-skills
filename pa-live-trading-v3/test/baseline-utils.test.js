const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createBaselineSnapshot } = require('../baseline-utils');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('createBaselineSnapshot copies selected files and writes manifest', () => {
  const sourceDir = makeTempDir('baseline-source-');
  const outputRoot = makeTempDir('baseline-output-');

  fs.mkdirSync(path.join(sourceDir, 'nested'), { recursive: true });
  fs.writeFileSync(path.join(sourceDir, 'alpha.js'), 'module.exports = 1;\n', 'utf8');
  fs.writeFileSync(path.join(sourceDir, 'nested', 'beta.js'), 'module.exports = 2;\n', 'utf8');

  const result = createBaselineSnapshot({
    name: 'round4-start',
    sourceDir,
    outputRoot,
    include: ['alpha.js', 'nested'],
    metadata: {
      legacyDir: 'D:\\codex\\PA交易\\_tmp_legacy_180d_only',
      round: 4,
    },
  });

  assert.equal(result.name, 'round4-start');
  assert.equal(result.baselineDir, path.join(outputRoot, 'round4-start'));
  assert.equal(fs.readFileSync(path.join(result.baselineDir, 'alpha.js'), 'utf8'), 'module.exports = 1;\n');
  assert.equal(fs.readFileSync(path.join(result.baselineDir, 'nested', 'beta.js'), 'utf8'), 'module.exports = 2;\n');

  const manifestPath = path.join(result.baselineDir, 'manifest.json');
  assert.equal(fs.existsSync(manifestPath), true);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.name, 'round4-start');
  assert.equal(manifest.legacyDir, 'D:\\codex\\PA交易\\_tmp_legacy_180d_only');
  assert.equal(manifest.round, 4);
  assert.deepEqual(manifest.include.sort(), ['alpha.js', 'nested']);
});
