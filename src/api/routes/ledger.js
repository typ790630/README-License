const { EventLedger } = require('../../core/event_ledger');

function registerLedgerRoutes(app) {
  const ledger = new EventLedger();

  app.get('/api/ledger/today', (req, res) => {
    try {
      const offset = Number(req.query.offset || 0);
      const limit = Number(req.query.limit || 200);
      const r = ledger.readToday({ offset, limit });
      res.json({ ok: true, ...r });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });
}

module.exports = { registerLedgerRoutes };

