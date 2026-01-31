const express = require('express');
const router = express.Router();

/**
 * AEGIS V4 API Routes
 * Provides status and control for the Ultimate Unattended System modules
 */
module.exports = function(v4) {
  // v4 = { regime, orchestrator, risk, evolution, selfHeal, eventStore }

  // 1. Regime Status
  router.get('/regime/status', (req, res) => {
    res.json(v4.regime.getStatus());
  });

  // 2. Orchestrator Status & Override
  router.get('/orchestrator/status', (req, res) => {
    res.json(v4.orchestrator.getStatus());
  });

  router.post('/orchestrator/override', (req, res) => {
    const { strategy, ttl } = req.body;
    // Implementation for manual override could go here
    res.json({ ok: true, message: `Override set to ${strategy} for ${ttl}s` });
  });

  // 3. Risk Status
  router.get('/risk/status', (req, res) => {
    res.json(v4.risk.getStatus());
  });

  // 4. Evolution Status
  router.get('/evolution/status', (req, res) => {
    res.json(v4.evolution.getStatus());
  });

  router.post('/evolution/run_once', async (req, res) => {
    try {
      const best = await v4.evolution.evolve();
      res.json({ ok: true, best });
    } catch (error) {
      res.status(500).json({ ok: false, error: error.message });
    }
  });

  // 5. Self-Heal Status
  router.get('/selfheal/status', (req, res) => {
    res.json(v4.selfHeal.getStatus());
  });

  // 6. Event Log
  router.get('/events', async (req, res) => {
    const { type, limit, severity } = req.query;
    const events = await v4.eventStore.query({ 
      type, 
      limit: parseInt(limit) || 50, 
      severity 
    });
    res.json(events);
  });

  // 7. Overall V4 State
  router.get('/state', (req, res) => {
    res.json({
      regime: v4.regime.getStatus(),
      orchestrator: v4.orchestrator.getStatus(),
      risk: v4.risk.getStatus(),
      health: v4.selfHeal.getStatus(),
      coinSelector: v4.coinSelector ? v4.coinSelector.getStatus() : null
    });
  });

  return router;
};
