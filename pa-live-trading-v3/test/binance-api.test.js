const test = require('node:test');
const assert = require('node:assert/strict');

const BinanceAPI = require('../binance-api');

async function captureMarketOrder(side) {
  let captured = null;
  const fakeApi = {
    placeOrder: async (symbol, normalizedSide, quantity, price, type) => {
      captured = { symbol, normalizedSide, quantity, price, type };
      return { success: true, orderId: 12345 };
    },
  };

  const result = await BinanceAPI.prototype.marketOrder.call(fakeApi, 'BTCUSDT', side, 0.01);
  return { result, captured };
}

test('marketOrder keeps long/short semantics for existing callers', async () => {
  const longOrder = await captureMarketOrder('long');
  assert.equal(longOrder.captured.normalizedSide, 'BUY');

  const shortOrder = await captureMarketOrder('short');
  assert.equal(shortOrder.captured.normalizedSide, 'SELL');
});

test('marketOrder also accepts BUY/SELL semantics for close paths', async () => {
  const buyOrder = await captureMarketOrder('BUY');
  assert.equal(buyOrder.captured.normalizedSide, 'BUY');

  const sellOrder = await captureMarketOrder('SELL');
  assert.equal(sellOrder.captured.normalizedSide, 'SELL');
});

test('marketOrder rejects unsupported directions', async () => {
  const fakeApi = {
    placeOrder: async () => {
      throw new Error('placeOrder should not be called');
    },
  };

  const result = await BinanceAPI.prototype.marketOrder.call(fakeApi, 'BTCUSDT', 'flat', 0.01);
  assert.equal(result.success, false);
  assert.match(result.error, /Unsupported market side/);
});
