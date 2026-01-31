// 配置管理中心
const path = require('path');
// 显式指定 .env 路径（确保在任何目录下启动都能找到）
const envPath = path.resolve(__dirname, '../../.env');
const result = require('dotenv').config({ path: envPath });

if (result.error) {
  console.warn(`⚠️  无法加载 .env 文件: ${envPath}`, result.error.message);
} else {
  // console.log(`✅ 已加载 .env 文件: ${envPath}`);
}

function parseSlippageTiers(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  return s
    .split(',')
    .map(p => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [a, b] = p.split(':').map(x => x.trim());
      const notionalUSDT = Number(a);
      const bps = Number(b);
      if (!Number.isFinite(notionalUSDT) || !Number.isFinite(bps)) return null;
      return { notionalUSDT, bps };
    })
    .filter(Boolean)
    .sort((x, y) => x.notionalUSDT - y.notionalUSDT);
}

const stableMode = process.env.STABLE_MODE === 'true';

const config = {
  // 環境
  env: process.env.NODE_ENV || 'development',
  isDev: process.env.NODE_ENV !== 'production',
  
  // 服務端口
  ports: {
    backend: parseInt(process.env.BACKEND_PORT) || 3001,
    dashboard: parseInt(process.env.DASHBOARD_PORT) || 3001
  },
  
  // Binance 配置
  binance: {
    apiKey: process.env.BINANCE_API_KEY,
    apiSecret: process.env.BINANCE_API_SECRET,
    testnet: process.env.BINANCE_TESTNET === 'true',
    urls: {
      testnet: 'https://testnet.binancefuture.com',
      production: 'https://fapi.binance.com'
    }
  },
  
  // 數據庫配置
  database: {
    postgres: {
      host: process.env.POSTGRES_HOST || 'localhost',
      port: parseInt(process.env.POSTGRES_PORT) || 5432,
      database: process.env.POSTGRES_DB || 'aegis_quant',
      user: process.env.POSTGRES_USER || 'aegis',
      password: process.env.POSTGRES_PASSWORD
    },
    redis: {
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT) || 6379,
      password: process.env.REDIS_PASSWORD || null
    }
  },
  
  // OpenAI 配置
  openai: {
    apiKey: process.env.OPENAI_API_KEY,
    model: process.env.OPENAI_MODEL || 'gpt-4-turbo-preview',
    monthlyBudget: parseInt(process.env.OPENAI_MONTHLY_BUDGET) || 100,
    maxRequestsPerHour: parseInt(process.env.OPENAI_MAX_REQUESTS_PER_HOUR) || 100
  },

  coinPool: {
    autoUpdateEnabled: process.env.COIN_POOL_AUTO_UPDATE !== 'false'
  },
  
  // 風控參數（關鍵！）
  risk: {
    maxStrategyDrawdown: parseFloat(process.env.MAX_STRATEGY_DRAWDOWN) || -0.16,
    maxGlobalDrawdown: parseFloat(process.env.MAX_GLOBAL_DRAWDOWN) || -0.20,
    maxDailyLoss: parseFloat(process.env.MAX_DAILY_LOSS) || -0.05,
    maxPositionRatio: parseFloat(process.env.MAX_POSITION_RATIO) || 0.5,
    minOrderSize: parseFloat(process.env.MIN_ORDER_SIZE) || 6
  },
  
  // 风控管理（实盘专用 - 2000U 保守配置）
  riskManagement: {
    // 最大仓位比例：40%（800 USDT）
    maxPositionSize: parseFloat(process.env.MAX_POSITION_SIZE) || 0.40,
    
    // 最大回撤：15%（300 USDT）
    maxDrawdown: parseFloat(process.env.MAX_DRAWDOWN) || 0.15,
    
    // 单笔最大交易：5%（100 USDT）
    maxTradeSize: parseFloat(process.env.MAX_TRADE_SIZE) || 0.05,
    
    // 最大杠杆：5倍（保守）
    maxLeverage: parseInt(process.env.MAX_LEVERAGE) || 5,
    
    // 🆕 网格策略杠杆（恢复到3倍，回归安全稳健模式）
    gridLeverage: parseInt(process.env.GRID_LEVERAGE) || 3,
    
    // 止损比例：2%
    stopLossPercent: parseFloat(process.env.STOP_LOSS_PERCENT) || 0.02,
    
    // 止盈比例：5%
    takeProfitPercent: parseFloat(process.env.TAKE_PROFIT_PERCENT) || 0.05,
    
    // 每日最大亏损：5%（100 USDT）
    dailyMaxLoss: parseFloat(process.env.DAILY_MAX_LOSS) || 0.05,
    
    // 最大同时持仓数
    maxPositions: parseInt(process.env.MAX_POSITIONS) || 3,
    
    // 🆕 多币种模式最大持仓数
    maxTotalPositions: 3
  },

  // 🆕 资金配置
  capital: parseFloat(process.env.TOTAL_CAPITAL) || 2000, // 总资金

  // 🆕 周末双向策略配置（已禁用）
  weekendDualStrategy: {
    enabled: false, // ⚠️ 彻底禁用，防止与主力网格资金冲突
    mode: 'auto'
  },
  // 🆕 多币种配置
  multiCoin: {
    enabled: true,
    minCapitalPerCoin: 500, // 🆕 每个币种固定500U (1500U + 500U缓冲)
    maxCoins: parseInt(process.env.MULTICOIN_MAX_COINS) || 4, // 🆕 允许最大4个币种（3常驻 + 1过渡）
    targetCoins: 3, // 🆕 目标常驻币种数
    capitalPerCoin: 500, // 🆕 单币固定资金
    reserveCapital: parseFloat(process.env.RESERVE_CAPITAL) || 500, // 🆕 预留资金用于狙击
    sniperDailyLimit: parseInt(process.env.SNIPER_DAILY_LIMIT) || 3, // 🆕 每日狙击次数上限
    updateInterval: parseInt(process.env.COIN_UPDATE_INTERVAL) || 604800000, // 🆕 7天更新选币 (7 * 24 * 60 * 60 * 1000)
    orderMaintenanceInterval: parseInt(process.env.ORDER_MAINTENANCE_INTERVAL) || 300000,
    maxReplacePerCycle: 1, // 🆕 严格限制每次只换1个
    reservePercent: 0.25, // 25% 预留资金 (500U / 2000U)
    replaceScoreGap: parseFloat(process.env.COIN_REPLACE_SCORE_GAP) || 8,
    
    // 🆕 币种黑名单（排除高单价币种）
    blacklist: (process.env.COIN_BLACKLIST || 'BTC,ETH,BNB').split(',').map(s => s.trim()),
    
    // 🆕 最高允许单价（USDT）
    maxPricePerCoin: parseFloat(process.env.MAX_PRICE_PER_COIN) || 500, // 单价超过500的排除 (适应小资金)
    
    // 🆕 选币范围（前N个）
    topN: parseInt(process.env.COIN_TOP_N) || 40 // 从前40个币种中选择
  },
  
  // 策略參數
  strategy: {
    adxThreshold: parseFloat(process.env.ADX_THRESHOLD) || 25,
    
    // Grid 網格策略配置（安全优化版 - 适应2000U）
    grid: {
      enabled: process.env.GRID_ENABLED !== 'false', // 默認啟用
      minLayers: parseInt(process.env.GRID_MIN_LAYERS) || 5, // 提高最小层数
      maxLayers: parseInt(process.env.GRID_MAX_LAYERS) || 10,  // 恢复到6层，配合5倍杠杆
      spacingMin: parseFloat(process.env.GRID_SPACING_MIN) || 0.005, // 0.5%
      spacingMax: parseFloat(process.env.GRID_SPACING_MAX) || 0.012, // 1.2%
      
      // 訂單大小（佔總資金比例）- 优化为固定金额
      orderSizePercent: parseFloat(process.env.GRID_ORDER_SIZE_PERCENT) || 0.08, // 提高单笔比例 (约160 USDT @ 2000U)
      
      // 手續費（Binance USDT永續）
      makerFee: 0.0002,  // 0.02%
      takerFee: 0.0004,  // 0.04%
      
      // 最小利潤要求（手續費的倍數）
      minProfitMultiplier: 2.5, // 確保利潤 > 2.5倍手續費
      
      // 監控間隔（秒）
      monitorInterval: 30 // 每30秒檢查一次訂單狀態
    }
  },
  
  // Evolution 自動進化配置
  evolution: {
    enabled: process.env.EVOLUTION_ENABLED === 'true',
    cooldownHours: parseInt(process.env.EVOLUTION_COOLDOWN_HOURS) || 72,
    minBacktestDays: parseInt(process.env.EVOLUTION_MIN_BACKTEST_DAYS) || 7,
    shadowRatio: parseFloat(process.env.EVOLUTION_SHADOW_RATIO) || 0.1,
    minSharpe: parseFloat(process.env.EVOLUTION_MIN_SHARPE) || 1.5
  },

  dualLeg: {
    enabled: process.env.DUAL_LEG_ENABLED === 'true',
    simulateTrades: process.env.DUAL_LEG_SIMULATE_TRADES === 'true',
    fixedSymbols: (process.env.DUAL_LEG_FIXED_SYMBOLS || '').split(',').map(s => s.trim()).filter(Boolean),
    rebalanceIntervalMs: parseInt(process.env.DUAL_LEG_REBALANCE_INTERVAL_MS) || 180000,
    capitalPerCoin: parseFloat(process.env.DUAL_LEG_CAPITAL_PER_COIN) || 500,
    targetCoins: parseInt(process.env.DUAL_LEG_TARGET_COINS) || 3,
    maxCoins: parseInt(process.env.DUAL_LEG_MAX_COINS) || 4,
    bufferPercent: parseFloat(process.env.DUAL_LEG_BUFFER_PERCENT) || 0.25,
    carryPercent: parseFloat(process.env.DUAL_LEG_CARRY_PERCENT) || 0.6,
    leverage: parseInt(process.env.DUAL_LEG_LEVERAGE) || (parseInt(process.env.GRID_LEVERAGE) || 3),
    minFundingRate: parseFloat(process.env.DUAL_LEG_MIN_FUNDING_RATE) || 0,
    retiringExitDays: parseInt(process.env.DUAL_LEG_RETIRING_EXIT_DAYS) || 3,
    retiringStepIntervalMs: parseInt(process.env.DUAL_LEG_RETIRING_STEP_INTERVAL_MS) || 4 * 60 * 60 * 1000,
    notionalTolerance: parseFloat(process.env.DUAL_LEG_NOTIONAL_TOLERANCE) || 0.02,
    maxSpotBuyPerTickUSDT: parseFloat(process.env.DUAL_LEG_MAX_SPOT_BUY_PER_TICK_USDT) || 150,
    maxSpotSellPerTickUSDT: parseFloat(process.env.DUAL_LEG_MAX_SPOT_SELL_PER_TICK_USDT) || 150,
    maxFuturesAdjustPerTickUSDT: parseFloat(process.env.DUAL_LEG_MAX_FUTURES_ADJUST_PER_TICK_USDT) || 200,
    paperInitialSpotUSDT: parseFloat(process.env.DUAL_LEG_PAPER_INITIAL_SPOT_USDT) || 1000,
    paperInitialFuturesUSDT: parseFloat(process.env.DUAL_LEG_PAPER_INITIAL_FUTURES_USDT) || 1000,
    paperSlippageBps: parseFloat(process.env.DUAL_LEG_PAPER_SLIPPAGE_BPS) || 5,
    paperSlippageTiers: parseSlippageTiers(process.env.DUAL_LEG_PAPER_SLIPPAGE_TIERS),
    paperOrderBookDepth: parseInt(process.env.DUAL_LEG_PAPER_ORDERBOOK_DEPTH) || 20,
    paperSpotFeeBps: parseFloat(process.env.DUAL_LEG_PAPER_SPOT_FEE_BPS) || 2,
    paperFuturesFeeBps: parseFloat(process.env.DUAL_LEG_PAPER_FUTURES_FEE_BPS) || 4,
    paperFundingIntervalMs: parseInt(process.env.DUAL_LEG_PAPER_FUNDING_INTERVAL_MS) || 8 * 60 * 60 * 1000,
    paperMaintMarginRate: parseFloat(process.env.DUAL_LEG_PAPER_MAINT_MARGIN_RATE) || 0.005,
    paperLiquidationPenaltyBps: parseFloat(process.env.DUAL_LEG_PAPER_LIQUIDATION_PENALTY_BPS) || 20
  },
  
  // 日誌配置
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    dir: process.env.LOG_DIR || './logs'
  },
  
  // 系統開關
  system: {
    autoTradingEnabled: process.env.AUTO_TRADING_ENABLED === 'true',
    dailyInspectionEnabled: process.env.DAILY_INSPECTION_ENABLED !== 'false',
    dailyInspectionHour: parseInt(process.env.DAILY_INSPECTION_HOUR) || 9,
    stableMode
  },
  
  // 郵件配置
  email: {
    enabled: process.env.EMAIL_ENABLED === 'true',
    host: process.env.EMAIL_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.EMAIL_PORT) || 587,
    secure: process.env.EMAIL_SECURE === 'true',
    user: process.env.EMAIL_USER,
    password: process.env.EMAIL_PASSWORD,
    recipient: process.env.EMAIL_RECIPIENT
  }
};

const localSafeMode = config.isDev && process.env.LOCAL_SAFE_MODE !== 'false';
const allowRealBinance = process.env.BINANCE_ALLOW_REAL === 'true';
const tradingArmed = process.env.TRADING_ARMED === 'true';

if (localSafeMode) {
  if (!allowRealBinance) {
    config.binance.testnet = true;
  }
  if (!tradingArmed) {
    config.system.autoTradingEnabled = false;
  }
}

if (stableMode) {
  config.evolution.enabled = false;
  if (config.multiCoin) {
    config.multiCoin.maxReplacePerCycle = 0;
    config.multiCoin.updateInterval = parseInt(process.env.STABLE_COIN_UPDATE_INTERVAL) || 315360000000;
  }
  if (config.coinPool) {
    config.coinPool.autoUpdateEnabled = false;
  }
}

// 驗證必需配置
function validateConfig() {
  const errors = [];
  
  const binanceOffline = process.env.BINANCE_OFFLINE === 'true';
  const binanceKeysRequired = !binanceOffline && !config.binance.testnet;

  if (binanceKeysRequired) {
    if (!config.binance.apiKey) {
      errors.push('缺少 BINANCE_API_KEY');
    }
    
    if (!config.binance.apiSecret) {
      errors.push('缺少 BINANCE_API_SECRET');
    }
  }
  
  if (config.evolution.enabled && !config.openai.apiKey) {
    errors.push('Evolution 已啟用但缺少 OPENAI_API_KEY');
  }
  
  if (errors.length > 0) {
    console.error('❌ 配置錯誤：');
    errors.forEach(err => console.error(`  - ${err}`));
    if (!config.isDev) {
      process.exit(1);
    }
  }
}

validateConfig();

module.exports = config;
