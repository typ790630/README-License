const { EventLedger } = require('./event_ledger');
const { StateReconciler } = require('./state_reconciler');

async function main() {
  const ledger = new EventLedger();
  const reconciler = new StateReconciler({ ledger });
  const r = reconciler.reconcileOnce({});
  console.log(JSON.stringify(r));
}

main().catch((e) => {
  console.error('reconcile failed:', e.message);
  process.exit(1);
});

