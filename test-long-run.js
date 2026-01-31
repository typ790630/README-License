const path = require('path');
const { spawnSync } = require('child_process');

function parseArgs(argv) {
  const args = { iterations: 50, stopOnFail: true };
  const rest = argv.slice(2);
  if (rest.length && /^[0-9]+$/.test(rest[0])) {
    args.iterations = Number(rest[0]);
    return args;
  }
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--iterations' && /^[0-9]+$/.test(rest[i + 1] || '')) {
      args.iterations = Number(rest[i + 1]);
      i += 1;
      continue;
    }
    if (a === '--no-stop') {
      args.stopOnFail = false;
    }
  }
  return args;
}

function runNode(scriptPath, env) {
  const result = spawnSync(process.execPath, [scriptPath], { stdio: 'inherit', env });
  if (result.error) throw result.error;
  return result.status === 0;
}

function main() {
  const root = __dirname;
  const { iterations, stopOnFail } = parseArgs(process.argv);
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
    path.resolve(root, 'src', 'tests', 'test-simulation-flow.js'),
    path.resolve(root, 'src', 'tests', 'test-hybrid-50apy.js')
  ];

  let okCount = 0;
  let failCount = 0;

  for (let i = 1; i <= iterations; i++) {
    process.stdout.write(`\n===== SOAK CYCLE ${i}/${iterations} =====\n`);
    for (const script of suite) {
      const ok = runNode(script, env);
      if (ok) {
        okCount += 1;
      } else {
        failCount += 1;
        if (stopOnFail) {
          process.exitCode = 1;
          return;
        }
      }
    }
  }

  process.stdout.write(`\nSOAK DONE: ok=${okCount} fail=${failCount}\n`);
  process.exitCode = failCount === 0 ? 0 : 1;
}

main();

