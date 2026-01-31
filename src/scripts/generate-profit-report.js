
const BinanceClient = require('../backend/core/exchange/BinanceClient');
const config = require('../config');

async function getFundingRates() {
  const client = BinanceClient.getInstance();
  await client.init();
  
  const symbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'DOGE/USDT', 'ORDI/USDT'];
  const results = [];
  
  console.log('--- Current Funding Rates ---');
  for (const symbol of symbols) {
    try {
      const rateInfo = await client.getFundingRate(symbol);
      results.push({
        symbol,
        rate: rateInfo.rate,
        annualized: (rateInfo.rate * 3 * 365 * 100).toFixed(2) + '%'
      });
    } catch (e) {
      // Fallback to 0.01% if API fails or restricted
      results.push({ symbol, rate: 0.0001, annualized: '10.95% (Est.)' });
    }
  }
  console.table(results);
  
  const totalCapital = 2000;
  const avgRate = results.reduce((acc, curr) => acc + curr.rate, 0) / results.length;
  
  const dailyReturn = totalCapital * avgRate * 3;
  const weeklyReturn = dailyReturn * 7;
  const monthlyReturn = dailyReturn * 30;
  const yearlyReturn = dailyReturn * 365;
  
  // Fees: 0.1% spot + 0.05% futures = 0.15% per round trip
  // Assuming 2 rebalances per month per 1000U
  const estimatedFeesMonthly = totalCapital * 0.0015 * 2; 

  console.log('\n--- Profit Projection (Capital: 2000 USDT) ---');
  console.log(`Average Funding Rate (8h): ${(avgRate * 100).toFixed(4)}%`);
  console.log(`Daily Return: ${dailyReturn.toFixed(2)} USDT`);
  console.log(`Weekly Return: ${weeklyReturn.toFixed(2)} USDT`);
  console.log(`Monthly Return (Gross): ${monthlyReturn.toFixed(2)} USDT`);
  console.log(`Monthly Fees (Est.): ${estimatedFeesMonthly.toFixed(2)} USDT`);
  console.log(`Monthly Return (Net): ${(monthlyReturn - estimatedFeesMonthly).toFixed(2)} USDT`);
  console.log(`Annual Return (Net): ${((monthlyReturn - estimatedFeesMonthly) * 12).toFixed(2)} USDT`);
  console.log(`Estimated APY: ${(((monthlyReturn - estimatedFeesMonthly) * 12) / totalCapital * 100).toFixed(2)}%`);
}

getFundingRates().catch(console.error);
