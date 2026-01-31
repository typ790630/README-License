// 报告调度器 - 定时生成和发送报告
const schedule = require('node-schedule');
const logger = require('../../../utils/logger').system;

class ReportScheduler {
  constructor(reportGenerator, emailService) {
    this.reportGenerator = reportGenerator;
    this.emailService = emailService;
    this.jobs = {};
  }

  // 启动所有定时任务
  start() {
    logger.info('🕐 启动报告调度器...');

    // 每天中午12:00发送日报
    this.jobs.daily = schedule.scheduleJob('0 12 * * *', async () => {
      logger.info('⏰ 触发日报生成任务');
      await this.sendDailyReport();
    });

    // 每周一中午12:00发送周报
    this.jobs.weekly = schedule.scheduleJob('0 12 * * 1', async () => {
      logger.info('⏰ 触发周报生成任务');
      await this.sendWeeklyReport();
    });

    // 每月1号中午12:00发送月报
    this.jobs.monthly = schedule.scheduleJob('0 12 1 * *', async () => {
      logger.info('⏰ 触发月报生成任务');
      await this.sendMonthlyReport();
    });

    // 每小时生成快照
    this.jobs.snapshot = schedule.scheduleJob('0 * * * *', async () => {
      await this.generateSnapshot();
    });

    logger.info('✅ 报告调度器已启动');
    logger.info('  - 日报：每天 12:00');
    logger.info('  - 周报：每周一 12:00');
    logger.info('  - 月报：每月1号 12:00');
    logger.info('  - 快照：每小时');
  }

  // 停止所有定时任务
  stop() {
    logger.info('停止报告调度器...');
    
    Object.keys(this.jobs).forEach(key => {
      if (this.jobs[key]) {
        this.jobs[key].cancel();
      }
    });

    logger.info('✅ 报告调度器已停止');
  }

  // 发送日报
  async sendDailyReport() {
    try {
      logger.info('📊 生成并发送日报...');
      
      const report = await this.reportGenerator.generateDailyReport();
      const html = this.reportGenerator.formatReportToHTML(report);
      
      await this.emailService.sendDailyReport(html);
      
      logger.info('✅ 日报已发送');
    } catch (error) {
      logger.error('❌ 日报发送失败', { error: error.message });
    }
  }

  // 发送周报
  async sendWeeklyReport() {
    try {
      logger.info('📈 生成并发送周报...');
      
      const report = await this.reportGenerator.generateWeeklyReport();
      const html = this.reportGenerator.formatReportToHTML(report);
      
      await this.emailService.sendWeeklyReport(html);
      
      logger.info('✅ 周报已发送');
    } catch (error) {
      logger.error('❌ 周报发送失败', { error: error.message });
    }
  }

  // 发送月报
  async sendMonthlyReport() {
    try {
      logger.info('📊 生成并发送月报...');
      
      const report = await this.reportGenerator.generateMonthlyReport();
      const html = this.reportGenerator.formatReportToHTML(report);
      
      await this.emailService.sendMonthlyReport(html);
      
      logger.info('✅ 月报已发送');
    } catch (error) {
      logger.error('❌ 月报发送失败', { error: error.message });
    }
  }

  // 生成快照
  async generateSnapshot() {
    try {
      await this.reportGenerator.generateSnapshot();
      logger.info('📸 快照已生成');
    } catch (error) {
      logger.error('快照生成失败', { error: error.message });
    }
  }

  // 手动触发日报（用于测试）
  async triggerDailyReport() {
    logger.info('🔧 手动触发日报');
    await this.sendDailyReport();
  }
}

module.exports = ReportScheduler;
