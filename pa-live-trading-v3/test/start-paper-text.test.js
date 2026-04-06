const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const START_SCRIPT = path.join(__dirname, '..', 'scripts', 'windows', 'start-paper.ps1');

test('start-paper surfaces startup-check failure instead of misreporting it as not-started', () => {
  const source = fs.readFileSync(START_SCRIPT, 'utf8');

  assert.match(source, /function Get-PaperStartupFailureMessage/);
  assert.match(source, /startup wait failed: startup-trigger check finished with failure/);
  assert.match(source, /Paper start failed: startup-trigger check failed/);
  assert.match(source, /cleared stale heartbeat before start/);
  assert.match(source, /'running-stale'/);
});
