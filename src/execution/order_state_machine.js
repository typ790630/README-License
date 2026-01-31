const crypto = require('crypto');
const { parseFillFromOrder } = require('./fill_parser');

function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

class OrderStateMachine {
  constructor({ ledger, idempotencyStore, riskBudget, alphaHealth, orderRouter, strategyRegistry } = {}) {
    this.ledger = ledger;
    this.idem = idempotencyStore;
    this.riskBudget = riskBudget;
    this.alphaHealth = alphaHealth;
    this.router = orderRouter;
    this.registry = strategyRegistry;
  }

  idemKeyForIntent(intent) {
    const raw = `${intent.strategyId}|${intent.symbol}|${intent.side}|${Number(intent.barTimestamp) || 0}|${intent.signalId || ''}`;
    return `sha256:${sha256Hex(raw)}`;
  }

  async processIntent(intent, strategyPack) {
    const pack = strategyPack || {};
    const strategyId = intent.strategyId || pack.strategyId;
    const idemKey = intent.idemKey || this.idemKeyForIntent({ ...intent, strategyId });

    const existing = this.idem.get(idemKey);
    if (existing && existing.orderId) {
      this.ledger.append({ type: 'IDEMPOTENCY_HIT', strategyId, symbol: intent.symbol, side: intent.side, idemKey, payload: existing });
      return { ok: true, idemKey, orderId: existing.orderId, deduped: true };
    }

    const health = this.alphaHealth ? this.alphaHealth.get(strategyId) : { degraded: false, params: { leverageScale: 1, orderUsdScale: 1, maxOrdersPerHourScale: 1 } };
    if (health.degraded && health.params?.orderUsdScale === 0) {
      this.ledger.append({ type: 'ALPHA_DENIED', strategyId, symbol: intent.symbol, side: intent.side, idemKey, payload: { reason: health.reason } });
      this.idem.record({ idemKey, strategyId, symbol: intent.symbol, side: intent.side, barTimestamp: intent.barTimestamp, signalId: intent.signalId, status: 'DENIED' });
      return { ok: false, idemKey, reason: 'alpha_degraded' };
    }

    this.ledger.append({
      type: 'INTENT_CREATED',
      strategyId,
      symbol: intent.symbol,
      side: intent.side,
      idemKey,
      payload: { signal: intent.signal || null }
    });

    const auth = this.riskBudget ? this.riskBudget.authorize({ intent, strategyPack: pack }) : { allowed: true, adjustedOrderUsd: Number(pack.positioning?.baseOrderUsd) || 200, reason: 'no_budget' };
    if (!auth.allowed) {
      this.ledger.append({ type: 'RISK_DENIED', strategyId, symbol: intent.symbol, side: intent.side, idemKey, payload: { reason: auth.reason } });
      this.idem.record({ idemKey, strategyId, symbol: intent.symbol, side: intent.side, barTimestamp: intent.barTimestamp, signalId: intent.signalId, status: 'DENIED', payload: { reason: auth.reason } });
      return { ok: false, idemKey, reason: auth.reason };
    }

    const orderUsd = (Number(auth.adjustedOrderUsd) || 0) * (health?.params?.orderUsdScale || 1);
    const orderType = pack.execution?.orderType || 'market';
    const reduceOnly = Boolean(pack.execution?.reduceOnlyOnExit);

    this.ledger.append({
      type: 'ORDER_SUBMITTED',
      strategyId,
      symbol: intent.symbol,
      side: intent.side,
      idemKey,
      payload: { order: { usd: orderUsd, type: orderType, reduceOnly } }
    });

    try {
      if (this.riskBudget) this.riskBudget.recordOrder(strategyId);
      const placed = await this.router.placeOrder({ symbol: intent.symbol, side: intent.side, usd: orderUsd, orderType, reduceOnly, strategyId, signalId: intent.signalId });
      const orderId = placed.orderId;

      this.ledger.append({
        type: 'ORDER_ACKED',
        strategyId,
        symbol: intent.symbol,
        side: intent.side,
        idemKey,
        payload: { orderId, raw: placed.order || null }
      });

      const fill = parseFillFromOrder(placed.order);
      if (fill && fill.amount > 0 && fill.price > 0) {
        this.ledger.append({
          type: 'FILLED',
          strategyId,
          symbol: fill.symbol,
          side: fill.side,
          idemKey,
          payload: { orderId, fill: { price: fill.price, amount: fill.amount, value: fill.value, timestamp: fill.timestamp } }
        });
      }

      this.ledger.append({
        type: 'RECONCILED',
        strategyId,
        symbol: intent.symbol,
        side: intent.side,
        idemKey,
        payload: { orderId }
      });

      this.idem.record({ idemKey, strategyId, symbol: intent.symbol, side: intent.side, barTimestamp: intent.barTimestamp, signalId: intent.signalId, orderId, status: 'ACKED' });
      return { ok: true, idemKey, orderId };
    } catch (error) {
      this.ledger.append({
        type: 'FAILED',
        strategyId,
        symbol: intent.symbol,
        side: intent.side,
        idemKey,
        payload: { error: error.message }
      });
      this.idem.record({ idemKey, strategyId, symbol: intent.symbol, side: intent.side, barTimestamp: intent.barTimestamp, signalId: intent.signalId, status: 'FAILED', payload: { error: error.message } });
      return { ok: false, idemKey, reason: error.message };
    }
  }
}

module.exports = { OrderStateMachine };

