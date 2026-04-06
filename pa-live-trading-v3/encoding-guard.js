const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { KNOWN_MOJIBAKE_TOKENS } = require('./runtime-text');

const PROJECT_ROOT = __dirname;
const REPO_ROOT = path.resolve(PROJECT_ROOT, '..');
const PROJECT_PREFIX = path.basename(PROJECT_ROOT);
const DEFAULT_ALLOWLIST_PATH = path.join(PROJECT_ROOT, 'encoding-guard.allowlist.json');
const DEFAULT_HOOKS_PATH = '.githooks';

const TEXT_EXTENSIONS = new Set([
  '.js',
  '.json',
  '.md',
  '.txt',
  '.csv',
  '.sh',
  '.yml',
  '.yaml',
  '.ps1',
  '.bat',
]);

const MOJIBAKE_MARKERS = [
  ...KNOWN_MOJIBAKE_TOKENS,
  '\u20ac\ufffd',
  '\u7f02\u54c4\u76af\u0020\u0053\u0051\u004c\u0069\u0074\u0065\u0020\u93c1\u7248\u5d41\u6434',
  '\u6d5c\u3086\u69d7\u93cd\u7a3f\u7e3e\u9474\u6c2d\u6e70\u7487\ue15f\u7876\u59ab\u20ac\u93cc\u30e5\u3051\u7490',
  '\u59af\u2103\u5ad9\u9429\u6a40\u53a4\u7f03\ue1be\u5df1\u704f',
  '\u7487\u8bf2\u5f47\u93b4\u681c\u02c9\u69bb',
];

function normalizeRelPath(relPath) {
  return relPath.replace(/\\/g, '/');
}

function createEmptyAllowlist() {
  return {
    heuristicPathAllowlist: new Set(),
  };
}

function loadAllowlist(filePath = DEFAULT_ALLOWLIST_PATH) {
  if (!fs.existsSync(filePath)) {
    return createEmptyAllowlist();
  }

  const rawText = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const raw = JSON.parse(rawText);
  const allowlist = createEmptyAllowlist();
  for (const entry of raw.heuristicPathAllowlist || []) {
    allowlist.heuristicPathAllowlist.add(normalizeRelPath(entry));
  }
  return allowlist;
}

function isTextCandidate(relPath) {
  const normalized = normalizeRelPath(relPath);
  if (!normalized.startsWith(`${PROJECT_PREFIX}/`)) {
    return false;
  }
  if (normalized.includes('/node_modules/')) {
    return false;
  }
  const ext = path.posix.extname(normalized).toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

function selectFilesForScan({ trackedFiles, stagedFiles, stagedOnly }) {
  const base = stagedOnly ? stagedFiles : trackedFiles;
  return base
    .map(normalizeRelPath)
    .filter((relPath) => isTextCandidate(relPath))
    .filter((relPath, index, list) => list.indexOf(relPath) === index);
}

function detectMojibakeToken(value) {
  return MOJIBAKE_MARKERS.find((token) => value.includes(token)) || null;
}

function detectFileIssues(relPath, buffer, { allowlist = createEmptyAllowlist() } = {}) {
  const issues = [];
  const normalizedPath = normalizeRelPath(relPath);
  const basename = path.posix.basename(normalizedPath);

  const filenameToken = detectMojibakeToken(basename);
  if (filenameToken && !allowlist.heuristicPathAllowlist.has(normalizedPath)) {
    issues.push({
      type: 'mojibake-filename',
      sample: filenameToken,
      path: normalizedPath,
    });
  }

  let contentBuffer = buffer;
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    issues.push({ type: 'bom', path: normalizedPath });
    contentBuffer = buffer.subarray(3);
  }

  let text = '';
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(contentBuffer);
  } catch (error) {
    issues.push({
      type: 'invalid-utf8',
      path: normalizedPath,
      sample: error.message,
    });
    return issues;
  }

  if (text.includes('\u0000')) {
    issues.push({ type: 'nul-byte', path: normalizedPath });
  }
  if (text.includes('\uFFFD')) {
    issues.push({ type: 'replacement-char', path: normalizedPath });
  }

  const mojibakeToken = detectMojibakeToken(text);
  if (mojibakeToken && !allowlist.heuristicPathAllowlist.has(normalizedPath)) {
    issues.push({
      type: 'mojibake-content',
      path: normalizedPath,
      sample: mojibakeToken,
    });
  }

  return issues;
}

function assertHookInstallable(currentHooksPath, desiredHooksPath, repoRoot = REPO_ROOT) {
  const normalizedCurrent = (currentHooksPath || '').trim();
  if (!normalizedCurrent) {
    return;
  }

  const desiredAbsolute = path.resolve(repoRoot, desiredHooksPath);
  const currentAbsolute = path.resolve(repoRoot, normalizedCurrent);
  if (
    normalizedCurrent === desiredHooksPath ||
    currentAbsolute.toLowerCase() === desiredAbsolute.toLowerCase()
  ) {
    return;
  }

  throw new Error(`检测到现有 core.hooksPath=${normalizedCurrent}，不会静默覆盖。请先人工处理后再安装仓库门禁。`);
}

function runGit(args, { encoding = null, repoRoot = REPO_ROOT } = {}) {
  return execFileSync('git', ['-C', repoRoot, ...args], {
    encoding,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function tryRunGit(args, { encoding = null, repoRoot = REPO_ROOT } = {}) {
  try {
    return {
      ok: true,
      output: runGit(args, { encoding, repoRoot }),
    };
  } catch (error) {
    return {
      ok: false,
      error,
    };
  }
}

function listProjectFiles() {
  const files = [];

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      files.push(normalizeRelPath(path.relative(REPO_ROOT, fullPath)));
    }
  }

  walk(PROJECT_ROOT);
  return files;
}

function listTrackedFiles(repoRoot = REPO_ROOT, projectPrefix = PROJECT_PREFIX) {
  const output = runGit(['ls-files', '-z', projectPrefix], { repoRoot });
  return output
    .toString('utf8')
    .split('\u0000')
    .filter(Boolean);
}

function listStagedFiles(repoRoot = REPO_ROOT, projectPrefix = PROJECT_PREFIX) {
  const output = runGit(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z', '--', projectPrefix], { repoRoot });
  return output
    .toString('utf8')
    .split('\u0000')
    .filter(Boolean);
}

function installHook() {
  const currentHooksPathResult = tryRunGit(['config', '--get', 'core.hooksPath'], { encoding: 'utf8' });
  const currentHooksPath = currentHooksPathResult.ok ? currentHooksPathResult.output.trim() : '';
  assertHookInstallable(currentHooksPath, DEFAULT_HOOKS_PATH, REPO_ROOT);
  if (currentHooksPath === DEFAULT_HOOKS_PATH) {
    return { changed: false, hooksPath: DEFAULT_HOOKS_PATH };
  }
  runGit(['config', 'core.hooksPath', DEFAULT_HOOKS_PATH], { encoding: 'utf8' });
  return { changed: true, hooksPath: DEFAULT_HOOKS_PATH };
}

function formatIssues(issues) {
  return issues
    .map((issue) => {
      const detail = issue.sample ? ` (${issue.sample})` : '';
      return `- ${issue.path}: ${issue.type}${detail}`;
    })
    .join('\n');
}

function parseArgs(argv) {
  return {
    stagedOnly: argv.includes('--staged'),
    installHook: argv.includes('--install-hook'),
  };
}

function runCheck({
  stagedOnly,
  allowlistPath = DEFAULT_ALLOWLIST_PATH,
  repoRoot = REPO_ROOT,
  projectPrefix = PROJECT_PREFIX,
  trackedFiles = null,
  stagedFiles = null,
} = {}) {
  const trackedFilesToScan = trackedFiles || listTrackedFiles(repoRoot, projectPrefix);
  const stagedFilesToScan = stagedFiles || listStagedFiles(repoRoot, projectPrefix);
  const targets = selectFilesForScan({
    trackedFiles: trackedFilesToScan,
    stagedFiles: stagedFilesToScan,
    stagedOnly,
  }).filter((relPath) => fs.existsSync(path.join(repoRoot, relPath)));
  const allowlist = loadAllowlist(allowlistPath);
  const issues = [];

  for (const relPath of targets) {
    const absPath = path.join(repoRoot, relPath);
    const buffer = fs.readFileSync(absPath);
    issues.push(...detectFileIssues(relPath, buffer, { allowlist }));
  }

  return {
    ok: issues.length === 0,
    issues,
    scannedFiles: targets,
  };
}

function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);

  if (options.installHook) {
    const result = installHook();
    if (result.changed) {
      console.log(`已安装仓库 hook：core.hooksPath=${result.hooksPath}`);
    } else {
      console.log(`仓库 hook 已安装：core.hooksPath=${result.hooksPath}`);
    }
    return 0;
  }

  const result = runCheck({ stagedOnly: options.stagedOnly });
  if (!result.ok) {
    console.error('检测到编码问题：');
    console.error(formatIssues(result.issues));
    return 1;
  }

  console.log(`编码检查通过：${result.scannedFiles.length} 个文件`);
  return 0;
}

module.exports = {
  DEFAULT_ALLOWLIST_PATH,
  DEFAULT_HOOKS_PATH,
  PROJECT_PREFIX,
  TEXT_EXTENSIONS,
  MOJIBAKE_MARKERS,
  assertHookInstallable,
  createEmptyAllowlist,
  detectFileIssues,
  formatIssues,
  isTextCandidate,
  listProjectFiles,
  listStagedFiles,
  listTrackedFiles,
  loadAllowlist,
  main,
  parseArgs,
  runCheck,
  selectFilesForScan,
};

if (require.main === module) {
  process.exitCode = main();
}
