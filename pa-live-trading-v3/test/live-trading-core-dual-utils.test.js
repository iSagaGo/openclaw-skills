const test = require('node:test');
const assert = require('node:assert/strict');

function loadUtils() {
  try {
    return require('../live-trading-core-dual-utils');
  } catch (error) {
    return {};
  }
}

test('getBalanceTotal extracts the numeric total only', () => {
  const { getBalanceTotal } = loadUtils();

  assert.equal(typeof getBalanceTotal, 'function');
  assert.equal(
    getBalanceTotal({
      success: true,
      balance: { total: 123.45, available: 120.0, unrealizedPnl: 3.45 },
    }),
    123.45,
  );
});

test('getBalanceTotal returns null for malformed balance payloads', () => {
  const { getBalanceTotal } = loadUtils();

  assert.equal(typeof getBalanceTotal, 'function');
  assert.equal(getBalanceTotal({ success: true, balance: {} }), null);
  assert.equal(getBalanceTotal({ success: false, error: 'boom' }), null);
  assert.equal(getBalanceTotal(null), null);
});

test('getCloseTradeSide returns live core close directions', () => {
  const { getCloseTradeSide } = loadUtils();

  assert.equal(typeof getCloseTradeSide, 'function');
  assert.equal(getCloseTradeSide('long'), 'short');
  assert.equal(getCloseTradeSide('short'), 'long');
});

test('shouldClearPositionAfterEmergencyClose only clears after a successful close', () => {
  const { shouldClearPositionAfterEmergencyClose } = loadUtils();

  assert.equal(typeof shouldClearPositionAfterEmergencyClose, 'function');
  assert.equal(
    shouldClearPositionAfterEmergencyClose({ closeQty: 0, closeOrder: undefined }),
    true,
  );
  assert.equal(
    shouldClearPositionAfterEmergencyClose({ closeQty: 0.5, closeOrder: { success: false } }),
    false,
  );
  assert.equal(
    shouldClearPositionAfterEmergencyClose({ closeQty: 0.5, closeOrder: { success: true } }),
    true,
  );
});

test('getPersistedBalance restores zero and legacy object balances', () => {
  const { getPersistedBalance } = loadUtils();

  assert.equal(typeof getPersistedBalance, 'function');
  assert.equal(getPersistedBalance({ balance: 0 }), 0);
  assert.equal(getPersistedBalance({ balance: { total: 12.34 } }), 12.34);
  assert.equal(getPersistedBalance({}), null);
  assert.equal(getPersistedBalance(null), null);
});
