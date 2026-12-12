// GET /api/bots  -> the status file of every bot (written by GitHub Actions)
const { BOTS, handler, readBotFile, seeded, demoQuote } = require("./_lib");

const INFO = {
  monthly: { name: "Monthly Bot", schedule: "First trading day of each month",
    description: "Copies stocks Congress members disclosed buying in the last 30 days. Rebalances once a month." },
  weekly: { name: "Weekly Bot", schedule: "First trading day of each week",
    description: "Rides momentum: holds the 5 strongest large caps of the last 3 months. Rebalances weekly." },
  daily: { name: "Daily Bot", schedule: "Every 15 minutes while the market is open",
    description: "Day trades opening-range breakouts in very liquid stocks. Sells everything before the close." },
};

// Made-up bots so the dashboard has something to show before the real ones run.
function demoBot(bot) {
  const r = seeded("demo-bot-" + bot);
  const now = Date.now();
  const points = 120;
  const step = bot === "daily" ? 15 * 60000 : 86400000;
  let equity = 100000;
  let spy = 600;
  const history = [];
  const bench = [];
  for (let i = points - 1; i >= 0; i--) {
    equity *= 1 + (r() - 0.47) * (bot === "daily" ? 0.004 : 0.012);
    spy *= 1 + (r() - 0.48) * (bot === "daily" ? 0.002 : 0.009);
    const t = new Date(now - i * step).toISOString();
    history.push({ t, equity: Math.round(equity * 100) / 100 });
    bench.push({ t, price: Math.round(spy * 100) / 100 });
  }
  const picks = { monthly: ["NVDA", "MSFT", "LMT", "XOM", "AVGO"], weekly: ["PLTR", "AVGO", "NFLX", "META", "JPM"], daily: ["AMD"] }[bot];
  const positions = picks.map((s) => {
    const q = demoQuote(s);
    const avg = q.price * (0.9 + r() * 0.15);
    const qty = Math.round((equity / picks.length / q.price) * (bot === "daily" ? 0.5 : 1));
    return { symbol: s, qty, avg_entry: avg, price: q.price, market_value: qty * q.price,
      unrealized_pl: qty * (q.price - avg), unrealized_plpc: (q.price / avg - 1) * 100 };
  });
  const ago = (m) => new Date(now - m * 60000).toISOString();
  const thinking = {
    monthly: ["NVDA: bought by 4 member(s) across 6 filing(s), latest disclosed 2026-11-24.",
      "MSFT: bought by 3 member(s) across 3 filing(s), latest disclosed 2026-11-19.",
      "S&P 500 is above its 200-day average, so I'm fully invested."],
    weekly: ["PLTR: up 31.2% over 3 months and above its 50-day average.",
      "AVGO: up 22.8% over 3 months and above its 50-day average."],
    daily: ["AMD broke out above its opening-range high.", "Checked 15 stocks; 1 above its opening-range high."],
  }[bot];
  return {
    bot, ...INFO[bot], demo: true, mode: "paper",
    state: bot === "daily" ? "trading" : "holding",
    summary: bot === "daily" ? "Entered AMD on a breakout. Stop-loss and take-profit are set at the broker."
      : `Holding this ${bot === "monthly" ? "month" : "week"}'s picks: ${picks.join(", ")}.`,
    last_run: ago(bot === "daily" ? 4 : 95),
    account: (() => {
      const dayPct = (r() - 0.45) * 2;
      return { equity, cash: equity * 0.05, buying_power: equity * 0.1, day_change: (equity * dayPct) / 100, day_change_pct: dayPct };
    })(),
    positions,
    start_equity: 100000,
    stats: { runs: 140 + Math.round(r() * 300), orders_placed: 20 + Math.round(r() * 80), total_return_pct: (equity / 100000 - 1) * 100 },
    benchmark: { symbol: "SPY", start_price: bench[0].price, price: spy, return_pct: (spy / bench[0].price - 1) * 100, history: bench },
    equity_history: history,
    thinking,
    recent_orders: picks.map((s, i) => ({ t: ago(30 + i * 400), symbol: s, side: "buy", qty: positions[i].qty, status: "filled",
      filled_price: positions[i].avg_entry, type: bot === "daily" ? "bracket" : "market" })),
    log: [
      { t: ago(bot === "daily" ? 4 : 95), level: "info", msg: bot === "daily" ? `Bought ${positions[0].qty} AMD (broke above its opening-range high).` : `Checked in. Holding ${picks.length} positions.` },
      { t: ago(bot === "daily" ? 19 : 1535), level: "info", msg: bot === "daily" ? "No breakouts right now." : `Bought about $19,800 of ${picks[0]}.` },
      { t: ago(bot === "daily" ? 34 : 1536), level: "info", msg: bot === "daily" ? "S&P 500 dipped near its opening low; waited." : `Sold all of KO (no longer a pick).` },
    ],
  };
}

module.exports = handler(async () => {
  const bots = await Promise.all(
    BOTS.map(async (bot) => {
      try {
        const file = await readBotFile(bot);
        return file ? { ...INFO[bot], ...file, demo: false } : demoBot(bot);
      } catch (err) {
        return { ...demoBot(bot), loadError: String(err.message || err) };
      }
    }),
  );
  return { bots, demo: bots.some((b) => b.demo) };
}, 30);
