const fs = require('fs');
const path = require('path');
const logger = require('../../utils/logger').system;

class EventStore {
  constructor(config) {
    this.config = config || require('../../../config/aegis.v4.json').storage;
    this.logPath = path.resolve(process.cwd(), this.config.event_log_path || 'data/events_v4.jsonl');
    
    // Ensure directory exists
    const dir = path.dirname(this.logPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  /**
   * Record a critical system event
   * @param {string} type - REGIME_UPDATE | ORCHESTRATOR_DECISION | etc.
   * @param {Object} payload - Event data
   * @param {string} severity - info | warn | error | critical
   */
  async record(type, payload, severity = 'info') {
    const event = {
      timestamp: Date.now(),
      type,
      payload,
      severity,
      version: '4.0.0'
    };

    try {
      const line = JSON.stringify(event) + '\n';
      fs.appendFileSync(this.logPath, line);
      
      // Also log to system logger for high severity
      if (severity === 'error' || severity === 'critical') {
        logger.error(`[EVENTSTORE] ${type}`, payload);
      }
    } catch (error) {
      console.error('Failed to write to EventStore', error);
    }
  }

  /**
   * Query recent events using a more memory-efficient approach
   * @param {Object} filter - {type, limit, severity}
   */
  async query(filter = {}) {
    try {
      if (!fs.existsSync(this.logPath)) return [];

      const limit = filter.limit || 100;
      const stats = fs.statSync(this.logPath);
      const fileSize = stats.size;
      
      // If file is small, just read it all
      if (fileSize < 1024 * 1024) { // < 1MB
        const content = fs.readFileSync(this.logPath, 'utf8');
        const lines = content.trim().split('\n').reverse();
        return this._processLines(lines, filter, limit);
      }

      // For larger files, read the last 1MB chunk
      const fd = fs.openSync(this.logPath, 'r');
      const bufferSize = Math.min(fileSize, 1024 * 1024);
      const buffer = Buffer.alloc(bufferSize);
      fs.readSync(fd, buffer, 0, bufferSize, fileSize - bufferSize);
      fs.closeSync(fd);

      const content = buffer.toString('utf8');
      const lines = content.split('\n').reverse();
      // First line might be partial since we cut at 1MB, skip it if it's the very first in reverse (which is last in file)
      // Actually reverse() makes the last line of file the first in array.
      // If the last line is empty (due to \n at end), shift it.
      if (lines[0] === '') lines.shift();
      
      return this._processLines(lines, filter, limit);
    } catch (error) {
      logger.error('Failed to query EventStore', { error: error.message });
      return [];
    }
  }

  _processLines(lines, filter, limit) {
    const events = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        if (filter.type && event.type !== filter.type) continue;
        if (filter.severity && event.severity !== filter.severity) continue;
        
        events.push(event);
        if (events.length >= limit) break;
      } catch (e) {
        // Skip corrupted lines
        continue;
      }
    }
    return events;
  }
}

module.exports = EventStore;
