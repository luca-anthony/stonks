// GET /api/bars?symbol=AAPL&range=1D|1W|1M|3M|1Y|5Y  -> price history for charts
const { alpacaKeys, data, handler, demoBars } = require("./_lib");

const DAY = 86400000;
const RANGES = {
  "1D": { timeframe: "5Min", days: 5, demo: [78, 5 * 60000] },
  "1W": { timeframe: "30Min", days: 7, demo: [91, 30 * 60000] },
  "1M": { timeframe: "1Hour", days: 31, demo: [150, 3600000] },
  "3M": { timeframe: "1Day", days: 92, demo: [63, DAY] },
  "1Y": { timeframe: "1Day", days: 366, demo: [252, DAY] },
  "5Y": { timeframe: "1Week", days: 5 * 366, demo: [260, 7 * DAY] },
};

// Keep only the most recent trading day's regular session (9:30-16:00 New York).
function lastSession(bars) {
  if (!bars.length) return bars;
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const parts = (t) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return { day: `${p.year}-${p.month}-${p.day}`, mins: Number(p.hour) * 60 + Number(p.minute) };
  };
  const lastDay = parts(bars[bars.length - 1].t).day;
  return bars.filter((b) => {
    const p = parts(b.t);
    return p.day === lastDay && p.mins >= 570 && p.mins < 960;
  });
}

async function getBars(symbol, range) {
  const cfg = RANGES[range] || RANGES["1D"];
  if (!alpacaKeys()) {
    const [count, step] = cfg.demo;
    return { demo: true, symbol, range, bars: demoBars(symbol, count, step) };
  }
  const start = new Date(Date.now() - cfg.days * DAY).toISOString();
  let bars = [];
  let page;
  do {
    const res = await data(`/v2/stocks/${encodeURIComponent(symbol)}/bars`, {
      timeframe: cfg.timeframe, start, limit: 10000, adjustment: "all", page_token: page,
    });
    bars = bars.concat(res.bars || []);
    page = res.next_page_token;
  } while (page);
  if (range === "1D") bars = lastSession(bars);
  return { demo: false, symbol, range, bars };
}

module.exports = handler(async ({ symbol = "SPY", range = "1D" }) => getBars(symbol.toUpperCase(), range), 60);
module.exports.getBars = getBars;
module.exports.lastSession = lastSession;
