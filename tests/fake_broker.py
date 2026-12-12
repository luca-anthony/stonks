"""A pretend Alpaca account for tests. Orders fill instantly at the latest price."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone


def daily_series(start: float, step: float, n: int = 300) -> list[dict]:
    base = datetime(2025, 1, 1, tzinfo=timezone.utc)
    out = []
    price = start
    for i in range(n):
        price = max(1.0, price + step)
        out.append({"t": (base + timedelta(days=i)).isoformat(), "o": price, "h": price, "l": price, "c": price, "v": 1000})
    return out


class FakeAlpaca:
    def __init__(self, cash=100_000.0, prices=None, daily=None, intraday=None, clock=None, last_equity=None):
        self.cash = cash
        self.prices = dict(prices or {})
        self.daily = daily or {}
        self.intraday = intraday or {}
        self._clock = clock or {}
        self.holdings: dict[str, float] = {}
        self.avg: dict[str, float] = {}
        self.order_log: list[dict] = []
        self.closed_all = 0
        self._last_equity = last_equity

    # account
    def equity(self):
        return self.cash + sum(q * self.prices[s] for s, q in self.holdings.items())

    def account(self):
        eq = self.equity()
        return {"equity": eq, "cash": self.cash, "buying_power": self.cash * 2,
                "last_equity": self._last_equity if self._last_equity is not None else eq}

    def clock(self):
        return self._clock

    def positions(self):
        return [
            {"symbol": s, "qty": q, "avg_entry_price": self.avg[s], "current_price": self.prices[s],
             "market_value": q * self.prices[s], "unrealized_pl": q * (self.prices[s] - self.avg[s]),
             "unrealized_plpc": self.prices[s] / self.avg[s] - 1}
            for s, q in self.holdings.items() if q > 0
        ]

    def asset(self, symbol):
        return {"symbol": symbol, "tradable": symbol in self.prices, "fractionable": True, "class": "us_equity"}

    def orders(self, **_):
        return [dict(o, client_order_id=o["client_order_id"]) for o in reversed(self.order_log)]

    # trading
    def submit_order(self, bot, symbol, side, *, qty=None, notional=None, **extra):
        price = self.prices[symbol]
        if notional is not None:
            qty = notional / price
        qty = float(qty)
        if side == "buy":
            self.cash -= qty * price
            old = self.holdings.get(symbol, 0)
            self.avg[symbol] = (self.avg.get(symbol, price) * old + price * qty) / (old + qty)
            self.holdings[symbol] = old + qty
        else:
            self.cash += qty * price
            self.holdings[symbol] = self.holdings.get(symbol, 0) - qty
            if self.holdings[symbol] <= 1e-9:
                self.holdings.pop(symbol)
        order = {"client_order_id": f"{bot}-x-{symbol}", "symbol": symbol, "side": side, "qty": qty,
                 "status": "filled", "submitted_at": "2026-01-01T15:00:00Z", **extra}
        self.order_log.append(order)
        return order

    def bracket_buy(self, bot, symbol, qty, take_profit, stop_loss):
        return self.submit_order(bot, symbol, "buy", qty=qty, order_class="bracket",
                                 take_profit=take_profit, stop_loss=stop_loss)

    def close_position(self, symbol):
        q = self.holdings.get(symbol, 0)
        if q:
            self.submit_order("close", symbol, "sell", qty=q)

    def close_all(self):
        self.closed_all += 1
        for s in list(self.holdings):
            self.close_position(s)

    # data
    def daily_bars(self, symbols, days=400):
        return {s: list(self.daily.get(s, [])) for s in symbols}

    def bars(self, symbols, timeframe, start, end=None):
        return {s: list(self.intraday.get(s, [])) for s in symbols}

    def latest_prices(self, symbols):
        return {s: self.prices[s] for s in symbols if s in self.prices}
