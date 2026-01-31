// 自动备份系统 - 多级备份策略
const fs = require('fs').promises;
const path = require('path');
const logger = require('../../../utils/logger').backup;

class BackupSystem {
  constructor() {
    this.backupDir = path.join(__dirname, '../../../backups');
    this.isRunning = false;
    
    // 备份策略
    this.strategy = {
      hourly: {
        interval: 3600000,      // 每小时
        retention: 24,          // 保留24小时
        enabled: true
      },
      daily: {
        interval: 86400000,     // 每天
        retention: 30,          // 保留30天
        enabled: true
      }
    };

    this.backupHistory = [];
    this.ensureBackupDir();
  }

  // ========== 初始化 ==========

  async ensureBackupDir() {
    try {
      await fs.mkdir(this.backupDir, { recursive: true });
      logger.info('📁 备份目录已就绪', { dir: this.backupDir });
    } catch (error) {
      logger.error('创建备份目录失败', { error: error.message });
    }
  }

  // ========== 启动自动备份 ==========

  start() {
    if (this.isRunning) return;

    logger.info('💾 自动备份系统启动');
    this.isRunning = true;

    // 小时备份
    if (this.strategy.hourly.enabled) {
      this.hourlyLoop = setInterval(async () => {
        await this.createBackup('hourly');
      }, this.strategy.hourly.interval);

      // 启动时立即备份
      this.createBackup('hourly');
    }

    // 每日备份
    if (this.strategy.daily.enabled) {
      this.dailyLoop = setInterval(async () => {
        await this.createBackup('daily');
      }, this.strategy.daily.interval);
    }
  }

  stop() {
    if (this.hourlyLoop) clearInterval(this.hourlyLoop);
    if (this.dailyLoop) clearInterval(this.dailyLoop);
    
    this.isRunning = false;
    logger.info('⏸️  自动备份系统已停止');
  }

  // ========== 创建备份 ==========

  async createBackup(type = 'manual') {
    const timestamp = Date.now();
    const backupId = `backup_${type}_${timestamp}`;

    logger.info(`💾 创建${type}备份`, { backupId });

    try {
      // 收集需要备份的数据
      const backupData = await this.collectBackupData();

      // 创建备份文件
      const backupPath = path.join(
        this.backupDir,
        `${backupId}.json`
      );

      await fs.writeFile(
        backupPath,
        JSON.stringify(backupData, null, 2),
        'utf8'
      );

      // 记录备份历史
      this.backupHistory.push({
        id: backupId,
        type,
        timestamp,
        path: backupPath,
        size: (await fs.stat(backupPath)).size
      });

      logger.info('✅ 备份创建成功', {
        id: backupId,
        size: ((await fs.stat(backupPath)).size / 1024).toFixed(2) + ' KB'
      });

      // 清理旧备份
      await this.cleanOldBackups(type);

      return { success: true, backupId, path: backupPath };

    } catch (error) {
      logger.error('创建备份失败', { error: error.message });
      return { success: false, error: error.message };
    }
  }

  // ========== 收集备份数据 ==========

  async collectBackupData() {
    const data = {
      timestamp: Date.now(),
      version: require('../../../../package.json').version || '1.0.0',
      
      // 配置数据
      config: {
        // 只备份非敏感配置
        strategy: {
          adxThreshold: 25,
          grid: {}
        }
      },

      // 系统状态
      system: {
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        platform: process.platform
      },

      // 全局状态
      globals: {
        TRADING_BLOCKED: global.TRADING_BLOCKED || false,
        SYSTEM_LOCKED: global.SYSTEM_LOCKED || false,
        WATERLINE_CRITICAL: global.WATERLINE_CRITICAL || false
      }
    };

    // 尝试读取交易历史
    try {
      const tradesFile = path.join(__dirname, '../../../data/trades.json');
      const tradesData = await fs.readFile(tradesFile, 'utf8');
      data.trades = JSON.parse(tradesData);
    } catch (error) {
      data.trades = [];
    }

    return data;
  }

  // ========== 清理旧备份 ==========

  async cleanOldBackups(type) {
    try {
      const retention = this.strategy[type]?.retention || 24;
      const cutoff = Date.now() - (retention * 3600000);

      // 获取所有备份文件
      const files = await fs.readdir(this.backupDir);
      
      for (const file of files) {
        if (file.includes(`backup_${type}_`)) {
          const filePath = path.join(this.backupDir, file);
          const stats = await fs.stat(filePath);
          
          // 如果文件太旧，删除
          if (stats.mtimeMs < cutoff) {
            await fs.unlink(filePath);
            logger.info(`🗑️  删除旧备份: ${file}`);
          }
        }
      }

      // 清理历史记录
      this.backupHistory = this.backupHistory.filter(
        b => b.timestamp > cutoff
      );

    } catch (error) {
      logger.error('清理旧备份失败', { error: error.message });
    }
  }

  // ========== 恢复备份 ==========

  async restore(backupId) {
    logger.warn('🔄 开始恢复备份', { backupId });

    try {
      // 查找备份文件
      const backup = this.backupHistory.find(b => b.id === backupId);
      
      if (!backup) {
        throw new Error('备份不存在');
      }

      // 读取备份数据
      const backupData = JSON.parse(
        await fs.readFile(backup.path, 'utf8')
      );

      logger.info('📂 备份数据已加载', {
        timestamp: new Date(backupData.timestamp).toLocaleString(),
        version: backupData.version
      });

      // 恢复全局状态
      if (backupData.globals) {
        global.TRADING_BLOCKED = backupData.globals.TRADING_BLOCKED;
        global.SYSTEM_LOCKED = backupData.globals.SYSTEM_LOCKED;
        global.WATERLINE_CRITICAL = backupData.globals.WATERLINE_CRITICAL;
      }

      logger.info('✅ 备份恢复完成');
      
      return { success: true, data: backupData };

    } catch (error) {
      logger.error('恢复备份失败', { error: error.message });
      return { success: false, error: error.message };
    }
  }

  // ========== 列出所有备份 ==========

  async listBackups(type = null) {
    try {
      const files = await fs.readdir(this.backupDir);
      const backups = [];

      for (const file of files) {
        if (file.startsWith('backup_') && file.endsWith('.json')) {
          if (type && !file.includes(`backup_${type}_`)) {
            continue;
          }

          const filePath = path.join(this.backupDir, file);
          const stats = await fs.stat(filePath);

          backups.push({
            filename: file,
            path: filePath,
            size: stats.size,
            created: stats.birthtime,
            modified: stats.mtime
          });
        }
      }

      // 按时间排序（最新的在前）
      backups.sort((a, b) => b.modified - a.modified);

      return backups;

    } catch (error) {
      logger.error('列出备份失败', { error: error.message });
      return [];
    }
  }

  // ========== 获取状态 ==========

  getStatus() {
    return {
      isRunning: this.isRunning,
      strategy: this.strategy,
      backupDir: this.backupDir,
      recentBackups: this.backupHistory.slice(-10).reverse(),
      summary: {
        totalBackups: this.backupHistory.length,
        oldestBackup: this.backupHistory.length > 0
          ? new Date(this.backupHistory[0].timestamp).toLocaleString()
          : 'N/A',
        latestBackup: this.backupHistory.length > 0
          ? new Date(this.backupHistory[this.backupHistory.length - 1].timestamp).toLocaleString()
          : 'N/A'
      }
    };
  }
}

module.exports = BackupSystem;
