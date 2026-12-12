import { lineChart, sparkline } from "./chart.js";

const app = document.getElementById("app");
const UP = "#22c55e";
const DOWN = "#f43f5e";
const BENCH = "#8b8b93";
const DEFAULT_WATCHLIST = ["SPY", "QQQ", "AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA", "AMD"];
let refreshTimer = null;
let routeToken = 0;

// ---------- helpers ----------
const api = async (path) => {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (v, d = 2) => (v == null || isNaN(v) ? "—" : "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const num = (v, d = 2) => (v == null || isNaN(v) ? "—" : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const signed = (v, d = 2, suffix = "") => (v == null || isNaN(v) ? "—" : `${v >= 0 ? "+" : "−"}${num(Math.abs(v), d)}${suffix}`);
const pct = (v, d = 2) => signed(v, d, "%");
const cls = (v) => (v == null ? "" : v >= 0 ? "up" : "down");
const bigNum = (v) => (v == null ? "—" : v >= 1e9 ? num(v / 1e9, 2) + "B" : v >= 1e6 ? num(v / 1e6, 2) + "M" : v >= 1e3 ? num(v / 1e3, 1) + "K" : num(v, 0));

function ago(iso) {
  if (!iso) return "never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const shortDate = (iso) => new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });

const STATE = {
  trading: ["live", "Trading"], holding: ["live", "Holding"], waiting: ["idle", "Waiting"],
  market_closed: ["idle", "Market closed"], stopped: ["warn", "Stopped for today"],
  error: ["err", "Error"], not_configured: ["warn", "Needs setup"],
};
function stateBadge(bot) {
  const [dot, label] = STATE[bot.state] || ["idle", bot.state || "Unknown"];
  // A bot that hasn't reported in a long time is probably not running.
  const hours = bot.last_run ? (Date.now() - new Date(bot.last_run)) / 3.6e6 : Infinity;
  const stale = hours > 80 && bot.state !== "not_configured";
  return `<span class="state"><span class="dot ${stale ? "warn" : dot}"></span>${stale ? "No recent runs" : label}</span>`;
}

function getWatchlist() {
  try {
    const saved = JSON.parse(localStorage.getItem("watchlist") || "null");
    return Array.isArray(saved) && saved.length ? saved : DEFAULT_WATCHLIST;
  } catch { return DEFAULT_WATCHLIST; }
}
function setWatchlist(list) {
  try { localStorage.setItem("watchlist", JSON.stringify(list)); } catch { /* storage unavailable */ }
}

function showDemo(isDemo, what) {
  const el = document.getElementById("demo-banner");
  if (!isDemo) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<b>Demo data.</b> ${what} See the README to connect Alpaca and your GitHub repo.`;
}

// ---------- market status pill ----------
async function loadMarketPill() {
  try {
    const m = await api("/api/market");
    const pill = document.getElementById("market-pill");
    pill.innerHTML = `<span class="dot ${m.clock.is_open ? "live" : "idle"}"></span><span>Market ${m.clock.is_open ? "open" : "closed"}</span>`;
    return m;
  } catch { return null; }
}

// ---------- pages ----------
async function homePage(token) {
  app.innerHTML = `
    <div class="page-title"><div><h1>Bots</h1><p>Three paper-trading bots running on GitHub Actions. Updates every minute.</p></div></div>
    <div id="indexes" class="grid grid-4"></div>
    <div class="section-head"><h2>Your bots</h2><span id="updated"></span></div>
    <div id="bots" class="grid grid-3"><div class="loading">Loading bots…</div></div>
    <div class="section-head"><h2>Live activity</h2><span>Newest first, all bots</span></div>
    <div id="feed" class="card feed"></div>`;

  const render = async () => {
    const [market, data] = await Promise.all([loadMarketPill(), api("/api/bots")]);
    if (token !== routeToken) return;
    if (market) {
      document.getElementById("indexes").innerHTML = market.indexes.map((i) => `
        <a class="card index-card" href="#/stock/${i.symbol}">
          <div class="label">${esc(i.label)} · ${i.symbol}</div>
          <div class="row"><span class="price num">${money(i.price)}</span><span class="num ${cls(i.changePct)}">${pct(i.changePct)}</span></div>
        </a>`).join("");
    }
    showDemo(data.demo || market?.demo, data.demo ? "These bots are examples until the real ones run." : "Prices are simulated until you add Alpaca keys.");
    document.getElementById("bots").innerHTML = data.bots.map(botCard).join("");
    document.getElementById("updated").textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}`;
    const feed = data.bots
      .flatMap((b) => (b.log || []).slice(0, 25).map((l) => ({ ...l, who: b.name })))
      .sort((a, b) => new Date(b.t) - new Date(a.t))
      .slice(0, 30);
    document.getElementById("feed").innerHTML = feed.length
      ? feed.map((l) => `<div class="feed-item ${l.level}"><span class="t">${clock(l.t)}</span><span class="who">${esc(l.who)}</span><span class="msg">${esc(l.msg)}</span></div>`).join("")
      : `<div class="empty">No activity yet.</div>`;
  };
  await render();
  refreshTimer = setInterval(() => render().catch(() => {}), 60000);
}

function botCard(b) {
  const eq = b.account?.equity;
  const ret = b.stats?.total_return_pct;
  const bench = b.benchmark?.return_pct;
  const history = (b.equity_history || []).map((p) => p.equity);
  return `
    <a class="card bot-card" href="#/bot/${b.bot}">
      <div class="bot-head">
        <div><div class="bot-name">${esc(b.name)}</div><div class="bot-sched">${esc(b.schedule)}</div></div>
        ${stateBadge(b)}
      </div>
      <div class="bot-summary">${esc(b.summary || b.description)}</div>
      <div class="bot-equity">
        <div><div class="muted" style="font-size:12px;margin-bottom:3px">Account value</div><div class="big num">${money(eq)}</div></div>
        <span class="pill num ${cls(ret)}">${pct(ret)}</span>
      </div>
      <div class="spark">${history.length > 1 ? sparkline(history, { width: 300, height: 56 }) : `<div class="faint" style="font-size:12px;padding-top:20px">Chart fills in after a few runs.</div>`}</div>
      <div class="bot-meta">
        <span>vs S&amp;P <b class="num ${cls(ret - bench)}">${ret != null && bench != null ? pct(ret - bench) : "—"}</b></span>
        <span>Positions <b>${(b.positions || []).length}</b></span>
        <span>Last run <b>${ago(b.last_run)}</b></span>
      </div>
    </a>`;
}

async function botPage(token, key) {
  app.innerHTML = `<div class="loading">Loading…</div>`;
  const render = async () => {
    const data = await api("/api/bots");
    if (token !== routeToken) return;
    const b = data.bots.find((x) => x.bot === key);
    if (!b) { app.innerHTML = `<div class="error-box">No bot called "${esc(key)}".</div>`; return; }
    showDemo(b.demo, "This bot is an example until the real one runs.");
    const acc = b.account || {};
    const ret = b.stats?.total_return_pct;
    const bench = b.benchmark?.return_pct;
    app.innerHTML = `
      <div class="card bot-hero">
        <div>
          <div style="display:flex;gap:10px;align-items:center;margin-bottom:10px">${stateBadge(b)}<span class="tag ${b.mode === "live" ? "live" : ""}">${b.mode === "live" ? "LIVE MONEY" : "Paper"}</span></div>
          <h1>${esc(b.name)}</h1>
          <p>${esc(b.description)}</p>
          <div class="now"><span class="faint">Now</span><span>${esc(b.summary || "—")}</span></div>
        </div>
        <div style="text-align:right;flex:none">
          <div class="muted" style="font-size:12px">Account value</div>
          <div class="num" style="font-size:34px;font-weight:660;letter-spacing:-.03em">${money(acc.equity)}</div>
          <div class="num ${cls(acc.day_change)}" style="font-size:14px;font-weight:600">${signed(acc.day_change)} (${pct(acc.day_change_pct)}) today</div>
          <div class="faint" style="font-size:12px;margin-top:8px">Last run ${ago(b.last_run)} · ${esc(b.schedule)}</div>
        </div>
      </div>

      <div class="grid grid-6" style="margin-top:14px">
        ${kpi("Total return", pct(ret), cls(ret))}
        ${kpi("S&P 500 same period", pct(bench), cls(bench))}
        ${kpi("Beating the market by", ret != null && bench != null ? pct(ret - bench) : "—", cls(ret - bench))}
        ${kpi("Cash", money(acc.cash, 0), "")}
        ${kpi("Orders placed", num(b.stats?.orders_placed, 0), "")}
        ${kpi("Runs", num(b.stats?.runs, 0), "")}
      </div>

      <div class="card chart-card" style="margin-top:14px">
        <div class="legend"><span><i style="background:${ret >= 0 ? UP : DOWN}"></i>${esc(b.name)}</span><span><i style="background:${BENCH}"></i>S&amp;P 500 (SPY)</span><span class="faint">% change since the bot started</span></div>
        <div id="eqchart"></div>
      </div>

      <div class="two-col" style="margin-top:14px">
        <div class="card">
          <div class="section-head" style="margin:16px 18px 4px"><h2>Positions</h2><span>${(b.positions || []).length} open</span></div>
          ${positionsTable(b.positions || [])}
        </div>
        <div class="card">
          <div class="section-head" style="margin:16px 18px 4px"><h2>What it's thinking</h2><span>from the last run</span></div>
          <div class="thinking">${(b.thinking || []).length ? b.thinking.map((t) => `<div>${esc(t)}</div>`).join("") : `<div class="empty" style="display:block">Nothing to report from the last run.</div>`}</div>
        </div>
      </div>

      <div class="two-col" style="margin-top:14px">
        <div class="card">
          <div class="section-head" style="margin:16px 18px 4px"><h2>Activity log</h2><span>last ${Math.min(40, (b.log || []).length)}</span></div>
          <div class="feed feed-single">${(b.log || []).slice(0, 40).map((l) => `<div class="feed-item ${l.level}"><span class="t">${shortDate(l.t)} ${clock(l.t)}</span><span class="msg">${esc(l.msg)}</span></div>`).join("") || `<div class="empty">No activity yet.</div>`}</div>
        </div>
        <div class="card">
          <div class="section-head" style="margin:16px 18px 4px"><h2>Recent orders</h2></div>
          ${ordersTable(b.recent_orders || [])}
        </div>
      </div>
      ${b.loadError ? `<div class="error-box" style="margin-top:14px">Couldn't load this bot's real data: ${esc(b.loadError)}</div>` : ""}`;

    const eq = (b.equity_history || []).map((p) => ({ t: p.t, v: (p.equity / (b.start_equity || b.equity_history[0].equity) - 1) * 100 }));
    const bh = (b.benchmark?.history || []);
    const bs = b.benchmark?.start_price || bh[0]?.price;
    const benchPts = bh.map((p) => ({ t: p.t, v: (p.price / bs - 1) * 100 }));
    lineChart(document.getElementById("eqchart"), {
      height: 280,
      baseline: 0,
      series: [
        { name: b.name, points: eq, color: ret >= 0 ? UP : DOWN, fill: true },
        { name: "S&P 500", points: benchPts, color: BENCH },
      ],
      formatValue: (v) => pct(v, 1),
      formatTime: (d, axis) => {
        const spanDays = eq.length > 1 ? (new Date(eq[eq.length - 1].t) - new Date(eq[0].t)) / 864e5 : 0;
        if (axis && spanDays > 3) return d.toLocaleDateString([], { month: "short", day: "numeric" });
        return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      },
    });
    app.querySelectorAll("tr[data-sym]").forEach((tr) => tr.addEventListener("click", () => (location.hash = `#/stock/${tr.dataset.sym}`)));
  };
  await render();
  refreshTimer = setInterval(() => render().catch(() => {}), 60000);
}

const kpi = (label, value, c) => `<div class="card kpi"><div class="label">${label}</div><div class="value num ${c}">${value}</div></div>`;

function positionsTable(rows) {
  if (!rows.length) return `<div class="empty">No open positions.</div>`;
  return `<table><thead><tr><th>Stock</th><th class="r">Shares</th><th class="r">Avg cost</th><th class="r">Price</th><th class="r">Value</th><th class="r">Gain</th></tr></thead><tbody>
    ${rows.map((p) => `<tr class="link" data-sym="${esc(p.symbol)}"><td><b>${esc(p.symbol)}</b></td><td class="r num">${num(p.qty, p.qty % 1 ? 3 : 0)}</td><td class="r num">${money(p.avg_entry)}</td><td class="r num">${money(p.price)}</td><td class="r num">${money(p.market_value, 0)}</td><td class="r num ${cls(p.unrealized_pl)}">${signed(p.unrealized_pl, 0)} <span class="faint">(${pct(p.unrealized_plpc, 1)})</span></td></tr>`).join("")}
  </tbody></table>`;
}

function ordersTable(rows) {
  if (!rows.length) return `<div class="empty">No orders yet.</div>`;
  return `<table><thead><tr><th>When</th><th>Stock</th><th>Side</th><th class="r">Qty</th><th class="r">Fill</th><th>Status</th></tr></thead><tbody>
    ${rows.slice(0, 15).map((o) => `<tr class="link" data-sym="${esc(o.symbol)}"><td class="faint">${o.t ? shortDate(o.t) : "—"}</td><td><b>${esc(o.symbol)}</b></td><td class="${o.side === "buy" ? "up" : "down"}">${esc(o.side)}</td><td class="r num">${o.qty ? num(o.qty, Number(o.qty) % 1 ? 3 : 0) : o.notional ? money(o.notional, 0) : "—"}</td><td class="r num">${o.filled_price ? money(o.filled_price) : "—"}</td><td class="faint">${esc(o.status)}</td></tr>`).join("")}
  </tbody></table>`;
}

async function marketsPage(token) {
  app.innerHTML = `
    <div class="page-title"><div><h1>Markets</h1><p>Your watchlist. Search above to add any US stock.</p></div></div>
    <div id="indexes" class="grid grid-4"></div>
    <div class="section-head"><h2>Watchlist</h2><span>Prices refresh every 30 seconds</span></div>
    <div id="watch" class="card"><div class="loading">Loading…</div></div>`;

  const render = async () => {
    const list = getWatchlist();
    const [market, q] = await Promise.all([loadMarketPill(), api(`/api/quotes?symbols=${list.join(",")}`)]);
    if (token !== routeToken) return;
    showDemo(q.demo, "Prices are simulated until you add Alpaca keys.");
    if (market) {
      document.getElementById("indexes").innerHTML = market.indexes.map((i) => `
        <a class="card index-card" href="#/stock/${i.symbol}"><div class="label">${esc(i.label)}</div>
        <div class="row"><span class="price num">${money(i.price)}</span><span class="num ${cls(i.changePct)}">${pct(i.changePct)}</span></div></a>`).join("");
    }
    const bySym = Object.fromEntries(q.quotes.map((x) => [x.symbol, x]));
    const watch = document.getElementById("watch");
    watch.innerHTML = list.map((s) => {
      const x = bySym[s] || { symbol: s };
      return `<div class="watch-row" data-sym="${esc(s)}">
        <div><div class="sym">${esc(s)}</div><div class="nm">${esc(x.name || "")}</div></div>
        <div class="spark-cell" data-spark="${esc(s)}"></div>
        <div class="px num">${money(x.price)}</div>
        <div style="text-align:right"><span class="pill solid num ${cls(x.changePct)}">${pct(x.changePct)}</span></div>
        <button class="icon-btn" data-remove="${esc(s)}" title="Remove from watchlist">×</button>
      </div>`;
    }).join("") || `<div class="empty">Your watchlist is empty. Search for a stock to add it.</div>`;
    watch.querySelectorAll(".watch-row").forEach((row) => row.addEventListener("click", (e) => {
      if (e.target.dataset.remove) {
        e.stopPropagation();
        setWatchlist(getWatchlist().filter((s) => s !== e.target.dataset.remove));
        render();
        return;
      }
      location.hash = `#/stock/${row.dataset.sym}`;
    }));
    // sparklines load after the list so the page appears fast
    await Promise.all(list.map(async (s) => {
      try {
        const bars = await api(`/api/bars?symbol=${s}&range=1D`);
        const cell = watch.querySelector(`[data-spark="${s}"]`);
        const chg = bySym[s]?.changePct;
        const color = chg == null ? undefined : chg >= 0 ? UP : DOWN; // match the day's change, like Apple Stocks
        if (cell && token === routeToken) cell.innerHTML = sparkline(bars.bars.map((b) => b.c), { width: 160, height: 34, color });
      } catch { /* sparkline is optional */ }
    }));
  };
  await render();
  refreshTimer = setInterval(() => render().catch(() => {}), 30000);
}

async function stockPage(token, symbol) {
  symbol = symbol.toUpperCase();
  let range = "1D";
  app.innerHTML = `<div class="loading">Loading ${esc(symbol)}…</div>`;
  const [info, botsData] = await Promise.all([api(`/api/stock?symbol=${symbol}`), api("/api/bots").catch(() => ({ bots: [] }))]);
  if (token !== routeToken) return;
  showDemo(info.demo, "Prices are simulated until you add Alpaca keys.");
  const inList = () => getWatchlist().includes(symbol);
  const holders = botsData.bots.filter((b) => (b.positions || []).some((p) => p.symbol === symbol));

  app.innerHTML = `
    <div class="stock-head">
      <div>
        <div class="sym">${esc(symbol)}</div>
        <h1>${esc(info.name)}</h1>
        <div><span id="px" class="price num">${money(info.price)}</span><span id="chg" class="chg num ${cls(info.change)}">${signed(info.change)} (${pct(info.changePct)})</span></div>
        <div id="pxnote" class="faint" style="font-size:12px;margin-top:4px">Today</div>
      </div>
      <button id="watchbtn" class="btn">${inList() ? "✓ In watchlist" : "+ Add to watchlist"}</button>
    </div>
    <div class="card chart-card">
      <div class="ranges">${["1D", "1W", "1M", "3M", "1Y", "5Y"].map((r) => `<button data-range="${r}" class="${r === range ? "on" : ""}">${r}</button>`).join("")}</div>
      <div id="stockchart"><div class="loading">Loading chart…</div></div>
    </div>
    <div class="card stats" style="margin-top:14px">
      <div><span>Open</span><b class="num">${money(info.open)}</b></div>
      <div><span>High</span><b class="num">${money(info.high)}</b></div>
      <div><span>Low</span><b class="num">${money(info.low)}</b></div>
      <div><span>Previous close</span><b class="num">${money(info.prevClose)}</b></div>
      <div><span>Volume</span><b class="num">${bigNum(info.volume)}</b></div>
      <div><span>52-week high</span><b class="num">${money(info.week52High)}</b></div>
      <div><span>52-week low</span><b class="num">${money(info.week52Low)}</b></div>
      <div><span>Day range</span><b class="num">${info.low && info.high ? `${num(info.low)} – ${num(info.high)}` : "—"}</b></div>
    </div>
    <div class="section-head"><h2>Bots holding ${esc(symbol)}</h2></div>
    <div class="card">${holders.length ? holders.map((b) => {
      const p = b.positions.find((x) => x.symbol === symbol);
      return `<a class="watch-row" style="grid-template-columns:1fr 1fr 1fr" href="#/bot/${b.bot}"><div class="sym">${esc(b.name)}</div><div class="num muted">${num(p.qty, p.qty % 1 ? 3 : 0)} shares · ${money(p.market_value, 0)}</div><div class="num ${cls(p.unrealized_pl)}" style="text-align:right">${signed(p.unrealized_pl, 0)} (${pct(p.unrealized_plpc, 1)})</div></a>`;
    }).join("") : `<div class="empty">None of the bots own ${esc(symbol)} right now.</div>`}</div>`;

  document.getElementById("watchbtn").addEventListener("click", (e) => {
    const list = getWatchlist();
    setWatchlist(inList() ? list.filter((s) => s !== symbol) : [...list, symbol]);
    e.target.textContent = inList() ? "✓ In watchlist" : "+ Add to watchlist";
  });

  const drawChart = async () => {
    const el = document.getElementById("stockchart");
    el.innerHTML = `<div class="loading">Loading chart…</div>`;
    const data = await api(`/api/bars?symbol=${symbol}&range=${range}`);
    if (token !== routeToken) return;
    const pts = data.bars.map((b) => ({ t: b.t, v: b.c }));
    if (!pts.length) { el.innerHTML = `<div class="empty">No price data for this range.</div>`; return; }
    const first = range === "1D" ? info.prevClose || pts[0].v : pts[0].v;
    const last = pts[pts.length - 1].v;
    const color = last >= first ? UP : DOWN;
    const pxEl = document.getElementById("px");
    const chgEl = document.getElementById("chg");
    const noteEl = document.getElementById("pxnote");
    const setHeader = (v, label) => {
      pxEl.textContent = money(v);
      chgEl.className = `chg num ${cls(v - first)}`;
      chgEl.textContent = `${signed(v - first)} (${pct((v / first - 1) * 100)})`;
      noteEl.textContent = label;
    };
    const rangeLabel = { "1D": "Today", "1W": "Past week", "1M": "Past month", "3M": "Past 3 months", "1Y": "Past year", "5Y": "Past 5 years" }[range];
    setHeader(range === "1D" ? info.price : last, rangeLabel);
    const intraday = ["1D", "1W", "1M"].includes(range);
    lineChart(el, {
      height: 340,
      baseline: range === "1D" ? first : undefined,
      series: [{ name: symbol, points: pts, color, fill: true }],
      formatValue: (v) => num(v),
      formatTime: (d, axis) => axis
        ? (range === "1D" ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : range === "5Y" ? d.toLocaleDateString([], { month: "short", year: "numeric" }) : d.toLocaleDateString([], { month: "short", day: "numeric" }))
        : d.toLocaleString([], intraday ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", year: "numeric" }),
      onHover: (i, p) => (p ? setHeader(p.v, new Date(p.t).toLocaleString([], intraday ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", year: "numeric" })) : setHeader(range === "1D" ? info.price : last, rangeLabel)),
    });
  };
  app.querySelectorAll("[data-range]").forEach((btn) => btn.addEventListener("click", () => {
    range = btn.dataset.range;
    app.querySelectorAll("[data-range]").forEach((b) => b.classList.toggle("on", b === btn));
    drawChart().catch((e) => (document.getElementById("stockchart").innerHTML = `<div class="error-box">${esc(e.message)}</div>`));
  }));
  await drawChart();
}

// ---------- search box ----------
function setupSearch() {
  const input = document.getElementById("search");
  const box = document.getElementById("search-results");
  let timer = null;
  let sel = -1;
  const close = () => { box.hidden = true; sel = -1; };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) return close();
    timer = setTimeout(async () => {
      try {
        const { results } = await api(`/api/search?q=${encodeURIComponent(q)}`);
        box.innerHTML = results.length
          ? results.map((r) => `<a href="#/stock/${esc(r.symbol)}"><b>${esc(r.symbol)}</b><span>${esc(r.name)}</span></a>`).join("")
          : `<div class="empty">No matches</div>`;
        box.hidden = false;
        sel = -1;
      } catch { close(); }
    }, 180);
  });
  input.addEventListener("keydown", (e) => {
    const links = [...box.querySelectorAll("a")];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      sel = Math.max(0, Math.min(links.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1)));
      links.forEach((l, i) => l.classList.toggle("sel", i === sel));
    } else if (e.key === "Enter") {
      const target = links[sel] || links[0];
      if (target) location.hash = target.getAttribute("href");
      else if (input.value.trim()) location.hash = `#/stock/${input.value.trim().toUpperCase()}`;
      input.value = "";
      close();
    } else if (e.key === "Escape") close();
  });
  box.addEventListener("click", () => { input.value = ""; close(); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".search")) close(); });
}

// ---------- router ----------
async function route() {
  clearInterval(refreshTimer);
  const token = ++routeToken;
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active",
    (a.dataset.nav === "home" && (!parts[0] || parts[0] === "bot")) || (a.dataset.nav === "markets" && (parts[0] === "markets" || parts[0] === "stock"))));
  window.scrollTo(0, 0);
  try {
    if (parts[0] === "bot" || parts[0] === "stock") loadMarketPill();
    if (parts[0] === "bot" && parts[1]) await botPage(token, parts[1]);
    else if (parts[0] === "markets") await marketsPage(token);
    else if (parts[0] === "stock" && parts[1]) await stockPage(token, decodeURIComponent(parts[1]));
    else await homePage(token);
  } catch (err) {
    if (token === routeToken) app.innerHTML = `<div class="error-box">Something went wrong: ${esc(err.message)}</div>`;
  }
}

setupSearch();
window.addEventListener("hashchange", route);
route();
