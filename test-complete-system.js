const path = require('path');
const { spawnSync } = require('child_process');

function runNode(args, env) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env });
  if (result.error) throw result.error;
  return result.status === 0;
}

function main() {
  const root = __dirname;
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

  const args = process.argv.slice(2);
  const threeDay = args.includes('--3day');

  const ultimate = path.resolve(root, 'src', 'tests', 'test-ultimate-stable.js');
  const soak = path.resolve(root, 'test-long-run.js');

  const ok1 = runNode([ultimate], env);
  if (!ok1) {
    process.exitCode = 1;
    return;
  }

  if (threeDay) {
    const ok2 = runNode([soak, '--iterations', '200', '--no-stop'], env);
    if (!ok2) process.exitCode = 1;
    return;
  }
}

main();

