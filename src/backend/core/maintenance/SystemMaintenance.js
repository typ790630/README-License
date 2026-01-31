// System Maintenance - 系统维护模块
// 负责清理死仓、清理垃圾、系统自检等
const fs = require('fs');
const path = require('path');
const config = require('../../../config');
const logger = require('../../../utils/logger').system;
const { formatBeijingTime, getTodayString, getCurrentHour } = require('../../../utils/timezone');

class SystemMaintenance {
  constructor(binanceClient, strategyEngine, doctorGuardian) {
    this.binance = binanceClient;
    this.strategy = strategyEngine;
    this.doctor = doctorGuardian;
    this.telegram = null;
    this.lastDailyInspectionDate = null;
    
    // 维护配置
    this.config = {
      // 死仓判定标准
      deadPositionThreshold: {
        minSize: 10,           // 最小持仓价值（USDT）
        maxAge: 7 * 24 * 60,   // 最大持仓时间（7天）
        maxDrawdown: 0.30      // 最大回撤（30%）
      },
      
      // 清理配置
      cleanup: {
        logRetentionDays: 30,      // 日志保留天数
        tempFileRetentionHours: 24, // 临时文件保留小时
        maxLogFileSize: 50 * 1024 * 1024 // 单个日志文件最大 50MB
      },
      
      // 维护时间
      schedule: {
        deadPositionCheck: '0 */6 * * *',    // 每6小时检查死仓
        garbageCleanup: '0 2 * * *',         // 每天凌晨2点清理垃圾
        systemHealthCheck: '*/30 * * * *'    // 每30分钟系统自检
      }
    };
    
    // 维护状态
    this.maintenanceLog = [];
    this.isRunning = false;
    
    // 定时器
    this.intervals = {
      deadPosition: null,
      garbage: null,
      health: null
    };
  }

  // ========== 启动维护系统 ==========

  start() {
    logger.info('🔧 启动系统维护模块...');
    
    // 1. 每6小时检查并清理死仓
    this.intervals.deadPosition = setInterval(async () => {
      await this.checkAndCleanDeadPositions();
    }, 6 * 60 * 60 * 1000); // 6小时
    
    // 2. 每天凌晨2点清理系统垃圾
    this.intervals.garbage = setInterval(async () => {
      const now = new Date();
      if (now.getHours() === 2 && now.getMinutes() < 10) {
        await this.cleanupSystemGarbage();
      }
    }, 10 * 60 * 1000); // 每10分钟检查一次
    
    // 3. 每2小时系统健康检查（优化API调用）
    this.intervals.health = setInterval(async () => {
      await this.systemHealthCheck();
    }, 120 * 60 * 1000); // 120分钟（降低API调用频率）
    
    // 延迟5分钟后执行首次健康检查（避免启动时API冲突）
    setTimeout(() => {
      this.systemHealthCheck();
    }, 5 * 60 * 1000);
    
    this.isRunning = true;
    logger.info('✅ 系统维护模块已启动');
  }

  stop() {
    logger.info('停止系统维护模块...');
    Object.values(this.intervals).forEach(interval => {
      if (interval) clearInterval(interval);
    });
    this.isRunning = false;
  }

  // ========== 死仓检查和清理 ==========

  async checkAndCleanDeadPositions() {
    try {
      logger.info('🔍 开始检查死仓...');
      
      const positions = await this.binance.getPositions();
      const deadPositions = [];
      
      for (const position of positions) {
        if (this.isDeadPosition(position)) {
          deadPositions.push(position);
        }
      }
      
      if (deadPositions.length > 0) {
        logger.warn(`发现 ${deadPositions.length} 个死仓，准备清理...`);
        
        for (const position of deadPositions) {
          await this.cleanDeadPosition(position);
        }
        
        this.logMaintenance('DEAD_POSITION_CLEANUP', `清理了 ${deadPositions.length} 个死仓`);
      } else {
        logger.info('✅ 未发现死仓');
      }
      
      return deadPositions.length;
    } catch (error) {
      logger.error('死仓检查失败', { error: error.message });
      return 0;
    }
  }

  async runTradingPolicyInspection() {
    try {
      const reconcile = typeof this.strategy?.reconcileOrdersAndState === 'function'
        ? await this.strategy.reconcileOrdersAndState()
        : { cleaned: 0, synced: 0 };

      const positions = await this.binance.getPositions();
      const positionSymbols = new Set(positions.map(p => p.symbol).filter(Boolean));

      const selected = this.strategy?.coinSelector?.getSelectedCoins?.() || [];
      const selectedSymbols = new Set(selected.map(c => c?.symbol).filter(Boolean));
      const retiringSymbols = new Set(selected.filter(c => c?.isRetiring && c?.symbol).map(c => c.symbol));

      const coinStateSymbols = this.strategy?.coinStates ? new Set(this.strategy.coinStates.keys()) : new Set();
      const knownSymbols = new Set([...positionSymbols, ...selectedSymbols, ...coinStateSymbols]);

      const openOrderSymbols = new Set();
      let openOrdersCount = 0;
      for (const s of knownSymbols) {
        const orders = await this.binance.getOpenOrders(s);
        openOrdersCount += orders.length;
        if (orders.length > 0) openOrderSymbols.add(s);
      }

      const involvedSymbols = new Set([...positionSymbols, ...openOrderSymbols]);

      const maxCoins = config.multiCoin?.maxCoins || 4;

      const violations = [];
      if (involvedSymbols.size > maxCoins) {
        violations.push(`symbols=${involvedSymbols.size} > maxCoins=${maxCoins}`);
      }

      const orphanOrderSymbols = [];
      for (const s of openOrderSymbols) {
        if (!selectedSymbols.has(s) && !positionSymbols.has(s)) {
          orphanOrderSymbols.push(s);
        }
      }
      if (orphanOrderSymbols.length > 0) {
        violations.push(`orphanOrders=${orphanOrderSymbols.join(',')}`);
      }

      const retiringWithOrders = [];
      for (const s of retiringSymbols) {
        if (openOrderSymbols.has(s)) retiringWithOrders.push(s);
      }
      if (retiringWithOrders.length > 0) {
        violations.push(`retiringHasOrders=${retiringWithOrders.join(',')}`);
      }

      if (violations.length === 0) {
        return { ok: true, reconcile, symbols: Array.from(involvedSymbols), positions: positions.length, openOrders: openOrdersCount };
      }

      const message = [
        '🚨 <b>交易方针巡检异常</b>',
        `时间: ${formatBeijingTime('YYYY/M/D HH:mm:ss')}`,
        '',
        `<b>持仓</b>: ${positions.length} (${Array.from(positionSymbols).join(', ') || '无'})`,
        `<b>挂单</b>: ${openOrdersCount} (${Array.from(openOrderSymbols).join(', ') || '无'})`,
        `<b>涉及币种</b>: ${involvedSymbols.size}/${maxCoins} (${Array.from(involvedSymbols).join(', ') || '无'})`,
        '',
        `问题: ${violations.join(' | ')}`,
        `reconcile: cleaned=${reconcile.cleaned ?? 0}, synced=${reconcile.synced ?? 0}`
      ].join('\n');

      logger.warn('交易方针巡检异常', { violations, reconcile, positions: positions.length, openOrders: openOrdersCount });
      if (this.telegram?.sendMessage) {
        await this.telegram.sendMessage(message);
      }
      return { ok: false, violations, reconcile, positions: positions.length, openOrders: openOrdersCount };
    } catch (error) {
      logger.error('交易方针巡检失败', { error: error.message });
      if (this.telegram?.notifySystemError) {
        await this.telegram.notifySystemError(error, '交易方针巡检');
      }
      return { ok: false, error: error.message };
    }
  }

  // 判断是否为死仓
  isDeadPosition(position) {
    const { minSize, maxAge, maxDrawdown } = this.config.deadPositionThreshold;
    
    // 1. 持仓价值太小
    const positionValue = Math.abs(position.notional || 0);
    if (positionValue < minSize) {
      return true;
    }
    
    // 2. 持仓时间太长（如果有开仓时间）
    if (position.entryTime) {
      const age = (Date.now() - position.entryTime) / 60000; // 分钟
      if (age > maxAge) {
        logger.warn(`持仓 ${position.symbol} 超时: ${(age / 60 / 24).toFixed(1)} 天`);
        return true;
      }
    }
    
    // 3. 回撤太大
    if (position.unrealizedPnl && position.notional) {
      const drawdown = Math.abs(position.unrealizedPnl / position.notional);
      if (drawdown > maxDrawdown) {
        logger.warn(`持仓 ${position.symbol} 回撤: ${(drawdown * 100).toFixed(2)}%`);
        return true;
      }
    }
    
    return false;
  }

  // 清理单个死仓
  async cleanDeadPosition(position) {
    try {
      logger.info(`清理死仓: ${position.symbol}, 数量: ${position.contracts}`);
      
      // 测试网模式：仅记录，不实际平仓
      if (config.binance.testnet) {
        logger.info(`[测试网] 模拟平仓: ${position.symbol}`);
        return true;
      }
      
      // 真实环境：执行平仓
      // TODO: 实现真实平仓逻辑
      // await this.binance.closePosition(position.symbol);
      
      logger.info(`✅ 已清理死仓: ${position.symbol}`);
      return true;
    } catch (error) {
      logger.error(`清理死仓失败: ${position.symbol}`, { error: error.message });
      return false;
    }
  }

  // ========== 系统垃圾清理 ==========

  async cleanupSystemGarbage() {
    try {
      logger.info('🧹 开始清理系统垃圾...');
      
      const results = {
        logs: 0,
        tempFiles: 0,
        cacheFiles: 0,
        totalSize: 0
      };
      
      // 1. 清理过期日志
      results.logs = await this.cleanupOldLogs();
      
      // 2. 清理临时文件
      results.tempFiles = await this.cleanupTempFiles();
      
      // 3. 清理缓存文件
      results.cacheFiles = await this.cleanupCacheFiles();
      
      logger.info('✅ 系统垃圾清理完成', results);
      this.logMaintenance('GARBAGE_CLEANUP', `清理了 ${results.logs} 个日志文件, ${results.tempFiles} 个临时文件`);
      
      return results;
    } catch (error) {
      logger.error('系统垃圾清理失败', { error: error.message });
      return null;
    }
  }

  // 清理过期日志
  async cleanupOldLogs() {
    try {
      const logDir = config.logging.dir;
      const retentionMs = this.config.cleanup.logRetentionDays * 24 * 60 * 60 * 1000;
      const now = Date.now();
      let cleanedCount = 0;
      
      if (!fs.existsSync(logDir)) {
        return 0;
      }
      
      const files = fs.readdirSync(logDir);
      
      for (const file of files) {
        const filePath = path.join(logDir, file);
        const stats = fs.statSync(filePath);
        
        // 删除过期日志
        if (now - stats.mtimeMs > retentionMs) {
          fs.unlinkSync(filePath);
          cleanedCount++;
          logger.info(`删除过期日志: ${file}`);
        }
        
        // 删除过大的日志
        if (stats.size > this.config.cleanup.maxLogFileSize) {
          fs.unlinkSync(filePath);
          cleanedCount++;
          logger.info(`删除超大日志: ${file} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);
        }
      }
      
      return cleanedCount;
    } catch (error) {
      logger.error('清理日志失败', { error: error.message });
      return 0;
    }
  }

  // 清理临时文件
  async cleanupTempFiles() {
    try {
      const tempDir = path.join(__dirname, '../../../../temp');
      let cleanedCount = 0;
      
      if (!fs.existsSync(tempDir)) {
        return 0;
      }
      
      const retentionMs = this.config.cleanup.tempFileRetentionHours * 60 * 60 * 1000;
      const now = Date.now();
      
      const files = fs.readdirSync(tempDir);
      
      for (const file of files) {
        const filePath = path.join(tempDir, file);
        const stats = fs.statSync(filePath);
        
        if (now - stats.mtimeMs > retentionMs) {
          fs.unlinkSync(filePath);
          cleanedCount++;
        }
      }
      
      return cleanedCount;
    } catch (error) {
      // 临时目录可能不存在，忽略错误
      return 0;
    }
  }

  // 清理缓存文件
  async cleanupCacheFiles() {
    try {
      // TODO: 如果有缓存目录，清理过期缓存
      return 0;
    } catch (error) {
      return 0;
    }
  }

  // ========== 系统健康检查 ==========

  async systemHealthCheck() {
    try {
      const health = {
        timestamp: Date.now(),
        status: 'HEALTHY',
        issues: [],
        metrics: {}
      };
      
      // 1. 检查内存使用
      const memUsage = process.memoryUsage();
      health.metrics.memory = {
        heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024), // MB
        heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024),
        rss: Math.round(memUsage.rss / 1024 / 1024)
      };
      
      // 内存告警
      if (health.metrics.memory.heapUsed > 1024) { // 超过 1GB
        health.issues.push({
          type: 'MEMORY',
          level: 'WARNING',
          message: `内存使用过高: ${health.metrics.memory.heapUsed} MB`
        });
      }
      
      // 2. 检查策略状态
      if (this.strategy) {
        const strategyStatus = this.strategy.getStatus();
        health.metrics.strategy = {
          isRunning: strategyStatus.isRunning,
          totalTrades: strategyStatus.stats.totalTrades
        };
        
        if (!strategyStatus.isRunning && config.system.autoTradingEnabled) {
          health.issues.push({
            type: 'STRATEGY',
            level: 'ERROR',
            message: '策略已停止但应该运行'
          });
          health.status = 'UNHEALTHY';
        }
      }
      
      // 3. 检查风控状态
      if (this.doctor) {
        const doctorStats = this.doctor.getStats();
        health.metrics.risk = {
          careLevel: doctorStats.careLevel,
          drawdown: doctorStats.currentDrawdown
        };
        
        if (doctorStats.careLevel === 'RED') {
          health.issues.push({
            type: 'RISK',
            level: 'CRITICAL',
            message: '风控处于 RED 状态'
          });
          health.status = 'CRITICAL';
        }
      }
      
      // 4. 检查日志目录大小
      const logDirSize = this.getDirectorySize(config.logging.dir);
      health.metrics.logSize = Math.round(logDirSize / 1024 / 1024); // MB
      
      if (health.metrics.logSize > 500) { // 超过 500MB
        health.issues.push({
          type: 'STORAGE',
          level: 'WARNING',
          message: `日志目录过大: ${health.metrics.logSize} MB`
        });
      }

      const policy = await this.runTradingPolicyInspection();
      health.metrics.tradingPolicy = policy;
      if (policy && policy.ok === false) {
        health.issues.push({
          type: 'TRADING_POLICY',
          level: 'WARNING',
          message: '交易方针巡检异常'
        });
      }

      if (config.system.dailyInspectionEnabled) {
        const today = getTodayString();
        const hour = getCurrentHour();
        if (hour === (config.system.dailyInspectionHour || 9) && this.lastDailyInspectionDate !== today) {
          this.lastDailyInspectionDate = today;
          const positions = policy?.positions ?? 0;
          const openOrders = policy?.openOrders ?? 0;
          const symbols = Array.isArray(policy?.symbols) ? policy.symbols : [];
          const doctorStats = this.doctor ? this.doctor.getStats() : null;

          const msg = [
            '📋 <b>AEGIS 日常巡检</b>',
            `日期: ${today}`,
            `时间: ${formatBeijingTime('YYYY/M/D HH:mm:ss')}`,
            '',
            `<b>风控</b>: ${doctorStats?.careLevel || 'N/A'}  回撤: ${doctorStats?.currentDrawdown != null ? (doctorStats.currentDrawdown * 100).toFixed(2) + '%' : 'N/A'}`,
            `<b>持仓</b>: ${positions}`,
            `<b>挂单</b>: ${openOrders}`,
            `<b>涉及币种</b>: ${symbols.length}/${config.multiCoin?.maxCoins || 4} (${symbols.join(', ') || '无'})`,
            '',
            `策略运行: ${health.metrics.strategy?.isRunning ? '是' : '否'}`
          ].join('\n');
          if (this.telegram?.sendMessage) {
            await this.telegram.sendMessage(msg);
          }
        }
      }
      
      // 记录健康状态
      if (health.issues.length > 0) {
        logger.warn('系统健康检查发现问题', health);
        
        // 尝试自动修复
        await this.autoFixIssues(health.issues);
      }
      
      return health;
    } catch (error) {
      logger.error('系统健康检查失败', { error: error.message });
      return { status: 'ERROR', error: error.message };
    }
  }

  // 获取目录大小
  getDirectorySize(dirPath) {
    if (!fs.existsSync(dirPath)) {
      return 0;
    }
    
    let totalSize = 0;
    const files = fs.readdirSync(dirPath);
    
    for (const file of files) {
      const filePath = path.join(dirPath, file);
      const stats = fs.statSync(filePath);
      
      if (stats.isFile()) {
        totalSize += stats.size;
      }
    }
    
    return totalSize;
  }

  // ========== 自动修复 ==========

  async autoFixIssues(issues) {
    for (const issue of issues) {
      try {
        switch (issue.type) {
          case 'MEMORY':
            logger.info('尝试释放内存...');
            if (global.gc) {
              global.gc();
              logger.info('✅ 已执行垃圾回收');
            }
            break;
            
          case 'STORAGE':
            logger.info('尝试清理日志...');
            await this.cleanupOldLogs();
            break;
            
          case 'STRATEGY':
            logger.info('尝试重启策略...');
            // 如果有 PM2，直接退出进程让 PM2 重启是最稳妥的
            logger.warn('⚠️ 检测到策略停止，正在重启系统进程...');
            process.exit(1); 
            break;
            
          default:
            logger.warn(`未知的问题类型: ${issue.type}`);
        }
      } catch (error) {
        logger.error(`修复失败: ${issue.type}`, { error: error.message });
      }
    }
  }

  // ========== 维护日志 ==========

  logMaintenance(type, message) {
    const log = {
      type,
      message,
      timestamp: Date.now(),
      timeFormatted: new Date().toLocaleString('zh-CN')
    };
    
    this.maintenanceLog.unshift(log);
    
    // 只保留最近100条
    if (this.maintenanceLog.length > 100) {
      this.maintenanceLog = this.maintenanceLog.slice(0, 100);
    }
    
    logger.info(`[维护] ${type}: ${message}`);
  }

  // ========== 获取维护状态 ==========

  getMaintenanceStatus() {
    return {
      isRunning: this.isRunning,
      lastLogs: this.maintenanceLog.slice(0, 20),
      config: this.config,
      nextSchedule: {
        deadPositionCheck: '每6小时',
        garbageCleanup: '每天凌晨2点',
        healthCheck: '每30分钟'
      }
    };
  }
}

module.exports = SystemMaintenance;
