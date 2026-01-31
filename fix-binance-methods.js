// 🚨 紧急修复：添加缺失的 Binance 方法
// 需要添加到 BinanceClient.js 中的方法

// ========== 1. 获取当前挂单 ==========
async getOpenOrders(symbol = null) {
  try {
    logger.debug('获取当前挂单', { symbol });
    
    // 测试网模式：返回空数组（或从内存中的模拟订单）
    if (config.binance.testnet) {
      logger.info('[测试网] 返回模拟挂单数据');
      return [];
    }

    // 真实交易
    const orders = await this.exchange.fetchOpenOrders(symbol || undefined);
    
    const formattedOrders = orders.map(order => ({
      id: order.id,
      symbol: order.symbol,
      price: parseFloat(order.price),
      amount: parseFloat(order.amount),
      side: order.side,
      type: order.type,
      status: order.status,
      timestamp: order.timestamp
    }));

    logger.info('获取挂单成功', {
      symbol,
      count: formattedOrders.length
    });

    return formattedOrders;
  } catch (error) {
    logger.error('获取挂单失败', {
      symbol,
      error: error.message
    });
    return [];
  }
}

// ========== 2. 撤销订单 ==========
async cancelOrder(orderId, symbol) {
  try {
    logger.info('撤销订单', { orderId, symbol });

    // 测试网模式：模拟撤销
    if (config.binance.testnet) {
      logger.info('[测试网] 模拟撤销订单', { orderId });
      return { success: true, orderId };
    }

    // 真实交易
    const result = await this.exchange.cancelOrder(orderId, symbol);
    
    logger.info('✅ 撤销订单成功', {
      orderId: result.id,
      symbol: result.symbol,
      status: result.status
    });

    return {
      success: true,
      orderId: result.id,
      symbol: result.symbol
    };
  } catch (error) {
    logger.error('❌ 撤销订单失败', {
      orderId,
      symbol,
      error: error.message
    });
    throw error;
  }
}

// ========== 3. 批量撤销订单 ==========
async cancelAllOrders(symbol) {
  try {
    logger.warn('批量撤销所有订单', { symbol });

    // 测试网模式
    if (config.binance.testnet) {
      logger.info('[测试网] 模拟批量撤销');
      return { success: true, count: 0 };
    }

    // 真实交易
    const result = await this.exchange.cancelAllOrders(symbol);
    
    logger.info('✅ 批量撤销成功', {
      symbol,
      cancelled: result.length || 0
    });

    return {
      success: true,
      count: result.length || 0
    };
  } catch (error) {
    logger.error('❌ 批量撤销失败', {
      symbol,
      error: error.message
    });
    throw error;
  }
}
