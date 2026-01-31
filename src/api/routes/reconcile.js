const { EventLedger } = require('../../core/event_ledger');
const { StateReconciler } = require('../../core/state_reconciler');

function registerReconcileRoutes(app) {
  const ledger = new EventLedger();
  const reconciler = new StateReconciler({ ledger });

  app.post('/api/reconcile/run', (req, res) => {
    try {
      const r = reconciler.reconcileOnce({});
      res.json({ ok: true, result: r });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });
}

module.exports = { registerReconcileRoutes };

