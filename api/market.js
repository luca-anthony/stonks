// GET /api/market  -> is the market open, plus the major index ETFs
const { alpacaKeys, trading, handler } = require("./_lib");
const { quotes } = require("./quotes");

const INDEXES = [
  { symbol: "SPY", label: "S&P 500" },
  { symbol: "QQQ", label: "Nasdaq 100" },
  { symbol: "DIA", label: "Dow 30" },
  { symbol: "IWM", label: "Russell 2000" },
];

function demoClock() {
  const now = new Date();
  const ny = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const mins = ny.getHours() * 60 + ny.getMinutes();
  const weekday = ny.getDay() >= 1 && ny.getDay() <= 5;
  return { is_open: weekday && mins >= 570 && mins < 960, timestamp: now.toISOString() };
}

module.exports = handler(async () => {
  const clock = alpacaKeys() ? await trading("/v2/clock") : demoClock();
  const q = await quotes(INDEXES.map((i) => i.symbol));
  return {
    demo: q.demo,
    clock,
    indexes: INDEXES.map((i) => ({ ...i, ...(q.quotes.find((x) => x.symbol === i.symbol) || {}) })),
  };
}, 30);
