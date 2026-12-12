"""Monthly bot: copies stocks that members of Congress recently disclosed buying.

Once per calendar month it rebalances into an equal-weight portfolio of the
most-bought tickers. Without a Quiver key it falls back to a momentum
strategy (the strongest large caps over the past year, skipping the last month).
"""

from __future__ import annotations

from datetime import datetime

from ..config import MONTHLY as CFG
from ..core import congress, signals
from ..core.bot import NY, Bot
from ..core.universe import BENCHMARK, LARGE_CAPS


class MonthlyBot(Bot):
    key = "monthly"
    name = "Monthly Bot"
    description = "Copies stocks Congress members disclosed buying in the last 30 days. Rebalances once a month."
    schedule = "First trading day of each month"

    def trade(self, clock: dict) -> None:
        today = datetime.now(NY)
        month = today.strftime("%Y-%m")
        if self.status.memory.get("last_rebalance") == month:
            held = ", ".join(sorted(self.status.memory.get("picks", []))) or "nothing"
            self.status.set_state("holding", f"Holding this month's picks: {held}. Next rebalance next month.")
            self.status.think("Already rebalanced this month, so just checking in.")
            return

        picks, source = self.choose_picks()
        if not picks:
            self.status.set_state("waiting", "Couldn't find any picks this run. Will try again next run.")
            self.status.log("No picks found; no trades made.", "warn")
            return

        exposure = 1.0
        if CFG["use_market_filter"]:
            spy = self.client.daily_bars([BENCHMARK], days=400).get(BENCHMARK, [])
            healthy = signals.market_is_healthy(spy)
            if healthy is False:
                exposure = CFG["weak_market_exposure"]
                self.status.think(f"S&P 500 is below its 200-day average, so I'm only investing {exposure:.0%}.")
            elif healthy:
                self.status.think("S&P 500 is above its 200-day average, so I'm fully invested.")

        weight = exposure / len(picks)
        targets = {sym: weight for sym in picks}
        placed = self.rebalance(targets, CFG["min_trade_dollars"])
        self.status.memory.update({"last_rebalance": month, "picks": picks, "source": source})
        self.status.set_state("trading", f"Rebalanced into {len(picks)} stocks ({source}). {placed} orders sent.")
        self.status.log(f"Monthly rebalance done: {', '.join(picks)}.")

    def choose_picks(self) -> tuple[list[str], str]:
        try:
            buys = congress.recent_purchases(CFG["congress_lookback_days"])
        except Exception as exc:
            self.status.log(f"Couldn't load Congress data ({exc}). Using backup plan.", "warn")
            buys = None

        if buys is not None:
            buys = [b for b in buys if b["members"] >= CFG["min_members"]]
            picks: list[str] = []
            for b in buys:
                asset = self.client.asset(b["ticker"]) or {}
                if asset.get("tradable") and asset.get("class", "us_equity") == "us_equity":
                    picks.append(b["ticker"])
                    self.status.think(
                        f"{b['ticker']}: bought by {b['members']} member(s) across {b['filings']} filing(s), "
                        f"latest disclosed {b['latest_report']}."
                    )
                if len(picks) >= CFG["max_holdings"]:
                    break
            if picks:
                return picks, "Congress purchases"
            self.status.think("No tradable Congress purchases in the window, using the backup plan.")
        else:
            self.status.think("No Quiver key set, so using the backup plan: 12-month momentum.")

        daily = self.client.daily_bars(LARGE_CAPS, days=400)
        ranked = signals.momentum_ranking(daily, lookback=231, skip=21, trend_sma=200)
        picks = [sym for sym, _ in ranked[: CFG["max_holdings"]]]
        for sym, score in ranked[: CFG["max_holdings"]]:
            self.status.think(f"{sym}: up {score:.1%} over 11 months and above its 200-day average.")
        return picks, "momentum backup"
