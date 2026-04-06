const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const guard = require('../encoding-guard');

const CLEAN_SUMMARY_PATH = 'pa-live-trading-v3/PA-Live-Trading-V3-开发总结.md';
const BROKEN_SUMMARY_PATH = `pa-live-trading-v3/PA-Live-Trading-V3-${guard.MOJIBAKE_MARKERS[0]}${guard.MOJIBAKE_MARKERS[1]}${guard.MOJIBAKE_MARKERS[2]}.md`;
const REPLACEMENT_CHAR = String.fromCharCode(0xfffd);

test('detectFileIssues accepts clean UTF-8 content and normal Chinese file names', () => {
  const issues = guard.detectFileIssues(
    CLEAN_SUMMARY_PATH,
    Buffer.from('# 自动交易系统\n\n全部正常。\n', 'utf8'),
    { allowlist: guard.createEmptyAllowlist() }
  );

  assert.deepEqual(issues, []);
});

test('detectFileIssues rejects UTF-8 BOM', () => {
  const issues = guard.detectFileIssues(
    'pa-live-trading-v3/README.md',
    Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from('# hello\n', 'utf8')]),
    { allowlist: guard.createEmptyAllowlist() }
  );

  assert.equal(issues[0].type, 'bom');
});

test('detectFileIssues rejects invalid UTF-8 bytes', () => {
  const issues = guard.detectFileIssues(
    'pa-live-trading-v3/README.md',
    Buffer.from([0xff, 0xfe, 0xfd]),
    { allowlist: guard.createEmptyAllowlist() }
  );

  assert.equal(issues[0].type, 'invalid-utf8');
});

test('detectFileIssues rejects replacement characters and mojibake content', () => {
  const issues = guard.detectFileIssues(
    'pa-live-trading-v3/README.md',
    Buffer.from(`${guard.MOJIBAKE_MARKERS[3]} Price Action ${REPLACEMENT_CHAR}BTC 1h\n`, 'utf8'),
    { allowlist: guard.createEmptyAllowlist() }
  );

  assert.deepEqual(
    issues.map((issue) => issue.type),
    ['replacement-char', 'mojibake-content']
  );
});

test('detectFileIssues rejects real mojibake samples from runtime files', () => {
  const issues = guard.detectFileIssues(
    'pa-live-trading-v3/live-trading-core-dual.js',
    Buffer.from(`console.log("${guard.MOJIBAKE_MARKERS[0]}: PA Live Trading V3 - Simulation");\n`, 'utf8'),
    { allowlist: guard.createEmptyAllowlist() }
  );

  assert.ok(issues.some((issue) => issue.type === 'mojibake-content'));
});

test('detectFileIssues rejects real mojibake samples from paper preflight errors', () => {
  const preflightToken = guard.MOJIBAKE_MARKERS.find((token) => token.includes('SQLite'));
  assert.ok(preflightToken, 'expected a preflight-specific mojibake token');

  const issues = guard.detectFileIssues(
    'pa-live-trading-v3/scripts/windows/paper-preflight.js',
    Buffer.from(`throw new Error(${preflightToken} broken preflight);\n`, 'utf8'),
    { allowlist: guard.createEmptyAllowlist() }
  );

  assert.ok(issues.some((issue) => issue.type === 'mojibake-content'));
});

test('detectFileIssues rejects mojibake file names unless allowlisted for heuristic checks', () => {
  const relPath = BROKEN_SUMMARY_PATH;

  const issues = guard.detectFileIssues(
    relPath,
    Buffer.from('# clean body\n', 'utf8'),
    { allowlist: guard.createEmptyAllowlist() }
  );
  assert.equal(issues[0].type, 'mojibake-filename');

  const allowlist = guard.createEmptyAllowlist();
  allowlist.heuristicPathAllowlist.add(relPath);
  const allowed = guard.detectFileIssues(
    relPath,
    Buffer.from('# clean body\n', 'utf8'),
    { allowlist }
  );
  assert.deepEqual(allowed, []);
});

test('selectFilesForScan respects project prefix, text file types, and staged mode', () => {
  const trackedFiles = [
    'pa-live-trading-v3/README.md',
    'pa-live-trading-v3/trading-functions.js',
    'pa-live-trading-v3/scripts/windows/start-paper.ps1',
    'pa-live-trading-v3/scripts/windows/start-paper.bat',
    'pa-live-trading-v3/package-lock.json',
    'pa-live-trading-v3/node_modules/demo/readme.md',
    'evm-toolkit/README.md',
    'pa-live-trading-v3/image.png',
  ];
  const stagedFiles = [
    'pa-live-trading-v3/trading-functions.js',
    'evm-toolkit/README.md',
  ];

  assert.deepEqual(
    guard.selectFilesForScan({ trackedFiles, stagedFiles, stagedOnly: false }),
    [
      'pa-live-trading-v3/README.md',
      'pa-live-trading-v3/trading-functions.js',
      'pa-live-trading-v3/scripts/windows/start-paper.ps1',
      'pa-live-trading-v3/scripts/windows/start-paper.bat',
      'pa-live-trading-v3/package-lock.json',
    ]
  );

  assert.deepEqual(
    guard.selectFilesForScan({ trackedFiles, stagedFiles, stagedOnly: true }),
    ['pa-live-trading-v3/trading-functions.js']
  );
});

test('loadAllowlist returns empty defaults when file is missing', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'encoding-guard-'));
  const allowlist = guard.loadAllowlist(path.join(tempDir, 'missing.json'));

  assert.deepEqual([...allowlist.heuristicPathAllowlist], []);
});

test('assertHookInstallable rejects overwriting an existing hooksPath', () => {
  assert.doesNotThrow(() => guard.assertHookInstallable('', '.githooks'));
  assert.doesNotThrow(() => guard.assertHookInstallable('.githooks', '.githooks'));
  assert.doesNotThrow(() => guard.assertHookInstallable(path.join('D:\\repo', '.githooks'), '.githooks', 'D:\\repo'));

  assert.throws(
    () => guard.assertHookInstallable('.husky', '.githooks'),
    /core\.hooksPath.*\.husky/
  );
});

test('runCheck full mode only scans tracked files and ignores untracked local drafts', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'encoding-guard-run-check-'));
  const projectRoot = path.join(tempRoot, 'pa-live-trading-v3');
  fs.mkdirSync(projectRoot, { recursive: true });

  const trackedPath = path.join(projectRoot, 'README.md');
  const untrackedPath = path.join(projectRoot, 'draft.md');
  fs.writeFileSync(trackedPath, '# clean\n', 'utf8');
  fs.writeFileSync(untrackedPath, `${guard.MOJIBAKE_MARKERS[0]} bad draft\n`, 'utf8');

  const result = guard.runCheck({
    stagedOnly: false,
    allowlistPath: path.join(tempRoot, 'missing-allowlist.json'),
    repoRoot: tempRoot,
    trackedFiles: ['pa-live-trading-v3/README.md'],
    stagedFiles: [],
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.scannedFiles, ['pa-live-trading-v3/README.md']);
});