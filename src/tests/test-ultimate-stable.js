const path = require('path');
const { spawnSync } = require('child_process');

function runNode(scriptPath, env) {
  const result = spawnSync(process.execPath, [scriptPath], {
    stdio: 'inherit',
    env
  });
  if (result.error) throw result.error;
  return result.status === 0;
}

function main() {
  const root = path.resolve(__dirname, '..', '..');
  const env = {
    ...process.env,
    STABLE_MODE: 'true',
    LOCAL_SAFE_MODE: 'true',
    BINANCE_ALLOW_REAL: 'false',
    TRADING_ARMED: 'false',
    AUTO_TRADING_ENABLED: 'false',
    BINANCE_TESTNET: 'true',
    BINANCE_OFFLINE: 'true'
  };

  const suite = [
    path.resolve(__dirname, 'test-config-validation.js'),
    path.resolve(__dirname, 'test-config.js'),
    path.resolve(__dirname, 'test-simulation-flow.js'),
    path.resolve(__dirname, 'test-dualleg-integration.js'),
    path.resolve(__dirname, 'test-hybrid-50apy.js'),
    path.resolve(__dirname, 'test-all-features.js'),
    path.resolve(root, 'scripts', 'v4_smoke_test.js')
  ];

  let passed = 0;
  for (const script of suite) {
    const ok = runNode(script, env);
    if (!ok) {
      process.exitCode = 1;
      return;
    }
    passed += 1;
  }

  process.stdout.write(`\nALL PASSED (${passed}/${suite.length})\n`);
}

main();

