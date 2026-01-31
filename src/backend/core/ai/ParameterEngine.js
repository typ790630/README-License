// 參數引擎 - 負責參數驗證和應用
const logger = require('../../../utils/logger').evolution;

class ParameterEngine {
  constructor() {
    this.parameterConstraints = {
      adxThreshold: { min: 15, max: 35 },
      gridMinLayers: { min: 3, max: 10 },
      gridMaxLayers: { min: 8, max: 20 },
      gridSpacingMin: { min: 0.001, max: 0.01 },
      gridSpacingMax: { min: 0.005, max: 0.02 }
    };
  }

  // 驗證參數合法性
  validateParameters(params) {
    const errors = [];

    for (const [key, value] of Object.entries(params)) {
      const constraints = this.parameterConstraints[key];
      
      if (!constraints) {
        errors.push(`未知參數: ${key}`);
        continue;
      }

      if (value < constraints.min || value > constraints.max) {
        errors.push(`${key} 超出範圍 [${constraints.min}, ${constraints.max}]`);
      }
    }

    // 邏輯檢查
    if (params.gridMinLayers && params.gridMaxLayers) {
      if (params.gridMinLayers >= params.gridMaxLayers) {
        errors.push('gridMinLayers 必須小於 gridMaxLayers');
      }
    }

    if (params.gridSpacingMin && params.gridSpacingMax) {
      if (params.gridSpacingMin >= params.gridSpacingMax) {
        errors.push('gridSpacingMin 必須小於 gridSpacingMax');
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  // 檢查參數變化幅度
  checkParameterChange(oldParams, newParams) {
    const maxChangeRatio = 0.2; // 最大變化 20%
    const warnings = [];

    for (const [key, newValue] of Object.entries(newParams)) {
      const oldValue = oldParams[key];
      if (!oldValue) continue;

      const changeRatio = Math.abs((newValue - oldValue) / oldValue);
      
      if (changeRatio > maxChangeRatio) {
        warnings.push({
          parameter: key,
          oldValue,
          newValue,
          changeRatio: (changeRatio * 100).toFixed(2) + '%',
          warning: '變化過大'
        });
      }
    }

    return {
      safe: warnings.length === 0,
      warnings
    };
  }

  // 生成參數變異（用於進化）
  mutateParameters(baseParams, mutationRate = 0.1) {
    const mutated = {};

    for (const [key, value] of Object.entries(baseParams)) {
      const constraints = this.parameterConstraints[key];
      if (!constraints) continue;

      // 隨機變異
      const change = (Math.random() - 0.5) * 2 * mutationRate;
      const newValue = value * (1 + change);

      // 限制在合法範圍內
      mutated[key] = Math.max(
        constraints.min,
        Math.min(constraints.max, newValue)
      );
    }

    return mutated;
  }

  // 計算參數適應度得分
  calculateFitness(params, performance) {
    // 基於表現計算適應度
    // 越高越好
    
    const sharpeWeight = 0.4;
    const winRateWeight = 0.3;
    const profitFactorWeight = 0.3;

    const fitness = 
      (performance.sharpeRatio || 0) * sharpeWeight +
      (performance.winRate || 0) / 100 * winRateWeight +
      (performance.profitFactor || 0) * profitFactorWeight;

    return fitness;
  }
}

module.exports = ParameterEngine;
