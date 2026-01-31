const fs = require('fs');
const { EventLedger } = require('../core/event_ledger');
const { IdempotencyStore } = require('../core/idempotency_store');
const { StrategyRegistry } = require('../core/strategy_registry');
const { RiskBudget } = require('../core/risk_budget');
const { AlphaHealth } = require('../core/alpha_health');
const { OrderRouter } = require('./order_router');
const { OrderStateMachine } = require('./order_state_machine');
const { buildDataset } = require('../research/data/dataset_builder');
const { compileExpr, evaluateRpn } = require('../core/expr_v1');

function toSymbolNoSlash(s) {
  return String(s || '').replace('/', '').replace(':USDT', '').toUpperCase();
}

async function main() {
  const registry = new StrategyRegistry();
  const active = registry.getActive();
  if (!active.length) throw new Error('no active strategy');
  const item = active[0];
  const pack = JSON.parse(fs.readFileSync(item.strategyJson, 'utf8'));
  const sym = pack.market?.symbols?.[0] || 'BTCUSDT';
  const timeframe = pack.market?.timeframe || '1m';
  const dataset = await buildDataset({ symbol: sym, interval: timeframe, startTime: Date.now() - 2 * 24 * 60 * 60 * 1000, endTime: Date.now() });
  const rows = dataset.rows || [];
  if (rows.length < 2) throw new Error('dataset too small');
  const last = rows[rows.length - 1];

  const formula = pack.signals?.formulas?.[0];
  const filters = Array.isArray(pack.signals?.filters) ? pack.signals.filters : [];
  const alpha = evaluateRpn(compileExpr(formula.expr).rpn, last);
  let ok = true;
  for (const f of filters) {
    const v = evaluateRpn(compileExpr(f.expr).rpn, last);
    if (v === 0) ok = false;
  }
  if (!ok) {
    console.log(JSON.stringify({ ok: true, skipped: true, reason: 'filters_not_passed', alpha }));
    return;
  }

  const longTh = Number(formula.threshold?.long) || 1.2;
  const shortTh = Number(formula.threshold?.short) || -1.2;
  let side = null;
  if (alpha >= longTh) side = 'LONG';
  else if (alpha <= shortTh) side = 'SHORT';
  const forced = String(process.env.FORCE_SIGNAL || '').toUpperCase();
  if (forced === 'LONG' || forced === 'SHORT') side = forced;
  if (!side) {
    console.log(JSON.stringify({ ok: true, skipped: true, reason: 'no_signal', alpha }));
    return;
  }

  const ledger = new EventLedger();
  const idem = new IdempotencyStore();
  const budget = new RiskBudget();
  const health = new AlphaHealth();
  const router = new OrderRouter({});
  const sm = new OrderStateMachine({ ledger, idempotencyStore: idem, riskBudget: budget, alphaHealth: health, orderRouter: router, strategyRegistry: registry });

  const intent = {
    strategyId: pack.strategyId,
    symbol: pack.market?.symbols?.[0] ? pack.market.symbols[0] : sym,
    side,
    barTimestamp: Number(last.timestamp) || Date.now(),
    signalId: formula.id,
    signal: { alpha, threshold: side === 'LONG' ? longTh : shortTh }
  };

  const r = await sm.processIntent(intent, pack);
  console.log(JSON.stringify(r, null, 2));
}

main().catch((e) => {
  console.error('run_strategy_once failed:', e.message);
  process.exit(1);
});
