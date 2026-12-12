// Shared helpers for the website's API routes (files starting with "_" are not routes).
// Market data comes from Alpaca. Without Alpaca keys every route returns
// clearly-labelled demo data so the site still works while you set things up.

const DATA_URL = "https://data.alpaca.markets";
const PAPER_URL = "https://paper-api.alpaca.markets";
const BOTS = ["monthly", "weekly", "daily"];

function alpacaKeys() {
  const key = process.env.ALPACA_API_KEY;
  const secret = process.env.ALPACA_API_SECRET;
  return key && secret ? { key, secret } : null;
}

async function alpaca(base, path, params = {}) {
  const keys = alpacaKeys();
  const url = new URL(base + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { "APCA-API-KEY-ID": keys.key, "APCA-API-SECRET-KEY": keys.secret, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Alpaca ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

const data = (path, params) => alpaca(DATA_URL, path, { feed: process.env.ALPACA_DATA_FEED || "iex", ...params });
const trading = (path, params) => alpaca(PAPER_URL, path, params);

function send(res, status, body, cacheSeconds = 15) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", `s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds * 4}`);
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

function handler(fn, cacheSeconds) {
  return async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const query = Object.fromEntries(url.searchParams.entries());
      send(res, 200, await fn(query), cacheSeconds);
    } catch (err) {
      send(res, 500, { error: String(err.message || err) }, 0);
    }
  };
}

// ---------- bot status files (saved by GitHub Actions on the `data` branch) ----------
async function readBotFile(bot) {
  if (process.env.LOCAL_DATA_DIR) {
    // local development: read status files straight from a folder
    const fs = require("fs");
    const path = require("path");
    const file = path.join(process.env.LOCAL_DATA_DIR, `${bot}.json`);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  }
  const owner = process.env.GITHUB_OWNER || process.env.VERCEL_GIT_REPO_OWNER;
  const repo = process.env.GITHUB_REPO || process.env.VERCEL_GIT_REPO_SLUG;
  const branch = process.env.DATA_BRANCH || "data";
  if (!owner || !repo) return null;
  const token = process.env.GITHUB_TOKEN;
  const url = token
    ? `https://api.github.com/repos/${owner}/${repo}/contents/data/${bot}.json?ref=${branch}`
    : `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/data/${bot}.json`;
  const headers = token
    ? { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw+json", "User-Agent": "stonks" }
    : {};
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub ${res.status} reading ${bot}.json`);
  return res.json();
}

// ---------- demo data (deterministic, so it doesn't jump around) ----------
function seeded(str) {
  let h = 2166136261;
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const DEMO_NAMES = {
  SPY: "SPDR S&P 500 ETF", QQQ: "Invesco QQQ Trust", DIA: "SPDR Dow Jones ETF", IWM: "iShares Russell 2000 ETF",
  AAPL: "Apple Inc.", MSFT: "Microsoft Corporation", NVDA: "NVIDIA Corporation", AMZN: "Amazon.com, Inc.",
  GOOGL: "Alphabet Inc. Class A", META: "Meta Platforms, Inc.", TSLA: "Tesla, Inc.", AMD: "Advanced Micro Devices",
  NFLX: "Netflix, Inc.", JPM: "JPMorgan Chase & Co.", COST: "Costco Wholesale", AVGO: "Broadcom Inc.",
  PLTR: "Palantir Technologies", LMT: "Lockheed Martin", XOM: "Exxon Mobil", KO: "Coca-Cola Company",
};

function demoBase(symbol) {
  const r = seeded(symbol + "base");
  return symbol === "SPY" ? 600 : symbol === "QQQ" ? 520 : symbol === "DIA" ? 450 : 40 + r() * 460;
}

function demoBars(symbol, count, stepMs, endMs = Date.now()) {
  const r = seeded(symbol + count + stepMs);
  let price = demoBase(symbol) * (0.85 + r() * 0.2);
  const vol = stepMs >= 86400000 ? 0.014 : 0.0025;
  const drift = (seeded(symbol)() - 0.4) * vol * 0.15;
  const bars = [];
  for (let i = count - 1; i >= 0; i--) {
    const o = price;
    price = Math.max(1, price * (1 + drift + (r() - 0.5) * 2 * vol));
    const h = Math.max(o, price) * (1 + r() * vol * 0.4);
    const l = Math.min(o, price) * (1 - r() * vol * 0.4);
    bars.push({ t: new Date(endMs - i * stepMs).toISOString(), o, h, l, c: price, v: Math.round(1e5 + r() * 9e6) });
  }
  // end exactly at "today's" demo price so quotes and charts agree
  const scale = demoQuote(symbol).price / bars[bars.length - 1].c;
  return bars.map((b) => ({ ...b, o: b.o * scale, h: b.h * scale, l: b.l * scale, c: b.c * scale }));
}

function demoQuote(symbol) {
  const day = new Date().toISOString().slice(0, 10);
  const r = seeded(symbol + day);
  const prev = demoBase(symbol);
  const price = prev * (1 + (r() - 0.48) * 0.04);
  return {
    symbol, name: DEMO_NAMES[symbol] || `${symbol} (demo)`, price, prevClose: prev,
    change: price - prev, changePct: (price / prev - 1) * 100,
    open: prev * (1 + (r() - 0.5) * 0.01), high: Math.max(price, prev) * 1.008, low: Math.min(price, prev) * 0.992,
    volume: Math.round(2e6 + r() * 4e7),
  };
}

module.exports = { BOTS, alpacaKeys, data, trading, send, handler, readBotFile, demoBars, demoQuote, DEMO_NAMES, seeded };
