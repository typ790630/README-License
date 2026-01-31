const RegimeDetector = require('../v4/regime/regime_detector');
const RiskEngine = require('../v4/risk/risk_engine');
const StrategyOrchestrator = require('../v4/orchestrator/orchestrator');
const ExecutionManager = require('../v4/execution/execution_manager');
const SelfHealManager = require('../v4/healing/self_heal_manager');
const EventStore = require('../v4/storage/event_store');
const EvolutionEngine2 = require('../v4/evolution/evolution_engine2');
const v4Config = require('../../config/aegis.v4.json');
const logger = require('../utils/logger').system;

async function runV4SmokeTest() {
  console.log('🚀 Starting V4 System Smoke Test...');

  // 1. Initialize Event Store
  const eventStore = new EventStore();
  console.log('✅ EventStore initialized');

  // 2. Initialize Regime Detector
  const regime = new RegimeDetector(v4Config.regime);
  console.log('✅ RegimeDetector initialized');

  // 3. Initialize Risk Engine
  const risk = new RiskEngine(v4Config.risk);
  console.log('✅ RiskEngine initialized');

  // 4. Initialize Strategy Orchestrator
  const orchestrator = new StrategyOrchestrator(v4Config.orchestrator);
  console.log('✅ StrategyOrchestrator initialized');

  // 5. Initialize Execution Manager
  const execution = new ExecutionManager(null, v4Config.execution); // Pass null for exchange for smoke test
  console.log('✅ ExecutionManager initialized');

  // 6. Initialize Self Heal Manager
  const selfHeal = new SelfHealManager(null, v4Config.self_heal);
  console.log('✅ SelfHealManager initialized');

  // 7. Initialize Evolution Engine 2.0
  const evolution = new EvolutionEngine2({ config: {} }, v4Config.evolution);
  console.log('✅ EvolutionEngine2 initialized');

  // Mock data for simulation
  const mockKlines = Array(100).fill(0).map((_, i) => ({
    timestamp: Date.now() - (100 - i) * 3600000,
    open: 100, high: 105, low: 95, close: 102, volume: 1000
  }));

  console.log('\n--- Simulating 1 cycle ---');
  
  // Update regime
  const regimeResult = await regime.update(mockKlines, { fundingRate: 0.0001 });
  await eventStore.record('REGIME_UPDATE', regimeResult);
  console.log('Regime Update recorded:', regimeResult.state);

  // Compute risk plan
  const riskPlan = risk.compute({ equity: 2000 }, regimeResult);
  await eventStore.record('RISK_PLAN', riskPlan);
  console.log('Risk Plan computed:', riskPlan.targetExposureUsd);

  // Decide strategy
  const decision = orchestrator.decide(regimeResult, riskPlan);
  await eventStore.record('ORCHESTRATOR_DECISION', decision);
  console.log('Orchestrator Decision:', decision.activeStrategy);

  // Health check
  await selfHeal.check();
  console.log('Health check completed');

  console.log('\n✅ V4 System Smoke Test PASSED!');
}

runV4SmokeTest().catch(err => {
  console.error('❌ V4 System Smoke Test FAILED:', err);
  process.exit(1);
});
