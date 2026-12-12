"""Daily bot: opening-range breakout day trading. Never holds overnight.

Every 15 minutes during market hours:
  1. First 30 minutes: just watch, recording each stock's high and low.
  2. After that: buy a stock that breaks above its opening-range high, with a
     bracket order (a stop-loss and a take-profit live at the broker, so they
     work even between runs).
  3. 30 minutes before the close: sell everything.
A daily loss limit stops all trading for the rest of the day.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta

from ..config import DAILY as CFG
from ..core import signals
from ..core.bot import NY, Bot, parse_time
from ..core.universe import BENCHMARK, DAY_TRADE_WATCHLIST


class DailyBot(Bot):
    key = "daily"
    name = "Daily Bot"
    description = "Day trades opening-range breakouts in very liquid stocks. Sells everything before the close."
    schedule = "Every 15 minutes while the market is open"

    def trade(self, clock: dict) -> None:
        now = parse_time(clock["timestamp"]).astimezone(NY)
        close = parse_time(clock["next_close"]).astimezone(NY)
        open_ = close.replace(hour=9, minute=30, second=0, microsecond=0)
        mins_to_close = (close - now).total_seconds() / 60
        mins_since_open = (now - open_).total_seconds() / 60

        mem = self.status.memory
        today = now.date().isoformat()
        if mem.get("day") != today:
            mem.clear()
            mem.update({"day": today, "trades": 0, "symbols": [], "stopped": False})

        account = self.client.account()
        equity = float(account["equity"])
        start_equity = float(account.get("last_equity") or equity)
        positions = self.client.positions()

        # 1) Daily loss limit
        if equity <= start_equity * (1 - CFG["daily_loss_limit_pct"]) and not mem["stopped"]:
            self.client.close_all()
            mem["stopped"] = True
            self.status.log(f"Down {1 - equity / start_equity:.1%} today. Hit the loss limit, sold everything.", "warn")
        if mem["stopped"]:
            self.status.set_state("stopped", "Hit today's loss limit. Done trading until tomorrow.")
            return

        # 2) Flatten before the close
        if mins_to_close <= CFG["flatten_minutes_before_close"]:
            if positions:
                self.client.close_all()
                self.status.log(f"Closing time: sold {len(positions)} position(s) so nothing is held overnight.")
                self.status.data["stats"]["orders_placed"] += len(positions)
            self.status.set_state("waiting", "Flat for the day. Back tomorrow at the open.")
            return

        # 3) Opening range still forming
        if mins_since_open < CFG["opening_range_minutes"]:
            self.status.set_state("waiting", "Watching the first 30 minutes to set today's ranges.")
            self.status.think("Too early to trade: the opening range isn't set yet.")
            return

        held = {p["symbol"] for p in positions}
        if mins_to_close <= CFG["last_entry_minutes_before_close"]:
            self.status.set_state("holding" if held else "waiting",
                                  f"No new trades this late. Holding: {', '.join(sorted(held)) or 'nothing'}.")
            return

        slots = CFG["max_trades_per_day"] - mem["trades"]
        if slots <= 0:
            self.status.set_state("holding" if held else "waiting",
                                  f"Used all {CFG['max_trades_per_day']} trades for today.")
            return

        self.look_for_breakouts(open_, equity, held, slots)

    def look_for_breakouts(self, open_: datetime, equity: float, held: set, slots: int) -> None:
        mem = self.status.memory
        range_end = open_ + timedelta(minutes=CFG["opening_range_minutes"])
        symbols = sorted(set(DAY_TRADE_WATCHLIST) | {BENCHMARK})
        bars = self.client.bars(symbols, "5Min", open_.isoformat())
        prices = self.client.latest_prices(symbols)

        spy_range = signals.opening_range(bars.get(BENCHMARK, []), range_end)
        spy_price = prices.get(BENCHMARK)
        if spy_range and spy_price and spy_price < spy_range[1]:
            self.status.set_state("waiting", "S&P 500 broke below its opening range. Sitting out new trades.")
            self.status.think(f"SPY ${spy_price:.2f} is under its morning low ${spy_range[1]:.2f}: market looks weak.")
            return

        candidates = []
        for sym in DAY_TRADE_WATCHLIST:
            if sym in held or sym in mem["symbols"]:
                continue
            rng = signals.opening_range(bars.get(sym, []), range_end)
            price = prices.get(sym)
            if not rng or not price:
                continue
            high, low = rng
            if price > high and price < high * 1.01:  # broke out, but not already run too far
                candidates.append((price / high - 1, sym, price, high, low))
        candidates.sort(reverse=True)

        if not candidates:
            self.status.set_state("holding" if held else "waiting",
                                  f"No breakouts right now. Holding: {', '.join(sorted(held)) or 'nothing'}.")
            self.status.think(f"Checked {len(DAY_TRADE_WATCHLIST)} stocks; none are above their opening-range high.")
            return

        bought = []
        for _, sym, price, high, low in candidates[:slots]:
            stop = max(low, price * (1 - CFG["max_stop_pct"]))
            risk = price - stop
            if risk <= 0.01:
                continue
            target = price + CFG["reward_to_risk"] * risk
            qty = math.floor(equity * CFG["position_pct"] / price)
            if qty < 1:
                continue
            self.client.bracket_buy(self.key, sym, qty, take_profit=target, stop_loss=stop)
            mem["trades"] += 1
            mem["symbols"].append(sym)
            self.status.data["stats"]["orders_placed"] += 1
            bought.append(sym)
            self.status.log(
                f"Bought {qty} {sym} at ~${price:.2f} (broke above ${high:.2f}). "
                f"Stop ${stop:.2f}, target ${target:.2f}."
            )
            self.status.think(f"{sym} broke out above its opening high of ${high:.2f}.")
        if bought:
            self.status.set_state("trading", f"Entered {', '.join(bought)} on breakouts.")
        else:
            self.status.set_state("holding" if held else "waiting", "Breakouts found, but none fit the risk rules.")
