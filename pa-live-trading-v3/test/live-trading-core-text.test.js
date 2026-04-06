const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CORE_PATH = path.join(__dirname, '..', 'live-trading-core-dual.js');

function readCoreSource() {
  return fs.readFileSync(CORE_PATH, 'utf8');
}

test('core failure-path log messages stay readable in the source', () => {
  const source = readCoreSource();

  assert.match(source, /\u68c0\u67e5\u5931\u8d25\uff08\u91cd\u8bd5/);
  assert.match(source, /\u68c0\u67e5\u6700\u7ec8\u5931\u8d25/);
  assert.match(source, /\u901a\u77e5\u6587\u4ef6\u5df2\u6e05\u7406\uff0c\u4fdd\u7559\u6700\u8fd11000\u6761/);
  assert.match(source, /\u72b6\u6001\u4fdd\u5b58\u5931\u8d25/);
  assert.match(source, /\u72b6\u6001\u5df2\u6062\u590d/);
  assert.match(source, /\u72b6\u6001\u6062\u590d\u5931\u8d25/);

  assert.doesNotMatch(source, /\u59ab\u20ac\u93cc\u30e5\u3051\u7490/);
  assert.doesNotMatch(source, /\u59ab\u20ac\u93cc\u30e6\u6e36\u7f01\u581d\u3051\u7490/);
  assert.doesNotMatch(source, /\u95ab\u6c31\u7161\u93c2\u56e6\u6b22\u5bb8\u53c9\u7afb\u941e/);
  assert.doesNotMatch(source, /\u9418\u8235\u20ac\u4f78\u51e1\u93ad\u3220\ue632/);
  assert.doesNotMatch(source, /\u9418\u8235\u20ac\u4f79\u4eee\u6fb6\u5d85\u3051\u7490/);
});
