// AEGIS 实盘配置 - 2000U 专用
// 保守稳健型配置方案

module.exports = {
  // ========== 账户信息 ==========
  account: {
    initialBalance: 2000,           // 初始资金 2000 USDT
    currency: 'USDT',
    accountType: 'futures'           // 合约账户
  },

  // ========== 风控配置 ==========
  riskManagement: {
    // 最大仓位比例：40%（800 USDT）
    maxPositionSize: 0.40,
    
    // 最大回撤：15%（300 USDT）
    maxDrawdown: 0.15,
    
    // 单笔最大交易：5%（100 USDT）
    maxTradeSize: 0.05,
    
    // 最大杠杆：5倍（保守）
    maxLeverage: 5,
    
    // 止损比例：2%
    stopLossPercent: 0.02,
    
    // 止盈比例：5%
    takeProfitPercent: 0.05,
    
    // 每日最大亏损：5%（100 USDT）
    dailyMaxLoss: 0.05,
    
    // 最大同时持仓数
    maxPositions: 5,
    
    // Care Level 阈值
    careLevels: {
      GREEN: {
        maxDrawdown: 0.05,          // 0-5% 回撤
        maxPositions: 5,
        maxLeverage: 5,
        allowNewTrades: true
      },
      YELLOW: {
        maxDrawdown: 0.10,          // 5-10% 回撤
        maxPositions: 3,
        maxLeverage: 3,
        allowNewTrades: true
      },
      ORANGE: {
        maxDrawdown: 0.15,          // 10-15% 回撤
        maxPositions: 1,
        maxLeverage: 2,
        allowNewTrades: false       // 只平仓不开仓
      },
      RED: {
        maxDrawdown: 0.20,          // 超过 15% 回撤
        maxPositions: 0,
        maxLeverage: 1,
        action: 'FREEZE_ALL'        // 冻结所有交易
      }
    }
  },

  // ========== 策略配置 ==========
  strategies: {
    // 1. 趋势狙击（Sniper）
    sniper: {
      enabled: true,
      allocation: 0.30,             // 30% 资金（600 USDT）
      
      params: {
        minVolume: 1000000,         // 最小交易量 100万
        trendThreshold: 0.02,       // 趋势阈值 2%
        entryConfidence: 0.70,      // 入场信心 70%
        positionSize: 0.10,         // 单次仓位 10%（200U）
        stopLoss: 0.02,             // 止损 2%
        takeProfit: 0.05,           // 止盈 5%
        maxHoldTime: 24,            // 最长持仓 24 小时
        trailingStop: 0.015         // 移动止损 1.5%
      },
      
      indicators: {
        rsi: { period: 14, overbought: 70, oversold: 30 },
        macd: { fast: 12, slow: 26, signal: 9 },
        ema: { periods: [20, 50, 200] }
      }
    },

    // 2. 网格套利（Grid）
    grid: {
      enabled: true,
      allocation: 0.40,             // 40% 资金（800 USDT）
      
      params: {
        gridLevels: 5,              // 网格层数
        gridSpacing: 0.005,         // 网格间距 0.5%
        basePrice: 'market',        // 基准价格（市价）
        upperRange: 0.025,          // 上限 2.5%
        lowerRange: 0.025,          // 下限 2.5%
        profitPerGrid: 0.003,       // 每格利润 0.3%
        reinvestProfit: true,       // 利润再投资
        rebalanceInterval: 3600     // 再平衡间隔（秒）
      },
      
      coins: ['BTC/USDT', 'ETH/USDT']  // 网格币种
    },

    // 3. 资金费套利（Funding Rate）
    funding: {
      enabled: true,
      allocation: 0.20,             // 20% 资金（400 USDT）
      
      params: {
        minRate: 0.0005,            // 最低费率 0.05%
        targetRate: 0.001,          // 目标费率 0.1%
        positionSize: 0.15,         // 仓位大小 15%（300U）
        hedgeRatio: 1.0,            // 对冲比例 100%
        holdTime: 8,                // 持有时间 8 小时
        maxSlippage: 0.001          // 最大滑点 0.1%
      }
    },

    // 4. 波动率套利（Volatility）
    volatility: {
      enabled: false,               // 暂时禁用（复杂策略）
      allocation: 0.00,
      
      params: {
        volThreshold: 0.03,         // 波动率阈值 3%
        deltaTarget: 0.5,           // Delta 目标
        gammaLimit: 0.1,            // Gamma 限制
        vegaLimit: 0.2              // Vega 限制
      }
    }
  },

  // ========== 资金分配（2077U 实际）==========
  allocation: {
    trading: 1800,                  // 90% 用于交易
    reserve: 200,                   // 10% 应急储备
    
    byStrategy: {
      sniper: 600,                  // 30%
      grid: 800,                    // 40%
      funding: 400,                 // 20%
      reserve: 200                  // 10%
    },
    
    // ========== 资金预留式协调（新增）==========
    capitalPoolAllocation: {
      total: 2077,                  // 总资金（实际）
      
      // 1. SOL双向持仓（确定占用）
      weekendDual: {
        enabled: true,
        total: 400,                 // 400 USDT (19.3%)
        long: 200,                  // 多单
        short: 200                  // 空单
      },
      
      // 2. 预留机会池
      opportunityPool: {
        total: 600,                 // 600 USDT (28.9%)
        sniper: 300,                // 狙击专用池
        arbitrage: 200,             // 套利专用池
        grid: 100                   // 网格专用池
      },
      
      // 3. 应急储备
      emergency: {
        total: 1077,                // 1077 USDT (51.8%)
        minReserve: 200             // 最低保留 200
      }
    }
  },
  
  // ========== 周末双向策略（新增）==========
  weekendDualStrategy: {
    enabled: true,                  // 启用周末双向
    
    control: {
      mode: 'auto',                 // 'auto' | 'manual_on' | 'manual_off'
      autoSwitch: true,             // 自动切换
      
      schedule: {
        startDay: 6,                // 周六（0=周日，6=周六）
        startHour: 0,               // 00:00 启动
        endDay: 0,                  // 周日
        endHour: 23,                // 23:50 结束
        endMinute: 50
      }
    },
    
    position: {
      totalCapital: 400,            // 总资金 400 USDT
      longCapital: 200,             // 多单 200 USDT
      shortCapital: 200,            // 空单 200 USDT
      leverage: 10,                 // 10x 杠杆
      hedgeRatio: 1.0               // 对冲比例 100%
    },
    
    grid: {
      enabled: true,                // 启用网格
      
      longSide: {
        rangeMin: 0.97,             // 97% 当前价
        rangeMax: 1.00,             // 100% 当前价
        orders: 5,                  // 5个订单
        totalSize: 0.40             // 40%仓位
      },
      
      shortSide: {
        rangeMin: 1.00,             // 100% 当前价
        rangeMax: 1.03,             // 103% 当前价
        orders: 5,                  // 5个订单
        totalSize: 0.40             // 40%仓位
      },
      
      profitPerGrid: 0.003          // 每格利润 0.3%
    },
    
    riskControl: {
      breakoutStopLoss: true,       // 突破止损
      breakoutThreshold: 0.02,      // 突破2%止损
      singleSideStopLoss: 0.30,     // 单侧亏损30%止损
      maxDrawdown: 0.15,            // 最大回撤15%
      emergencyClose: true          // 紧急平仓
    },
    
    switching: {
      waitForBestPrice: true,       // 等待最佳价格
      priceMedianSwitch: true,      // 价格中位切换
      zeroRiskFallback: true,       // 零风险回退
      maxWaitMinutes: 30            // 最长等待30分钟
    }
  },

  // ========== 智能币池 ==========
  coinPool: {
    enabled: true,
    poolSize: 40,                   // 维持前 40 个币
    
    weights: {
      marketCap: 0.25,              // 市值权重
      volume: 0.25,                 // 交易量权重
      volatility: 0.20,             // 波动率权重
      technical: 0.15,              // 技术指标权重
      fundingRate: 0.10,            // 资金费率权重
      trend: 0.05                   // 趋势权重
    },
    
    minScore: 70,                   // 最低评分
    maxConcurrent: 5,               // 最多同时 5 个币
    updateInterval: 3600,           // 每小时更新
    
    blacklist: [
      'LUNA/USDT',                  // 黑名单
      'UST/USDT'
    ]
  },

  // ========== 系统维护 ==========
  maintenance: {
    // 死仓清理
    deadPositions: {
      enabled: true,
      minSize: 10,                  // 最小持仓 10 USDT
      maxAge: 168,                  // 最长持有 7 天（小时）
      maxDrawdown: 0.30,            // 最大回撤 30%
      checkInterval: 3600           // 每小时检查
    },
    
    // 垃圾清理
    cleanup: {
      enabled: true,
      logRetentionDays: 30,         // 日志保留 30 天
      tempFileRetentionHours: 24,   // 临时文件 24 小时
      maxLogFileSize: 100,          // 最大日志 100MB
      cleanupInterval: 86400        // 每天清理
    },
    
    // 健康检查
    healthCheck: {
      enabled: true,
      interval: 300,                // 每 5 分钟
      memoryThreshold: 0.85,        // 内存阈值 85%
      cpuThreshold: 0.80,           // CPU 阈值 80%
      diskThreshold: 0.90           // 磁盘阈值 90%
    }
  },

  // ========== AI 进化 ==========
  evolution: {
    enabled: true,
    evaluationPeriod: 15,           // 评估周期 15 天
    minTrades: 50,                  // 最少交易 50 笔
    
    triggers: {
      lowWinRate: 0.45,             // 胜率 < 45%
      highDrawdown: 0.12,           // 回撤 > 12%
      lowSharpe: 0.8,               // 夏普 < 0.8
      stagnation: 7                 // 停滞 7 天
    },
    
    optimizationRanges: {
      stopLoss: [0.015, 0.030],
      takeProfit: [0.035, 0.070],
      positionSize: [0.08, 0.15],
      gridSpacing: [0.003, 0.008]
    }
  },

  // ========== 通知配置 ==========
  notifications: {
    telegram: {
      enabled: true,
      events: [
        'CARE_LEVEL_CHANGE',
        'LARGE_PROFIT',              // > 100 USDT
        'LARGE_LOSS',                // > 100 USDT
        'SYSTEM_ERROR',
        'PANIC_BUTTON',
        'EVOLUTION_COMPLETE'
      ]
    },
    
    email: {
      enabled: true,
      dailyReport: true,            // 每日报告
      weeklyReport: true,           // 每周报告
      monthlyReport: true,          // 每月报告
      scheduleTime: '12:00'         // 中午 12:00
    }
  },

  // ========== 交易时间 ==========
  trading: {
    enabled: true,
    timezone: 'Asia/Shanghai',
    
    // 交易时间段（可选，24/7 交易则不限制）
    hours: {
      enabled: false,               // 禁用时间限制（7x24交易）
      start: '00:00',
      end: '23:59'
    },
    
    // 避开高波动时段
    avoidPeriods: [
      { start: '00:00', end: '01:00', reason: '流动性低' },
      { start: '08:30', end: '09:00', reason: '美股开盘' }
    ]
  },

  // ========== 性能目标 ==========
  targets: {
    daily: {
      minProfit: 20,                // 最低日盈利 20 USDT (1%)
      targetProfit: 40,             // 目标日盈利 40 USDT (2%)
      maxLoss: 100                  // 最大日亏损 100 USDT (5%)
    },
    
    monthly: {
      targetReturn: 0.25,           // 目标月收益 25%
      maxDrawdown: 0.15,            // 最大月回撤 15%
      minWinRate: 0.55,             // 最低胜率 55%
      minSharpe: 1.5                // 最低夏普 1.5
    }
  },

  // ========== 日志配置 ==========
  logging: {
    level: 'info',                  // 日志级别
    console: true,                  // 控制台输出
    file: true,                     // 文件输出
    maxFiles: 30,                   // 最多保留 30 天
    maxSize: '100m'                 // 单文件最大 100MB
  }
};
