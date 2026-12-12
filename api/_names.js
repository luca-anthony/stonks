// Company names and the searchable list of stocks, from Alpaca's asset list.
// Cached in memory while the serverless function stays warm.
const { alpacaKeys, trading, DEMO_NAMES } = require("./_lib");

let cache = null;
let cachedAt = 0;

async function assets() {
  if (!alpacaKeys()) {
    return Object.entries(DEMO_NAMES).map(([symbol, name]) => ({ symbol, name, exchange: "DEMO" }));
  }
  if (cache && Date.now() - cachedAt < 6 * 3600 * 1000) return cache;
  const list = await trading("/v2/assets", { status: "active", asset_class: "us_equity" });
  cache = list
    .filter((a) => a.tradable)
    .map((a) => ({ symbol: a.symbol, name: a.name, exchange: a.exchange }));
  cachedAt = Date.now();
  return cache;
}

async function lookup(symbols) {
  const all = await assets();
  const wanted = new Set(symbols);
  const out = {};
  for (const a of all) if (wanted.has(a.symbol)) out[a.symbol] = a.name;
  return out;
}

async function search(q, limit = 12) {
  const query = q.trim().toUpperCase();
  if (!query) return [];
  const all = await assets();
  const scored = [];
  for (const a of all) {
    const sym = a.symbol.toUpperCase();
    const name = (a.name || "").toUpperCase();
    let score = -1;
    if (sym === query) score = 100;
    else if (sym.startsWith(query)) score = 80 - sym.length;
    else if (name.startsWith(query)) score = 60;
    else if (name.includes(query)) score = 40;
    if (score >= 0) scored.push([score, a]);
  }
  scored.sort((x, y) => y[0] - x[0] || x[1].symbol.length - y[1].symbol.length);
  return scored.slice(0, limit).map(([, a]) => a);
}

module.exports = { assets, lookup, search };
