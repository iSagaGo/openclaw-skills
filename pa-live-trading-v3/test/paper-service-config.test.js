const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  getServiceConfigPath,
  loadServiceConfig,
} = require('../scripts/windows/paper-service-lib');

test('paper service defaults to hidden launch mode on Windows', () => {
  const projectRoot = path.resolve(__dirname, '..');
  const config = loadServiceConfig(getServiceConfigPath(projectRoot));

  assert.equal(config.launchMode, 'hidden');
  assert.equal(config.autoRecoverOnStart, true);
  assert.equal(config.webHost, '127.0.0.1');
  assert.equal(config.webPort, 8011);
});
