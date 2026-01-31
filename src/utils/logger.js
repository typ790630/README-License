// 日誌系統 - 實盤級別日誌（北京時間，優化內存）
const winston = require('winston');
const path = require('path');
const fs = require('fs');
const config = require('../config');

// 導入時區工具
let formatBeijingTime;
try {
  const timezone = require('./timezone');
  formatBeijingTime = timezone.formatBeijingTime;
} catch (error) {
  // 如果moment-timezone未安裝，使用本地時間
  formatBeijingTime = () => {
    const now = new Date();
    const beijingTime = new Date(now.getTime() + (8 * 60 * 60 * 1000) - (now.getTimezoneOffset() * 60 * 1000));
    return beijingTime.toISOString().replace('T', ' ').substr(0, 23);
  };
}

// 確保日誌目錄存在
const logDir = config.logging.dir;
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

// 自定義日誌格式（使用北京時間）
const logFormat = winston.format.combine(
  winston.format.timestamp({ 
    format: () => formatBeijingTime('YYYY-MM-DD HH:mm:ss.SSS')
  }),
  winston.format.errors({ stack: true }),
  winston.format.printf(({ timestamp, level, message, category, ...meta }) => {
    const metaStr = Object.keys(meta).length ? JSON.stringify(meta) : '';
    const cat = category ? `[${category}]` : '';
    return `${timestamp} ${level.toUpperCase()} ${cat} ${message} ${metaStr}`;
  })
);

// 創建不同類別的 logger
const createLogger = (category) => {
  return winston.createLogger({
    level: config.logging.level,
    format: logFormat,
    defaultMeta: { category },
    transports: [
      // 控制台輸出（彩色）
      new winston.transports.Console({
        format: winston.format.combine(
          winston.format.colorize(),
          logFormat
        )
      }),
      // 所有日誌（優化：5MB，最多3個文件）
      new winston.transports.File({
        filename: path.join(logDir, 'combined.log'),
        maxsize: 5242880, // 5MB（減少內存占用）
        maxFiles: 3,
        tailable: true,
        zippedArchive: false // 不壓縮以加快速度
      }),
      // 錯誤日誌（優化：5MB，最多2個文件）
      new winston.transports.File({
        filename: path.join(logDir, 'error.log'),
        level: 'error',
        maxsize: 5242880, // 5MB
        maxFiles: 2,
        tailable: true
      }),
      // 分類日誌（優化：3MB，最多2個文件）
      new winston.transports.File({
        filename: path.join(logDir, `${category}.log`),
        maxsize: 3145728, // 3MB
        maxFiles: 2,
        tailable: true
      })
    ]
  });
};

// 導出不同類別的 logger
module.exports = {
  system: createLogger('SYSTEM'),
  strategy: createLogger('STRATEGY'),
  whale: createLogger('WHALE'),
  risk: createLogger('RISK'),
  evolution: createLogger('EVOLUTION'),
  api: createLogger('API'),
  exchange: createLogger('EXCHANGE'),
  pool: createLogger('POOL'),
  
  // 新增模塊日誌
  ai: createLogger('AI'),
  health: createLogger('HEALTH'),
  maintenance: createLogger('MAINTENANCE'),
  backup: createLogger('BACKUP'),
  monitor: createLogger('MONITOR'),
  storage: createLogger('STORAGE'),
  emergency: createLogger('EMERGENCY'),
  coinSelector: createLogger('COIN-SELECT'),
  
  // 通用 logger
  log: (category, level, message, meta = {}) => {
    const logger = createLogger(category);
    logger[level](message, meta);
  }
};
