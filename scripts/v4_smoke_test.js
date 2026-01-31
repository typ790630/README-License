const RegimeDetector = require('../src/v4/regime/regime_detector');
const RiskEngine = require('../src/v4/risk/risk_engine');
const StrategyOrchestrator = require('../src/v4/orchestrator/orchestrator');
const EventStore = require('../src/v4/storage/event_store');
const v4Config = require('../config/aegis.v4.json');

async function runSmokeTest() {
  console.log('🔍 Starting AEGIS V4 Smoke Test...');
  console.log('========================================');

  // 1. Event Store Test
  const eventStore = new EventStore(v4Config.storage);
  await eventStore.record('SMOKE_TEST_START', { timestamp: Date.now() });
  console.log('✅ EventStore: Record created');

  // 2. Regime Detector Test
  const regimeDetector = new RegimeDetector(v4Config.regime);
  const mockKlines = Array(100).fill(0).map((_, i) => ({
    open: 40000, high: 41000, low: 39000, close: 40500 + i * 10, volume: 1000 + i
  }));
  const regime = await regimeDetector.update(mockKlines, { fundingRate: 0.0001 });
  console.log('✅ RegimeDetector: Current regime identified as', regime.state, `(Confidence: ${regime.confidence.toFixed(2)})`);

  // 3. Risk Engine Test
  const riskEngine = new RiskEngine(v4Config.risk);
  const riskPlan = riskEngine.compute({ equity: 10000 }, regime);
  console.log('✅ RiskEngine: Computed Target Exposure', riskPlan.targetExposureUsd.toFixed(2), 'USD');

  // 4. Strategy Orchestrator Test
  const orchestrator = new StrategyOrchestrator(v4Config.orchestrator);
  const decision = orchestrator.decide(regime, riskPlan);
  console.log('✅ Orchestrator: Active Strategy ->', decision.activeStrategy);

  // 5. Query Events
  const events = await eventStore.query({ limit: 5 });
  console.log('✅ EventStore: Query successful, found', events.length, 'recent events');

  console.log('========================================');
  console.log('🚀 AEGIS V4 Smoke Test PASSED');
  console.log('========================================');
  console.log('To deploy v4, ensure config/aegis.v4.json is correct and run:');
  console.log('npm run v4:enable');
}

runSmokeTest().catch(console.error);
