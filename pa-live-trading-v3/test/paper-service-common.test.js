const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const COMMON_SCRIPT = path.join(PROJECT_ROOT, 'scripts', 'windows', 'paper-service-common.ps1');
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\WINDOWS', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

function runCommonExpression(expression) {
  const scriptPath = COMMON_SCRIPT.replace(/'/g, "''");
  return execFileSync(
    POWERSHELL,
    [
      '-NoLogo',
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `. '${scriptPath}'; ${expression}`,
    ],
    {
      encoding: 'utf8',
      cwd: PROJECT_ROOT,
      windowsHide: true,
    },
  ).trim();
}

test('Test-PaperShouldStopPortProcess only claims listeners with direct project ownership evidence', () => {
  const projectRoot = PROJECT_ROOT.replace(/'/g, "''");
  const markers = "@('run-paper-web.ps1','paper-console.js')";

  const staleRecordOnly = runCommonExpression(
    `$markers=${markers}; [bool](Test-PaperShouldStopPortProcess -StoppedCount 0 -CommandLine '' -ProjectRoot '${projectRoot}' -ScriptMarkers $markers)`,
  );
  assert.equal(staleRecordOnly, 'False');

  const afterStoppingWrapper = runCommonExpression(
    `$markers=${markers}; [bool](Test-PaperShouldStopPortProcess -StoppedCount 1 -CommandLine '\"C:\\\\Program Files\\\\nodejs\\\\node.exe\" C:\\\\other\\\\service.js' -ProjectRoot '${projectRoot}' -ScriptMarkers $markers)`,
  );
  assert.equal(afterStoppingWrapper, 'False');

  const ownedListener = runCommonExpression(
    `$markers=${markers}; [bool](Test-PaperShouldStopPortProcess -StoppedCount 0 -CommandLine '\"C:\\\\Program Files\\\\nodejs\\\\node.exe\" ${projectRoot}\\web-console\\paper-console.js' -ProjectRoot '${projectRoot}' -ScriptMarkers $markers)`,
  );
  assert.equal(ownedListener, 'True');
});