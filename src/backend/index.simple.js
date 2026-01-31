// AEGIS 量化系統 - 後端主入口（简化版 - 仅核心功能）
require('dotenv').config();
const config = require('../config');
const logger = require('../utils/logger').system;

// 核心模塊
const BinanceClient = require('./core/exchange/BinanceClient');
const MatrixStrategyV3 = require('./core/strategy/MatrixStrategyV3');
const DoctorGuardian = require('./core/risk/DoctorGuardian');
const TelegramNotifier = require('./core/notifications/TelegramNotifier');
const ApiServer = require('../api');

class AegisQuantSystem {
  constructor() {
    this.binance = null;
    this.strategy = null;
    this.doctor = null;
    this.telegram = null;
    this.api = null;
    this.isRunning = false;
  }

  async initialize() {
    try {
      logger.info('========================================');
      logger.info('🦅 AEGIS 量化系統正在啟動（简化版）...');
      logger.info('========================================');
      
      // 顯示配置
      logger.info('系統配置:', {
        env: config.env,
        testnet: config.binance.testnet,
        autoTrading: config.system.autoTradingEnabled
      });

      // 1. 初始化 Binance 客戶端
      logger.info('步驟 1/4: 初始化 Binance 連接...');
      this.binance = BinanceClient.getInstance();
      await this.binance.init();

      // 2. 初始化風控系統
      logger.info('步驟 2/4: 初始化 Doctor Guardian...');
      this.doctor = new DoctorGuardian(this.binance);
      
      // 3. 初始化策略引擎
      logger.info('步驟 3/4: 初始化 Matrix Strategy V3...');
      this.strategy = new MatrixStrategyV3(this.binance, this.doctor);

      // 4. 初始化 Telegram 通知
      logger.info('步驟 4/4: 初始化 Telegram 通知...');
      this.telegram = new TelegramNotifier();

      logger.info('✅ 系統初始化完成');
      this.isRunning = true;

    } catch (error) {
      logger.error('❌ 系統初始化失敗', { error: error.message });
      process.exit(1);
    }
  }

  async start() {
    try {
      if (!this.isRunning) {
        logger.error('系統未初始化');
        return;
      }

      logger.info('========================================');
      logger.info('🚀 啟動所有服務...');
      logger.info('========================================');

      // 1. 啟動風控（必須先啟動）
      logger.info('[1/2] 啟動 Doctor Guardian...');
      await this.doctor.start();

      // 2. 啟動策略（如果允許自動交易）
      if (config.system.autoTradingEnabled) {
        logger.info('[2/2] 啟動 Matrix Strategy V3...');
        await this.strategy.start();
      } else {
        logger.warn('[2/2] 自動交易未啟用，策略待機中');
      }

      logger.info('========================================');
      logger.info('✅ AEGIS 量化系統運行中（核心模式）');
      logger.info('========================================');

      // 发送启动通知
      if (this.telegram) {
        await this.telegram.notifySystemStartup();
      }

      // 定期顯示系統狀態
      setInterval(async () => {
        await this.printStatus();
      }, 300000); // 每 5 分鐘

      // 立即顯示一次
      setTimeout(() => this.printStatus(), 5000);

    } catch (error) {
      logger.error('❌ 系統啟動失敗', { error: error.message });
      await this.shutdown();
    }
  }

  async printStatus() {
    try {
      const equity = await this.binance.getEquity();
      const doctorStats = this.doctor.getStats();
      const strategyStatus = this.strategy.getStatus();

      logger.info('========== 系統狀態 ==========');
      logger.info(`淨值: ${equity.equity.toFixed(2)} USDT`);
      logger.info(`未實現盈虧: ${equity.unrealizedPnl.toFixed(2)} USDT`);
      logger.info(`Care Level: ${doctorStats.careLevel}`);
      logger.info(`回撤: ${(doctorStats.currentDrawdown * 100).toFixed(2)}%`);
      logger.info(`策略運行: ${strategyStatus.isRunning ? '是' : '否'}`);
      logger.info(`當前模式: ${strategyStatus.currentMode || 'N/A'}`);
      logger.info(`總交易: ${strategyStatus.stats.totalTrades}`);
      logger.info('=============================');
    } catch (error) {
      logger.error('獲取狀態失敗', { error: error.message });
    }
  }

  async shutdown() {
    logger.info('========================================');
    logger.info('正在關閉系統...');
    logger.info('========================================');

    try {
      // 1. 停止策略
      if (this.strategy && this.strategy.isRunning) {
        logger.info('[1/3] 停止策略...');
        await this.strategy.stop();
      }

      // 2. 停止風控
      if (this.doctor && this.doctor.isRunning) {
        logger.info('[2/3] 停止 Doctor Guardian...');
        await this.doctor.stop();
      }

      // 3. 關閉 Binance 連接
      if (this.binance) {
        logger.info('[3/3] 關閉 Binance 連接...');
        await this.binance.close();
      }

      logger.info('========================================');
      logger.info('✅ 系統已安全關閉');
      logger.info('========================================');
      
      // 发送关闭通知
      if (this.telegram) {
        await this.telegram.notifySystemShutdown('正常關閉');
      }
      
      process.exit(0);
    } catch (error) {
      logger.error('❌ 關閉系統時出錯', { error: error.message });
      process.exit(1);
    }
  }
}

// 創建系統實例
const system = new AegisQuantSystem();

// 優雅退出處理
process.on('SIGINT', async () => {
  logger.warn('收到 SIGINT 信號');
  await system.shutdown();
});

process.on('SIGTERM', async () => {
  logger.warn('收到 SIGTERM 信號');
  await system.shutdown();
});

process.on('uncaughtException', (error) => {
  logger.error('未捕獲的異常', { error: error.message, stack: error.stack });
  system.shutdown();
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('未處理的 Promise 拒絕', { reason });
  system.shutdown();
});

// 啟動系統
(async () => {
  await system.initialize();
  await system.start();
})();

module.exports = AegisQuantSystem;
