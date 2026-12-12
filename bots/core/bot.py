"""Shared plumbing for every bot: connect, run the strategy, save status."""

from __future__ import annotations

import time
import traceback
from datetime import datetime
from zoneinfo import ZoneInfo

from .alpaca import Alpaca, AlpacaError, credentials_for, is_live
from .status import Status
from .universe import BENCHMARK

NY = ZoneInfo("America/New_York")


def parse_time(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


class Bot:
    key = "base"
    name = "Base bot"
    description = ""
    schedule = ""

    def __init__(self, client: Alpaca | None = None, status: Status | None = None):
        self.status = status or Status(self.key, self.name, self.description, self.schedule)
        self.client = client

    # Strategies implement this. It runs only while the market is open.
    def trade(self, clock: dict) -> None:
        raise NotImplementedError

    def when_closed(self, clock: dict) -> None:
        nxt = parse_time(clock["next_open"]).astimezone(NY)
        self.status.set_state("market_closed", f"Market closed. Next open {nxt:%a %b %d, %I:%M %p} ET.")

    def run(self) -> int:
        mode = "live" if is_live() else "paper"
        if self.client is None:
            key, secret = credentials_for(self.key)
            if not key or not secret:
                self.status.set_state("not_configured", "Add Alpaca keys as GitHub secrets to switch this bot on.")
                self.status.log("No Alpaca keys found, nothing to do.", "warn")
                self.status.save(mode)
                return 0
            self.client = Alpaca(key, secret, live=is_live())
        try:
            clock = self.client.clock()
            if clock.get("is_open"):
                self.trade(clock)
            else:
                self.when_closed(clock)
            self.snapshot()
        except AlpacaError as exc:
            self.status.set_state("error", f"Broker error: {exc}")
            self.status.log(f"Broker error: {exc}", "error")
            self.status.save(mode)
            return 1
        except Exception as exc:  # keep the status file honest even on bugs
            self.status.set_state("error", f"Crashed: {exc}")
            self.status.log(f"Crashed: {exc}\n{traceback.format_exc()[-1500:]}", "error")
            self.status.save(mode)
            return 1
        self.status.save(mode)
        return 0

    def snapshot(self) -> None:
        account = self.client.account()
        positions = self.client.positions()
        self.status.record_account(account, positions)
        try:
            self.status.record_benchmark(self.client.latest_prices([BENCHMARK]).get(BENCHMARK))
        except AlpacaError:
            pass
        self.status.record_orders(self.client.orders(limit=100), self.key)

    # ---------- shared rebalancing for the monthly and weekly bots ----------
    def rebalance(self, targets: dict[str, float], min_trade: float) -> int:
        """Move the account toward `targets` (symbol -> fraction of equity).
        Sells first, then buys. Returns the number of orders placed."""
        account = self.client.account()
        equity = float(account["equity"])
        positions = {p["symbol"]: p for p in self.client.positions()}
        prices = self.client.latest_prices(sorted(set(targets) | set(positions)))
        placed = 0

        for sym, pos in positions.items():
            if sym not in targets:
                self.client.close_position(sym)
                self.status.log(f"Sold all of {sym} (no longer a pick).")
                placed += 1

        buys: list[tuple[str, float]] = []
        for sym, weight in targets.items():
            price = prices.get(sym)
            if not price:
                self.status.log(f"Skipped {sym}: no price available.", "warn")
                continue
            current = float(positions[sym]["market_value"]) if sym in positions else 0.0
            diff = equity * weight - current
            if abs(diff) < min_trade:
                continue
            if diff < 0:
                qty = round(min(abs(diff) / price, float(positions[sym]["qty"])), 6)
                if qty > 0:
                    self.client.submit_order(self.key, sym, "sell", qty=qty)
                    self.status.log(f"Trimmed {sym} by about ${abs(diff):,.0f}.")
                    placed += 1
            else:
                buys.append((sym, diff))

        cash_available = 0.0
        if buys:
            if placed:
                time.sleep(3)  # give the sell orders a moment to fill
            # Use cash, not margin buying power, so the bot never borrows.
            cash_available = max(0.0, float(self.client.account().get("cash") or 0))
        for sym, amount in buys:
            amount = min(amount, cash_available * 0.98)
            if amount < min_trade:
                self.status.log(f"Not enough cash left to buy {sym}.", "warn")
                continue
            asset = self.client.asset(sym) or {}
            if asset and not asset.get("tradable", True):
                self.status.log(f"Skipped {sym}: not tradable on Alpaca.", "warn")
                continue
            if asset.get("fractionable", True):
                self.client.submit_order(self.key, sym, "buy", notional=amount)
            else:
                qty = int(amount // prices[sym])
                if qty < 1:
                    continue
                self.client.submit_order(self.key, sym, "buy", qty=qty)
            cash_available -= amount
            self.status.log(f"Bought about ${amount:,.0f} of {sym}.")
            placed += 1
        self.status.data["stats"]["orders_placed"] += placed
        return placed
