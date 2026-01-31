// 时区工具 - 统一使用北京时间
const moment = require('moment-timezone');

// 北京时区
const BEIJING_TZ = 'Asia/Shanghai';

/**
 * 获取当前北京时间
 */
function getBeijingTime() {
  return moment().tz(BEIJING_TZ);
}

/**
 * 格式化北京时间
 */
function formatBeijingTime(format = 'YYYY-MM-DD HH:mm:ss') {
  return getBeijingTime().format(format);
}

/**
 * 获取北京时间戳
 */
function getBeijingTimestamp() {
  return getBeijingTime().valueOf();
}

/**
 * 将UTC时间转换为北京时间
 */
function utcToBeijing(utcTime) {
  return moment(utcTime).tz(BEIJING_TZ);
}

/**
 * 获取今天的日期字符串（北京时间）
 */
function getTodayString() {
  return getBeijingTime().format('YYYY-MM-DD');
}

/**
 * 获取当前小时（北京时间）
 */
function getCurrentHour() {
  return getBeijingTime().hour();
}

/**
 * 判断是否是北京时间的晚上8点
 */
function isBeijing8PM() {
  return getCurrentHour() === 20;
}

/**
 * 获取下一个北京时间8点的延迟毫秒数
 */
function getDelayToNext8PM() {
  const now = getBeijingTime();
  const next8PM = getBeijingTime().hour(20).minute(0).second(0).millisecond(0);
  
  if (now.isAfter(next8PM)) {
    next8PM.add(1, 'day');
  }
  
  return next8PM.diff(now);
}

module.exports = {
  BEIJING_TZ,
  getBeijingTime,
  formatBeijingTime,
  getBeijingTimestamp,
  utcToBeijing,
  getTodayString,
  getCurrentHour,
  isBeijing8PM,
  getDelayToNext8PM
};
