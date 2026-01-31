const StrategyOrchestrator = require('../v4/orchestrator/orchestrator');
const assert = require('assert');

async function testOrchestrator() {
  console.log('🧪 Testing StrategyOrchestrator...');
  
  const config = {
    default_strategy: 'GRID',
    cooldown_ms: 1000 // Short cooldown for testing
  };
  
  const orchestrator = new StrategyOrchestrator(config);

  // 1. Initial State
  const regimeRange = { state: 'RANGE', confidence: 0.9 };
  const riskPlan = { targetExposureUsd: 5000, leverageCap: 3 };
  
  let decision = orchestrator.decide(regimeRange, riskPlan);
  console.log('Initial Decision:', decision.activeStrategy);
  assert.strictEqual(decision.activeStrategy, 'GRID');

  // 2. Switch to SNIPER (TREND_UP)
  const regimeTrend = { state: 'TREND_UP', confidence: 0.9 };
  decision = orchestrator.decide(regimeTrend, riskPlan);
  console.log('Trend Decision:', decision.activeStrategy);
  assert.strictEqual(decision.activeStrategy, 'SNIPER');

  // 3. Cooldown check (Try to switch back to GRID immediately)
  decision = orchestrator.decide(regimeRange, riskPlan);
  console.log('Cooldown Decision:', decision.activeStrategy);
  assert.strictEqual(decision.activeStrategy, 'SNIPER'); // Still SNIPER due to cooldown

  // 4. Wait for cooldown
  await new Promise(r => setTimeout(r, 1100));
  decision = orchestrator.decide(regimeRange, riskPlan);
  console.log('Post-Cooldown Decision:', decision.activeStrategy);
  assert.strictEqual(decision.activeStrategy, 'GRID');

  // 5. HIGH_VOL -> PAUSE
  const regimeHighVol = { state: 'HIGH_VOL', confidence: 0.9 };
  decision = orchestrator.decide(regimeHighVol, riskPlan);
  console.log('High Vol Decision:', decision.activeStrategy);
  assert.strictEqual(decision.activeStrategy, 'PAUSE');

  console.log('✅ StrategyOrchestrator tests passed!');
}

testOrchestrator().catch(err => {
  console.error('❌ StrategyOrchestrator tests failed:', err);
  process.exit(1);
});
