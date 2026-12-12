"""Small Alpaca REST client built on `requests` only.

Paper trading is the default. Live trading only turns on when the environment
variable ALPACA_LIVE is set to exactly "yes-i-understand-this-is-real-money".
"""

from __future__ import annotations

import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import requests

PAPER_URL = "https://paper-api.alpaca.markets"
LIVE_URL = "https://api.alpaca.markets"
DATA_URL = "https://data.alpaca.markets"
LIVE_CONFIRMATION = "yes-i-understand-this-is-real-money"


class AlpacaError(RuntimeError):
    pass


def credentials_for(bot: str) -> tuple[str | None, str | None]:
    """Each bot can have its own paper account: ALPACA_API_KEY_MONTHLY etc.
    Falls back to the shared ALPACA_API_KEY / ALPACA_API_SECRET."""
    suffix = bot.upper()
    key = os.getenv(f"ALPACA_API_KEY_{suffix}") or os.getenv("ALPACA_API_KEY")
    secret = os.getenv(f"ALPACA_API_SECRET_{suffix}") or os.getenv("ALPACA_API_SECRET")
    return key, secret


def is_live() -> bool:
    return os.getenv("ALPACA_LIVE", "") == LIVE_CONFIRMATION


class Alpaca:
    def __init__(self, key: str, secret: str, live: bool = False, feed: str = "iex"):
        if not key or not secret:
            raise AlpacaError("Missing Alpaca API key or secret")
        self.live = live
        self.base = LIVE_URL if live else PAPER_URL
        self.feed = os.getenv("ALPACA_DATA_FEED", feed)
        self.session = requests.Session()
        self.session.headers.update(
            {"APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret, "Accept": "application/json"}
        )

    # ---------- low level ----------
    def _request(self, method: str, url: str, **kwargs) -> Any:
        for attempt in range(4):
            resp = self.session.request(method, url, timeout=30, **kwargs)
            if resp.status_code == 429 or resp.status_code >= 500:
                time.sleep(1.5 * (attempt + 1))
                continue
            if resp.status_code >= 400:
                raise AlpacaError(f"{method} {url} -> {resp.status_code}: {resp.text[:300]}")
            if resp.status_code == 204 or not resp.content:
                return None
            return resp.json()
        raise AlpacaError(f"{method} {url} kept failing (rate limit or server error)")

    def _trade(self, method: str, path: str, **kwargs) -> Any:
        return self._request(method, f"{self.base}{path}", **kwargs)

    def _data(self, path: str, params: dict | None = None) -> Any:
        return self._request("GET", f"{DATA_URL}{path}", params=params)

    # ---------- account ----------
    def account(self) -> dict:
        return self._trade("GET", "/v2/account")

    def clock(self) -> dict:
        return self._trade("GET", "/v2/clock")

    def positions(self) -> list[dict]:
        return self._trade("GET", "/v2/positions") or []

    def asset(self, symbol: str) -> dict | None:
        try:
            return self._trade("GET", f"/v2/assets/{symbol}")
        except AlpacaError:
            return None

    def orders(self, status: str = "all", after: str | None = None, limit: int = 100) -> list[dict]:
        params: dict[str, Any] = {"status": status, "limit": limit, "direction": "desc"}
        if after:
            params["after"] = after
        return self._trade("GET", "/v2/orders", params=params) or []

    # ---------- orders ----------
    @staticmethod
    def make_client_id(bot: str, symbol: str) -> str:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
        return f"{bot}-{stamp}-{symbol}-{uuid.uuid4().hex[:6]}"

    def submit_order(self, bot: str, symbol: str, side: str, *, qty: float | None = None,
                     notional: float | None = None, order_type: str = "market",
                     time_in_force: str = "day", **extra) -> dict:
        body: dict[str, Any] = {
            "symbol": symbol,
            "side": side,
            "type": order_type,
            "time_in_force": time_in_force,
            "client_order_id": self.make_client_id(bot, symbol),
        }
        if qty is not None:
            body["qty"] = str(qty)
        if notional is not None:
            body["notional"] = f"{notional:.2f}"
        body.update(extra)
        return self._trade("POST", "/v2/orders", json=body)

    def bracket_buy(self, bot: str, symbol: str, qty: int, take_profit: float, stop_loss: float) -> dict:
        return self.submit_order(
            bot, symbol, "buy", qty=qty, order_class="bracket",
            take_profit={"limit_price": f"{take_profit:.2f}"},
            stop_loss={"stop_price": f"{stop_loss:.2f}"},
        )

    def close_position(self, symbol: str) -> Any:
        return self._trade("DELETE", f"/v2/positions/{symbol}")

    def close_all(self) -> Any:
        return self._trade("DELETE", "/v2/positions", params={"cancel_orders": "true"})

    def cancel_all_orders(self) -> Any:
        return self._trade("DELETE", "/v2/orders")

    # ---------- market data ----------
    def daily_bars(self, symbols: list[str], days: int = 400) -> dict[str, list[dict]]:
        """Daily bars for many symbols, keyed by symbol (oldest first)."""
        start = datetime.fromtimestamp(time.time() - days * 86400, tz=timezone.utc).strftime("%Y-%m-%d")
        return self.bars(symbols, "1Day", start)

    def bars(self, symbols: list[str], timeframe: str, start: str, end: str | None = None) -> dict[str, list[dict]]:
        out: dict[str, list[dict]] = {s: [] for s in symbols}
        for i in range(0, len(symbols), 50):
            chunk = symbols[i:i + 50]
            params: dict[str, Any] = {
                "symbols": ",".join(chunk), "timeframe": timeframe, "start": start,
                "limit": 10000, "adjustment": "all", "feed": self.feed,
            }
            if end:
                params["end"] = end
            while True:
                data = self._data("/v2/stocks/bars", params) or {}
                for sym, rows in (data.get("bars") or {}).items():
                    out.setdefault(sym, []).extend(rows)
                token = data.get("next_page_token")
                if not token:
                    break
                params["page_token"] = token
        return out

    def latest_prices(self, symbols: list[str]) -> dict[str, float]:
        prices: dict[str, float] = {}
        for i in range(0, len(symbols), 100):
            chunk = symbols[i:i + 100]
            data = self._data("/v2/stocks/snapshots", {"symbols": ",".join(chunk), "feed": self.feed}) or {}
            for sym, snap in data.items():
                if not snap:
                    continue
                trade = snap.get("latestTrade") or {}
                bar = snap.get("dailyBar") or {}
                price = trade.get("p") or bar.get("c")
                if price:
                    prices[sym] = float(price)
        return prices
