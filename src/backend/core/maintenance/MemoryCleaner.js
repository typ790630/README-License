// 内存清理系统 - 定时清理防止内存泄漏
const logger = require('../../../utils/logger').maintenance;

class MemoryCleaner {
  constructor() {
    this.isRunning = false;
    this.cleanHistory = [];
    
    // 配置
    this.config = {
      interval: 3600000,        // 每小时清理一次
      memoryThreshold: 0.85,    // 内存使用超过85%触发清理
      forceGCEnabled: false     // 是否启用强制GC（需要--expose-gc）
    };

    // 检查是否启用了GC
    if (global.gc) {
      this.config.forceGCEnabled = true;
      logger.info('✅ 强制垃圾回收已启用');
    } else {
      logger.warn('⚠️  强制垃圾回收未启用，运行时添加 --expose-gc 标志可启用');
    }
  }

  // ========== 启动自动清理 ==========

  start() {
    if (this.isRunning) return;

    logger.info('🧹 内存清理系统启动');
    this.isRunning = true;

    // 定时清理
    this.cleanLoop = setInterval(async () => {
      await this.clean();
    }, this.config.interval);

    // 启动后立即清理一次
    this.clean();
  }

  stop() {
    if (this.cleanLoop) {
      clearInterval(this.cleanLoop);
      this.cleanLoop = null;
    }
    this.isRunning = false;
    logger.info('⏸️  内存清理系统已停止');
  }

  // ========== 执行清理 ==========

  async clean(force = false) {
    const before = process.memoryUsage();
    const beforeHeap = (before.heapUsed / 1024 / 1024).toFixed(2);

    logger.info('🧹 开始内存清理', {
      heapUsed: beforeHeap + ' MB',
      heapTotal: (before.heapTotal / 1024 / 1024).toFixed(2) + ' MB',
      rss: (before.rss / 1024 / 1024).toFixed(2) + ' MB'
    });

    try {
      // 1. 清理全局缓存
      this.clearGlobalCaches();

      // 2. 清理未使用的定时器（如果有）
      this.clearUnusedTimers();

      // 3. 强制垃圾回收（如果启用）
      if (this.config.forceGCEnabled && (force || this.shouldForceGC())) {
        logger.info('♻️  执行强制垃圾回收');
        global.gc();
      }

      // 等待GC完成
      await new Promise(resolve => setTimeout(resolve, 1000));

      // 获取清理后的内存
      const after = process.memoryUsage();
      const afterHeap = (after.heapUsed / 1024 / 1024).toFixed(2);
      const freed = parseFloat(beforeHeap) - parseFloat(afterHeap);

      logger.info('✅ 内存清理完成', {
        before: beforeHeap + ' MB',
        after: afterHeap + ' MB',
        freed: freed.toFixed(2) + ' MB'
      });

      // 记录历史
      this.cleanHistory.push({
        timestamp: Date.now(),
        before: parseFloat(beforeHeap),
        after: parseFloat(afterHeap),
        freed: parseFloat(freed.toFixed(2))
      });

      // 只保留最近100条
      if (this.cleanHistory.length > 100) {
        this.cleanHistory.shift();
      }

    } catch (error) {
      logger.error('内存清理失败', { error: error.message });
    }
  }

  // ========== 清理全局缓存 ==========

  clearGlobalCaches() {
    // 清理可能的全局缓存
    // 注意：这里需要根据实际情况调整

    // 示例：清理一些已知的缓存对象
    if (global.CACHE) {
      const cacheSize = Object.keys(global.CACHE).length;
      if (cacheSize > 0) {
        global.CACHE = {};
        logger.info(`清理全局缓存：${cacheSize}项`);
      }
    }

    // 清理旧的性能记录
    if (global.PERFORMANCE_RECORDS) {
      const records = global.PERFORMANCE_RECORDS.length;
      if (records > 1000) {
        global.PERFORMANCE_RECORDS = global.PERFORMANCE_RECORDS.slice(-1000);
        logger.info(`清理性能记录：保留最近1000条`);
      }
    }
  }

  // ========== 清理未使用的定时器 ==========

  clearUnusedTimers() {
    // Node.js会自动清理已完成的定时器
    // 这里主要是记录当前活跃的定时器数量
    
    const timers = process._getActiveHandles();
    const timersCount = timers.filter(h => h.constructor.name === 'Timeout').length;
    
    if (timersCount > 100) {
      logger.warn(`⚠️  活跃定时器过多：${timersCount}个`);
    } else {
      logger.debug(`活跃定时器：${timersCount}个`);
    }
  }

  // ========== 判断是否需要强制GC ==========

  shouldForceGC() {
    const memUsage = process.memoryUsage();
    const heapUsedPercent = memUsage.heapUsed / memUsage.heapTotal;

    return heapUsedPercent > this.config.memoryThreshold;
  }

  // ========== 手动触发清理 ==========

  async forceClean() {
    logger.info('🔧 手动触发内存清理');
    return await this.clean(true);
  }

  // ========== 获取内存统计 ==========

  getMemoryStats() {
    const memUsage = process.memoryUsage();
    
    return {
      heapUsed: (memUsage.heapUsed / 1024 / 1024).toFixed(2) + ' MB',
      heapTotal: (memUsage.heapTotal / 1024 / 1024).toFixed(2) + ' MB',
      rss: (memUsage.rss / 1024 / 1024).toFixed(2) + ' MB',
      external: (memUsage.external / 1024 / 1024).toFixed(2) + ' MB',
      heapPercent: ((memUsage.heapUsed / memUsage.heapTotal) * 100).toFixed(2) + '%'
    };
  }

  // ========== 获取状态 ==========

  getStatus() {
    return {
      isRunning: this.isRunning,
      config: this.config,
      currentMemory: this.getMemoryStats(),
      cleanHistory: this.cleanHistory.slice(-20).reverse(),
      summary: {
        totalCleans: this.cleanHistory.length,
        avgFreed: this.cleanHistory.length > 0
          ? (this.cleanHistory.reduce((sum, c) => sum + c.freed, 0) / this.cleanHistory.length).toFixed(2) + ' MB'
          : '0 MB',
        lastClean: this.cleanHistory.length > 0
          ? new Date(this.cleanHistory[this.cleanHistory.length - 1].timestamp).toLocaleString()
          : 'N/A'
      }
    };
  }

  // ========== 设置配置 ==========

  setConfig(newConfig) {
    this.config = {
      ...this.config,
      ...newConfig
    };

    logger.info('✅ 内存清理配置已更新', { config: this.config });

    // 如果正在运行，重启以应用新配置
    if (this.isRunning) {
      this.stop();
      this.start();
    }
  }
}

module.exports = MemoryCleaner;
