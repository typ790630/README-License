// 代码完整性检查脚本
// 检查所有核心文件和关键功能

const fs = require('fs');
const path = require('path');

console.log('\n╔════════════════════════════════════════════════════════════╗');
console.log('║              AEGIS 代码完整性检查                         ║');
console.log('╚════════════════════════════════════════════════════════════╝\n');

const checks = {
  passed: 0,
  failed: 0,
  warnings: 0
};

function check(description, condition, errorMsg = '') {
  if (condition) {
    console.log(`✅ ${description}`);
    checks.passed++;
    return true;
  } else {
    console.log(`❌ ${description}`);
    if (errorMsg) console.log(`   ${errorMsg}`);
    checks.failed++;
    return false;
  }
}

function warn(description, condition, warnMsg = '') {
  if (condition) {
    console.log(`✅ ${description}`);
    checks.passed++;
  } else {
    console.log(`⚠️  ${description}`);
    if (warnMsg) console.log(`   ${warnMsg}`);
    checks.warnings++;
  }
}

console.log('━'.repeat(60));
console.log('  第 1 组：核心文件检查');
console.log('━'.repeat(60) + '\n');

const coreFiles = {
  '主入口': 'src/index.js',
  '后端主模块': 'src/backend/index.js',
  '币安客户端': 'src/backend/core/exchange/BinanceClient.js',
  '策略引擎': 'src/backend/core/strategy/MatrixStrategyV3.js',
  '风控系统': 'src/backend/core/risk/DoctorGuardian.js',
  'AI进化': 'src/backend/core/ai/SelfEvolutionAgent.js',
  '币池管理': 'src/backend/core/pool/CoinPoolManager.js',
  '系统维护': 'src/backend/core/maintenance/SystemMaintenance.js',
  '外仓管理': 'src/backend/core/position/ExternalPositionManager.js',
  'Telegram通知': 'src/backend/core/notifications/TelegramNotifier.js',
  'API服务': 'src/api/index.js',
  'Dashboard': 'dashboard/index.html',
  '配置文件': 'src/config/index.js',
  '日志工具': 'src/utils/logger.js'
};

for (const [name, file] of Object.entries(coreFiles)) {
  const exists = fs.existsSync(path.join(process.cwd(), file));
  check(name, exists, `文件不存在: ${file}`);
}

console.log('\n' + '━'.repeat(60));
console.log('  第 2 组：配置文件检查');
console.log('━'.repeat(60) + '\n');

// 检查package.json
let packageJson;
try {
  packageJson = require('./package.json');
  check('package.json 格式正确', true);
} catch (error) {
  check('package.json 格式正确', false, error.message);
}

// 检查关键依赖
if (packageJson) {
  const requiredDeps = ['express', 'ccxt', 'axios', 'winston', 'nodemailer', 'dotenv', 'node-schedule'];
  const deps = packageJson.dependencies || {};
  
  for (const dep of requiredDeps) {
    check(`依赖: ${dep}`, deps[dep] !== undefined, `缺少依赖: ${dep}`);
  }
}

// 检查配置文件
try {
  const config = require('./src/config/index.js');
  check('配置文件加载成功', true);
  check('币安配置存在', config.binance !== undefined);
  check('风控配置存在', config.risk !== undefined);
  check('riskManagement配置存在', config.riskManagement !== undefined);
  check('系统配置存在', config.system !== undefined);
} catch (error) {
  check('配置文件加载成功', false, error.message);
}

console.log('\n' + '━'.repeat(60));
console.log('  第 3 组：环境变量检查');
console.log('━'.repeat(60) + '\n');

require('dotenv').config();

check('BINANCE_API_KEY', process.env.BINANCE_API_KEY !== undefined);
check('BINANCE_API_SECRET', process.env.BINANCE_API_SECRET !== undefined);
check('BINANCE_TESTNET', process.env.BINANCE_TESTNET !== undefined);

warn('OPENAI_API_KEY', process.env.OPENAI_API_KEY !== undefined, '可选但推荐配置');
warn('TELEGRAM_BOT_TOKEN', process.env.TELEGRAM_BOT_TOKEN !== undefined, '可选但强烈推荐');
warn('TELEGRAM_CHAT_ID', process.env.TELEGRAM_CHAT_ID !== undefined, '可选但强烈推荐');
warn('EMAIL_USER', process.env.EMAIL_USER !== undefined, '可选');

console.log('\n' + '━'.repeat(60));
console.log('  第 4 组：目录结构检查');
console.log('━'.repeat(60) + '\n');

const requiredDirs = [
  'src/backend/core/exchange',
  'src/backend/core/strategy',
  'src/backend/core/risk',
  'src/backend/core/ai',
  'src/backend/core/pool',
  'src/backend/core/maintenance',
  'src/backend/core/position',
  'src/backend/core/notifications',
  'src/backend/core/reports',
  'src/api',
  'src/config',
  'src/utils',
  'dashboard'
];

for (const dir of requiredDirs) {
  const exists = fs.existsSync(path.join(process.cwd(), dir));
  check(`目录: ${dir}`, exists);
}

// 检查日志目录
const logsDir = path.join(process.cwd(), 'logs');
if (!fs.existsSync(logsDir)) {
  warn('日志目录', false, '将自动创建');
  try {
    fs.mkdirSync(logsDir, { recursive: true });
    console.log('   ✅ 日志目录已创建');
    checks.passed++;
  } catch (error) {
    console.log(`   ❌ 无法创建日志目录: ${error.message}`);
    checks.failed++;
  }
} else {
  check('日志目录', true);
}

console.log('\n' + '━'.repeat(60));
console.log('  第 5 组：关键功能代码检查');
console.log('━'.repeat(60) + '\n');

// 检查BinanceClient关键方法
try {
  const BinanceClientModule = require('./src/backend/core/exchange/BinanceClient.js');
  check('BinanceClient 模块加载成功', true);
  
  const client = BinanceClientModule.getInstance();
  check('BinanceClient 实例化成功', true);
  check('BinanceClient.getBalance 方法存在', typeof client.getBalance === 'function');
  check('BinanceClient.marketOrder 方法存在', typeof client.marketOrder === 'function');
  check('BinanceClient.limitOrder 方法存在', typeof client.limitOrder === 'function');
} catch (error) {
  check('BinanceClient 检查', false, error.message);
}

// 检查MatrixStrategyV3
try {
  const MatrixStrategy = require('./src/backend/core/strategy/MatrixStrategyV3.js');
  check('MatrixStrategyV3 类加载成功', true);
} catch (error) {
  check('MatrixStrategyV3 检查', false, error.message);
}

// 检查DoctorGuardian
try {
  const DoctorGuardian = require('./src/backend/core/risk/DoctorGuardian.js');
  check('DoctorGuardian 类加载成功', true);
} catch (error) {
  check('DoctorGuardian 检查', false, error.message);
}

// 检查TelegramNotifier
try {
  const TelegramNotifier = require('./src/backend/core/notifications/TelegramNotifier.js');
  check('TelegramNotifier 类加载成功', true);
  
  const notifier = new TelegramNotifier();
  check('TelegramNotifier 实例化成功', true);
  check('TelegramNotifier.sendMessage 方法存在', typeof notifier.sendMessage === 'function');
} catch (error) {
  check('TelegramNotifier 检查', false, error.message);
}

// 汇总
console.log('\n' + '='.repeat(60));
console.log('                  检查结果汇总');
console.log('='.repeat(60));
console.log(`✅ 通过: ${checks.passed}`);
console.log(`❌ 失败: ${checks.failed}`);
console.log(`⚠️  警告: ${checks.warnings}`);
console.log(`📊 总计: ${checks.passed + checks.failed + checks.warnings}`);
console.log('='.repeat(60));

if (checks.failed === 0) {
  console.log('\n✅ 代码完整性检查通过！\n');
  console.log('下一步：');
  console.log('  1. 运行功能测试: node src/tests/test-all-features.js');
  console.log('  2. 创建系统备份: node backup-system.js');
  console.log('  3. 启动系统: npm run dev\n');
} else {
  console.log(`\n❌ 发现 ${checks.failed} 个问题，请修复后重试\n`);
  process.exit(1);
}
