const { EventLedger } = require('./event_ledger');
const { AlphaHealth } = require('./alpha_health');
const { StrategyRegistry } = require('./strategy_registry');

async function main() {
  const ledger = new EventLedger();
  const health = new AlphaHealth();
  const registry = new StrategyRegistry();

  const active = registry.getActive();
  const out = [];
  for (const s of active) {
    const st = health.computeFromSummary({
      strategyId: s.strategyId,
      rollingExpectancy: 0,
      rollingWinrate: null,
      slippageDriftBps: 0,
      mddPct: 0,
      packRisk: { maxDrawdownPct: 8 }
    });
    if (st.degraded) {
      ledger.append({ type: 'ALPHA_DEGRADED', strategyId: s.strategyId, symbol: null, side: null, idemKey: null, payload: { reason: st.reason, params: st.params } });
    } else {
      ledger.append({ type: 'ALPHA_OK', strategyId: s.strategyId, symbol: null, side: null, idemKey: null, payload: { params: st.params } });
    }
    out.push({ strategyId: s.strategyId, degraded: st.degraded, reason: st.reason });
  }

  console.log(JSON.stringify({ ok: true, strategies: out }, null, 2));
}

main().catch((e) => {
  console.error('health failed:', e.message);
  process.exit(1);
});

