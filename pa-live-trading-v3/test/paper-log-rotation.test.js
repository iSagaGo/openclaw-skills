const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { rotateLogFiles } = require('../scripts/windows/paper-service-lib');

test('rotateLogFiles archives existing logs and recreates empty active files', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-log-rotation-'));
  const coreLog = path.join(tempDir, 'live-trading.log');
  const serviceLog = path.join(tempDir, 'paper-service.log');
  const webLog = path.join(tempDir, 'paper-web.log');

  fs.writeFileSync(coreLog, 'core\n', 'utf8');
  fs.writeFileSync(serviceLog, 'service\n', 'utf8');
  fs.writeFileSync(webLog, 'web\n', 'utf8');

  const result = rotateLogFiles([coreLog, serviceLog, webLog], {
    now: new Date('2026-04-06T03:04:05.000Z'),
  });

  assert.equal(fs.readFileSync(coreLog, 'utf8'), '');
  assert.equal(fs.readFileSync(serviceLog, 'utf8'), '');
  assert.equal(fs.readFileSync(webLog, 'utf8'), '');
  assert.match(result[0].archivedPath, /live-trading\.log\.bak-20260406-030405$/);
  assert.equal(fs.readFileSync(result[0].archivedPath, 'utf8'), 'core\n');
  assert.equal(fs.readFileSync(result[1].archivedPath, 'utf8'), 'service\n');
  assert.equal(fs.readFileSync(result[2].archivedPath, 'utf8'), 'web\n');
});
