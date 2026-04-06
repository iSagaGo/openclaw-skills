const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizeKnownMojibake, STATUS_MESSAGES, WEB_COPY } = require('../runtime-text');

test('normalizeKnownMojibake repairs representative runtime log samples into readable Chinese', () => {
  const input = [
    '\u95c2\u5099\u7901\u93b2\u25cb\u6d3b Trading V3 - Simulation',
    '\u6fe0\u7535\u505b\u9421\u3129\u5d35\u6434\u3125\u78f9\u95ba\u5d8e\u705b\u951d\u5442\u65c8\u5d18\u951d\u546c\u58d5? BTCUSDT',
    '\u95c1\u8bf2\u5b69\u9854\u682d\u5d30\u93ba\u6940\u78fb\u95b9\u70ac\u67bc\u93c0\u82a5\u3044\u93c3\u5097\u62e1\u95b8\u5ea2\u5296\u9287\u52ef\u59b7\u9289\ufe40\u6b97\u940e\u6bbf\u5596\u986d\u950b\u4fca\u9411\u85c9\u03a7\u95b8\u2103\ue686\u93c1\ue048\u68bb\u6d63\u544a\u60c8\u940e\u6c3c\u53c3\u9a9e\u6130\u67e8\u7023\ue0fd\u6533\u6fe0\u7535\u59f4\u5a32\u3089\u60cc?...',
    '\u6fe0\u7889\u7d15\u934b\u6da2\ue516\u935b\ue217\u5053\u5a11\u6393\u6ac7\u95ba\u4f87\u5663\u5b95\u6ec4\u62c5\u7ecb\u6b3e\u5699\u95c2\u4f7a\u53a7\u986b\u66e2\u5d10\u59a4\u546d\u6625\u95bb\u6a3c\ue57d\u934b\u64bb\u60b7\u9417\u581d\u6688\u941f\u6ec4\u6f98\u935f\ue21e\u5e48\u928a\u2542\u5037\u940e\u6d99\u00ea\u986b?',
  ].join('\n');

  const output = normalizeKnownMojibake(input);

  assert.match(output, /\u52a0\u8f7d\u914d\u7f6e/);
  assert.match(output, /\u4ea4\u6613\u5bf9/);
  assert.match(output, /\u5f00\u59cb\u68c0\u67e5\u4ea4\u6613\u4fe1\u53f7/);
  assert.match(output, /\u98ce\u63a7\u7cfb\u7edf\u5df2\u52a0\u8f7d/);
  assert.doesNotMatch(output, /\u95c2\u5099\u7901\u93b2|\u6fe0\u7535\u505b\u9421|\u95c1\u8bf2\u5b69\u9854|\u6fe0\u7889\u7d15\u934b/);
});

test('runtime text exports readable Chinese status and web copy', () => {
  assert.equal(STATUS_MESSAGES['not-running'], '\u6a21\u62df\u76d8\u672a\u8fd0\u884c');
  assert.equal(STATUS_MESSAGES['running-healthy'], '\u6a21\u62df\u76d8\u8fd0\u884c\u6b63\u5e38');
  assert.equal(STATUS_MESSAGES['running-awaiting-first-heartbeat'], '\u6a21\u62df\u76d8\u5df2\u542f\u52a8\uff0c\u7b49\u5f85\u9996\u4e2a\u5fc3\u8df3');
  assert.equal(STATUS_MESSAGES['running-stale'], '\u6a21\u62df\u76d8\u8fdb\u7a0b\u5b58\u5728\uff0c\u4f46\u5fc3\u8df3\u5df2\u8fc7\u671f');
  assert.equal(STATUS_MESSAGES['core-down-web-up'], '\u7b56\u7565\u6838\u5fc3\u5f02\u5e38\uff1a\u4ea4\u6613\u6838\u5fc3\u8fdb\u7a0b\u672a\u8fd0\u884c');
  assert.equal(WEB_COPY.title, 'PA \u6a21\u62df\u76d8\u63a7\u5236\u53f0');
  assert.equal(WEB_COPY.coreAbnormalBanner, '\u7b56\u7565\u6838\u5fc3\u5f02\u5e38');
  assert.equal(WEB_COPY.labels.logTail, '\u65e5\u5fd7\u5c3e\u90e8');
});
