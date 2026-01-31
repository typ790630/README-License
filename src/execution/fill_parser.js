function parseFillFromOrder(order) {
  const o = order || {};
  const price = Number(o.average || o.price || 0);
  const amount = Number(o.amount || 0);
  const side = o.side ? String(o.side).toLowerCase() : null;
  const symbol = o.symbol || null;
  return {
    symbol,
    side,
    price,
    amount,
    value: price * amount,
    fee: null,
    timestamp: Number(o.timestamp) || Date.now(),
    raw: o
  };
}

module.exports = { parseFillFromOrder };

