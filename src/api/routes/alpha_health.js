const { AlphaHealth } = require('../../core/alpha_health');
const { EventLedger } = require('../../core/event_ledger');
const { StrategyRegistry } = require('../../core/strategy_registry');

function registerAlphaHealthRoutes(app) {
  const health = new AlphaHealth();
  const ledger = new EventLedger();
  const registry = new StrategyRegistry();

  app.get('/api/alpha/health', (req, res) => {
    try {
      res.json({ ok: true, state: health.state });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/alpha/run', (req, res) => {
    try {
      const active = registry.getActive();
      const results = [];
      for (const s of active) {
        const st = health.computeFromSummary({ strategyId: s.strategyId, rollingExpectancy: 0, rollingWinrate: null, slippageDriftBps: 0, mddPct: 0, packRisk: { maxDrawdownPct: 8 } });
        ledger.append({ type: st.degraded ? 'ALPHA_DEGRADED' : 'ALPHA_OK', strategyId: s.strategyId, symbol: null, side: null, idemKey: null, payload: { reason: st.reason, params: st.params } });
        results.push({ strategyId: s.strategyId, degraded: st.degraded, reason: st.reason });
      }
      res.json({ ok: true, results });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });
}

module.exports = { registerAlphaHealthRoutes };

