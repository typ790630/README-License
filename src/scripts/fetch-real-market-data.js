
const axios = require('axios');

async function getRealFundingRates() {
  console.log('--- Fetching Real Market Funding Rates from Binance ---');
  const symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'DOGEUSDT', 'ORDIUSDT', 'PEPEUSDT', 'TIAUSDT'];
  const results = [];

  for (const symbol of symbols) {
    try {
      // Use Binance public API for funding rate
      const response = await axios.get(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${symbol}`);
      const data = response.data;
      const rate = parseFloat(data.lastFundingRate);
      results.push({
        symbol: symbol.replace('USDT', '/USDT'),
        rate: rate,
        annualized: (rate * 3 * 365 * 100).toFixed(2) + '%'
      });
    } catch (e) {
      results.push({ symbol: symbol.replace('USDT', '/USDT'), rate: 0.0001, annualized: '10.95% (Fallback)' });
    }
  }

  console.table(results);

  const totalCapital = 2000;
  const eligibleResults = results.filter(r => r.rate >= 0.0001);
  const avgRate = eligibleResults.length > 0 
    ? eligibleResults.reduce((acc, curr) => acc + curr.rate, 0) / eligibleResults.length
    : 0.0001; // Assume 0.01% as baseline for active periods

  console.log('\n--- Filtering for Eligible Pairs (Rate >= 0.01%) ---');
  if (eligibleResults.length > 0) {
    console.table(eligibleResults);
  } else {
    console.log('No pairs currently meet the 0.01% threshold. Using baseline 0.01% for modeling.');
  }
  
  // Real calculation
  const dailyRate = avgRate * 3;
  const monthlyRate = Math.pow(1 + dailyRate, 30) - 1; // Compound interest for a month
  const yearlyRate = Math.pow(1 + dailyRate, 365) - 1; // Compound interest for a year

  const monthlyGross = totalCapital * monthlyRate;
  const yearlyGross = totalCapital * yearlyRate;
  
  // Costs
  const roundTripFee = 0.0012; // 0.1% spot + 0.02% futures (VIP0)
  const monthlyRebalanceCount = 3;
  const monthlyFees = totalCapital * roundTripFee * monthlyRebalanceCount;

  console.log('\n--- Final 2000U Ultimate Profit Report ---');
  console.log(`Target Capital: ${totalCapital} USDT`);
  console.log(`Market Avg Funding Rate (8h): ${(avgRate * 100).toFixed(4)}%`);
  console.log(`Daily Gross Profit: ${(totalCapital * dailyRate).toFixed(2)} USDT`);
  console.log(`Monthly Gross Profit (Compounded): ${monthlyGross.toFixed(2)} USDT`);
  console.log(`Monthly Operating Fees (Est.): ${monthlyFees.toFixed(2)} USDT`);
  console.log(`Monthly Net Profit: ${(monthlyGross - monthlyFees).toFixed(2)} USDT`);
  console.log(`Annual Net Profit (Projected): ${(yearlyGross - monthlyFees * 12).toFixed(2)} USDT`);
  console.log(`Estimated Annual Net ROI: ${(((yearlyGross - monthlyFees * 12) / totalCapital) * 100).toFixed(2)}%`);
  console.log('------------------------------------------');
}

getRealFundingRates().catch(err => console.error('Error fetching real data:', err.message));
