// GET /api/quotes?symbols=AAPL,MSFT  -> latest price and today's change for each symbol
const { alpacaKeys, data, handler, demoQuote, DEMO_NAMES } = require("./_lib");
const names = require("./_names");

async function quotes(symbols) {
  if (!alpacaKeys()) return { demo: true, quotes: symbols.map(demoQuote) };
  const snaps = await data("/v2/stocks/snapshots", { symbols: symbols.join(",") });
  const nameMap = await names.lookup(symbols);
  return {
    demo: false,
    quotes: symbols
      .filter((s) => snaps[s])
      .map((s) => {
        const snap = snaps[s];
        const price = snap.latestTrade?.p ?? snap.dailyBar?.c;
        const prev = snap.prevDailyBar?.c ?? price;
        return {
          symbol: s,
          name: nameMap[s] || DEMO_NAMES[s] || s,
          price,
          prevClose: prev,
          change: price - prev,
          changePct: prev ? (price / prev - 1) * 100 : 0,
          open: snap.dailyBar?.o,
          high: snap.dailyBar?.h,
          low: snap.dailyBar?.l,
          volume: snap.dailyBar?.v,
          time: snap.latestTrade?.t,
        };
      }),
  };
}

module.exports = handler(async ({ symbols = "" }) => {
  const list = [...new Set(symbols.toUpperCase().split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 50);
  if (!list.length) return { quotes: [] };
  return quotes(list);
}, 15);
module.exports.quotes = quotes;
