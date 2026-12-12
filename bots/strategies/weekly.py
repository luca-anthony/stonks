"""Weekly bot: momentum rotation.

Once per week it ranks large caps by their 3-month return, keeps only those
above their 50-day average, and holds the top 5 in equal amounts.
"""

from __future__ import annotations

from datetime import datetime

from ..config import WEEKLY as CFG
from ..core import signals
from ..core.bot import NY, Bot
from ..core.universe import BENCHMARK, LARGE_CAPS


class WeeklyBot(Bot):
    key = "weekly"
    name = "Weekly Bot"
    description = "Rides momentum: holds the 5 strongest large caps of the last 3 months. Rebalances weekly."
    schedule = "First trading day of each week"

    def trade(self, clock: dict) -> None:
        year, week, _ = datetime.now(NY).isocalendar()
        tag = f"{year}-W{week:02d}"
        if self.status.memory.get("last_rebalance") == tag:
            held = ", ".join(sorted(self.status.memory.get("picks", []))) or "nothing"
            self.status.set_state("holding", f"Holding this week's picks: {held}. Next rebalance next week.")
            self.status.think("Already rebalanced this week, so just checking in.")
            return

        daily = self.client.daily_bars(LARGE_CAPS + [BENCHMARK], days=200)
        spy = daily.pop(BENCHMARK, [])
        ranked = signals.momentum_ranking(daily, CFG["lookback_days"], 0, CFG["trend_sma"])
        top = ranked[: CFG["max_holdings"]]
        if not top:
            self.status.set_state("waiting", "No stocks passed the trend filter. Staying in cash this week.")
            self.rebalance({}, CFG["min_trade_dollars"])
            self.status.memory.update({"last_rebalance": tag, "picks": []})
            return

        exposure = 1.0
        if CFG["use_market_filter"] and signals.market_is_healthy(spy, 200) is False:
            exposure = CFG["weak_market_exposure"]
            self.status.think(f"S&P 500 is below its 200-day average, so I'm only investing {exposure:.0%}.")

        for sym, score in top:
            self.status.think(f"{sym}: up {score:.1%} over 3 months and above its {CFG['trend_sma']}-day average.")
        picks = [s for s, _ in top]
        placed = self.rebalance({s: exposure / len(picks) for s in picks}, CFG["min_trade_dollars"])
        self.status.memory.update({"last_rebalance": tag, "picks": picks})
        self.status.set_state("trading", f"Rotated into {', '.join(picks)}. {placed} orders sent.")
        self.status.log(f"Weekly rebalance done: {', '.join(picks)}.")
