// GET /api/stock?symbol=AAPL  -> quote plus 52-week high/low for the stock page
const { handler } = require("./_lib");
const { quotes } = require("./quotes");
const { getBars } = require("./bars");

module.exports = handler(async ({ symbol = "SPY" }) => {
  const sym = symbol.toUpperCase();
  const [q, year] = await Promise.all([quotes([sym]), getBars(sym, "1Y")]);
  const quote = q.quotes[0];
  if (!quote) throw new Error(`No data for ${sym}`);
  const highs = year.bars.map((b) => b.h);
  const lows = year.bars.map((b) => b.l);
  return {
    demo: q.demo,
    ...quote,
    week52High: highs.length ? Math.max(...highs) : null,
    week52Low: lows.length ? Math.min(...lows) : null,
  };
}, 30);
