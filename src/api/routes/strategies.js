const { StrategyRegistry } = require('../../core/strategy_registry');

function registerStrategiesRoutes(app) {
  const registry = new StrategyRegistry();

  app.get('/api/strategies/registry', (req, res) => {
    try {
      res.json({ ok: true, strategies: registry.list() });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/strategies/registry/activate', (req, res) => {
    try {
      const strategyId = String(req.body?.strategyId || '').trim();
      if (!strategyId) return res.status(400).json({ ok: false, error: 'missing strategyId' });
      registry.setActive(strategyId, true);
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });
}

module.exports = { registerStrategiesRoutes };
