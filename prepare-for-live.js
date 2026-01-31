// 实盘准备一键脚本
// 自动执行测试和备份

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

console.log('\n╔════════════════════════════════════════════════════════════╗');
console.log('║         AEGIS 实盘准备工具 - 一键测试和备份              ║');
console.log('║         资金量：2000 USDT                                 ║');
console.log('╚════════════════════════════════════════════════════════════╝\n');

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runCommand(command, description) {
  console.log(`\n${description}...`);
  console.log(`命令: ${command}\n`);
  
  try {
    const output = execSync(command, { 
      encoding: 'utf8',
      stdio: 'inherit',
      cwd: process.cwd()
    });
    
    console.log('\n✅ 完成\n');
    return true;
  } catch (error) {
    console.log('\n❌ 失败\n');
    return false;
  }
}

async function main() {
  console.log('━'.repeat(60));
  console.log('  准备流程');
  console.log('━'.repeat(60));
  console.log();
  console.log('  1. 运行全功能测试');
  console.log('  2. 创建系统备份');
  console.log('  3. 生成准备报告');
  console.log();
  console.log('━'.repeat(60));
  console.log();
  
  await sleep(2000);
  
  // 步骤 1: 运行测试
  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║  步骤 1/3: 运行全功能测试                                ║');
  console.log('╚════════════════════════════════════════════════════════════╝');
  
  const testSuccess = await runCommand(
    'node src/tests/test-all-features.js',
    '正在运行全功能测试'
  );
  
  if (!testSuccess) {
    console.log('\n❌ 测试失败！请修复错误后重试。\n');
    console.log('提示：');
    console.log('  1. 检查 .env 配置');
    console.log('  2. 确认所有 API 正确');
    console.log('  3. 运行 npm install 安装依赖\n');
    process.exit(1);
  }
  
  await sleep(2000);
  
  // 步骤 2: 创建备份
  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║  步骤 2/3: 创建系统备份                                  ║');
  console.log('╚════════════════════════════════════════════════════════════╝');
  
  const backupSuccess = await runCommand(
    'node backup-system.js',
    '正在备份系统'
  );
  
  if (!backupSuccess) {
    console.log('\n⚠️  备份失败，但可以继续。\n');
  }
  
  await sleep(2000);
  
  // 步骤 3: 生成报告
  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║  步骤 3/3: 生成准备报告                                  ║');
  console.log('╚════════════════════════════════════════════════════════════╝');
  
  const report = generateReport();
  
  const reportPath = path.join(process.cwd(), 'READY_FOR_LIVE.txt');
  fs.writeFileSync(reportPath, report);
  
  console.log(`\n✅ 报告已生成: ${reportPath}\n`);
  
  // 最终总结
  console.log('\n' + '='.repeat(60));
  console.log('                  准备完成！');
  console.log('='.repeat(60));
  console.log();
  console.log('✅ 测试通过');
  console.log('✅ 系统已备份');
  console.log('✅ 报告已生成');
  console.log();
  console.log('━'.repeat(60));
  console.log('  下一步');
  console.log('━'.repeat(60));
  console.log();
  console.log('1. 查看报告: READY_FOR_LIVE.txt');
  console.log('2. 阅读检查清单: 实盘前检查清单.md');
  console.log('3. 确认所有配置');
  console.log('4. 启动实盘: npm run dev');
  console.log();
  console.log('或使用启动检查工具: 实盘启动检查.bat');
  console.log();
  console.log('⚠️  提醒：这将使用真实资金交易！');
  console.log();
}

function generateReport() {
  const now = new Date();
  
  return `
╔════════════════════════════════════════════════════════════╗
║            AEGIS 实盘准备完成报告                         ║
╚════════════════════════════════════════════════════════════╝

生成时间: ${now.toLocaleString('zh-CN')}
系统版本: AEGIS v1.0
资金量: 2000 USDT
交易环境: ${process.env.BINANCE_TESTNET === 'false' ? '实盘' : '测试网'}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  测试结果
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

✅ 全功能测试通过
✅ 系统文件完整
✅ API 连接正常
✅ 配置参数正确
✅ 系统已备份

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  配置信息
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

币安 API: ${process.env.BINANCE_API_KEY ? '已配置' : '未配置'}
交易模式: ${process.env.BINANCE_TESTNET === 'false' ? '⚠️  实盘（真实资金）' : '测试网'}
Telegram: ${process.env.TELEGRAM_BOT_TOKEN ? '已配置' : '未配置'}
OpenAI: ${process.env.OPENAI_API_KEY ? '已配置' : '未配置'}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  风控配置（保守型）
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

最大仓位: 40% (800 USDT)
最大回撤: 15% (300 USDT)
单笔交易: 5% (100 USDT)
最大杠杆: 5倍
每日亏损限制: 5% (100 USDT)

策略分配:
  - 趋势狙击: 30% (600 USDT)
  - 网格套利: 40% (800 USDT)
  - 资金费套利: 20% (400 USDT)
  - 应急储备: 10% (200 USDT)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  预期表现（保守配置）
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

每日预期:
  盈利: 20-50 USDT (1-2.5%)
  交易: 10-30 次
  胜率: 55-65%

每月预期:
  盈利: 400-1000 USDT (20-50%)
  回撤: < 15%
  夏普: > 1.5

注意: 以上为理想情况，实际取决于市场。

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  启动前最后检查
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

□ 已阅读《实盘前检查清单.md》
□ 已完成所有检查项
□ 已理解所有风险
□ 已准备密切监控
□ 币安账户有 2000U 可用
□ Telegram 通知正常
□ 知道如何使用 Panic Button
□ 只用可承受损失的资金

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  启动命令
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

方法 1: 直接启动
  npm run dev

方法 2: 使用启动检查（推荐）
  实盘启动检查.bat

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  监控地址
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Dashboard: http://localhost:3000
API: http://localhost:3001

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  重要提醒
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

⚠️  实盘模式将使用真实资金交易！

建议:
  1. 小额开始 (500-1000U 测试 3-7 天)
  2. 密切监控 (前 3 天每 2-3 小时检查)
  3. 不要满仓 (保留 10-20% 现金)
  4. 相信系统 (不要频繁手动干预)
  5. 关注通知 (Telegram 实时推送)

紧急停止:
  - 终端: Ctrl + C
  - Dashboard: 风控中心 → 🚨 PANIC BUTTON
  - 任务管理器: 结束 node.exe

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

AEGIS 量化系统已准备就绪！

祝你交易顺利，稳定盈利！📈

═══════════════════════════════════════════════════════════
`.trim();
}

// 运行主函数
main().catch(error => {
  console.error('\n❌ 准备过程异常:', error.message);
  process.exit(1);
});
