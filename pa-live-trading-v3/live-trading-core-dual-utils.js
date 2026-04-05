function getBalanceTotal(balanceResult) {
  if (!balanceResult || balanceResult.success !== true || !balanceResult.balance) {
    return null;
  }

  const total = Number(balanceResult.balance.total);
  return Number.isFinite(total) ? total : null;
}

function getCloseTradeSide(direction) {
  const normalizedDirection = String(direction || '').toLowerCase();
  if (normalizedDirection === 'long') {
    return 'short';
  }
  if (normalizedDirection === 'short') {
    return 'long';
  }
  throw new Error(`Unsupported position direction: ${direction}`);
}

function getPersistedBalance(stateData) {
  if (!stateData || !Object.prototype.hasOwnProperty.call(stateData, 'balance')) {
    return null;
  }

  const rawBalance = stateData.balance;
  const total = rawBalance && typeof rawBalance === 'object'
    ? Number(rawBalance.total)
    : Number(rawBalance);

  return Number.isFinite(total) ? total : null;
}

function shouldClearPositionAfterEmergencyClose({ closeQty, closeOrder } = {}) {
  const numericCloseQty = Number(closeQty);
  if (!Number.isFinite(numericCloseQty)) {
    return false;
  }

  if (numericCloseQty === 0) {
    return closeOrder == null;
  }

  return Boolean(closeOrder && closeOrder.success);
}

module.exports = {
  getBalanceTotal,
  getCloseTradeSide,
  getPersistedBalance,
  shouldClearPositionAfterEmergencyClose,
};