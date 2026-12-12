import os
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest import mock

TMP = tempfile.mkdtemp()
os.environ["STONKS_DATA_DIR"] = TMP

from bots.core import congress, signals, status  # noqa: E402
from bots.core.universe import DAY_TRADE_WATCHLIST, LARGE_CAPS  # noqa: E402
from bots.strategies.daily import DailyBot  # noqa: E402
from bots.strategies.monthly import MonthlyBot  # noqa: E402
from bots.strategies.weekly import WeeklyBot  # noqa: E402

from .fake_broker import FakeAlpaca, daily_series  # noqa: E402

status.DATA_DIR = __import__("pathlib").Path(TMP)
OPEN_CLOCK = {"is_open": True, "timestamp": "2026-03-10T15:00:00Z",
              "next_open": "2026-03-11T13:30:00Z", "next_close": "2026-03-10T20:00:00Z"}


def fresh_status(bot_cls):
    path = status.DATA_DIR / f"{bot_cls.key}.json"
    if path.exists():
        path.unlink()
    return status.Status(bot_cls.key, bot_cls.name, bot_cls.description, bot_cls.schedule)


def clock_at(et_hour, et_minute):
    # March 10 2026 is during daylight time: ET = UTC-4, close 20:00 UTC
    ts = datetime(2026, 3, 10, et_hour + 4, et_minute, tzinfo=timezone.utc)
    return dict(OPEN_CLOCK, timestamp=ts.isoformat())


def intraday(high, low, n=12):
    base = datetime(2026, 3, 10, 13, 30, tzinfo=timezone.utc)
    return [{"t": (base + timedelta(minutes=5 * i)).isoformat(), "o": low, "h": high, "l": low, "c": low, "v": 1}
            for i in range(n)]


class SignalTests(unittest.TestCase):
    def test_momentum_prefers_rising_stocks_above_trend(self):
        daily = {"UP": daily_series(50, 0.5), "FLAT": daily_series(50, 0.0), "DOWN": daily_series(200, -0.5)}
        ranked = signals.momentum_ranking(daily, 63, 0, 50)
        self.assertEqual([s for s, _ in ranked], ["UP"])

    def test_market_filter(self):
        self.assertTrue(signals.market_is_healthy(daily_series(100, 0.3)))
        self.assertFalse(signals.market_is_healthy(daily_series(300, -0.3)))
        self.assertIsNone(signals.market_is_healthy(daily_series(100, 0.3, n=50)))


class CongressTests(unittest.TestCase):
    def test_groups_recent_purchases_and_ignores_sales_and_old(self):
        rows = [
            {"Representative": "A", "Ticker": "NVDA", "Transaction": "Purchase", "ReportDate": "2026-03-01"},
            {"Representative": "B", "Ticker": "NVDA", "Transaction": "Purchase", "ReportDate": "2026-03-05"},
            {"Representative": "A", "Ticker": "MSFT", "Transaction": "Purchase", "ReportDate": "2026-03-02"},
            {"Representative": "C", "Ticker": "AAPL", "Transaction": "Sale (Full)", "ReportDate": "2026-03-02"},
            {"Representative": "D", "Ticker": "XOM", "Transaction": "Purchase", "ReportDate": "2025-12-01"},
            {"Representative": "E", "Ticker": "US TREASURY", "Transaction": "Purchase", "ReportDate": "2026-03-03"},
        ]
        out = congress.summarize_purchases(rows, 30, today=date(2026, 3, 10))
        self.assertEqual([r["ticker"] for r in out], ["NVDA", "MSFT"])
        self.assertEqual(out[0]["members"], 2)

    def test_no_key_means_no_data(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertIsNone(congress.recent_purchases())


class WeeklyTests(unittest.TestCase):
    def make_broker(self):
        daily = {s: daily_series(50, 0.01 * (i + 1)) for i, s in enumerate(LARGE_CAPS)}
        daily["SPY"] = daily_series(400, 0.5)
        prices = {s: bars[-1]["c"] for s, bars in daily.items()}
        return FakeAlpaca(prices=prices, daily=daily, clock=OPEN_CLOCK)

    def test_buys_top_five_then_waits_until_next_week(self):
        broker = self.make_broker()
        bot = WeeklyBot(client=broker, status=fresh_status(WeeklyBot))
        self.assertEqual(bot.run(), 0)
        self.assertEqual(sorted(broker.holdings), sorted(LARGE_CAPS[-5:]))
        self.assertLess(broker.cash, 5_000)  # nearly fully invested
        self.assertGreater(broker.cash, 0)   # never borrows
        orders = len(broker.order_log)
        bot2 = WeeklyBot(client=broker)  # loads saved status
        bot2.run()
        self.assertEqual(len(broker.order_log), orders)
        self.assertEqual(bot2.status.data["state"], "holding")

    def test_sells_stocks_that_drop_out(self):
        broker = self.make_broker()
        broker.holdings = {"KO": 10.0}
        broker.avg = {"KO": broker.prices["KO"]}
        WeeklyBot(client=broker, status=fresh_status(WeeklyBot)).run()
        self.assertNotIn("KO", broker.holdings)


class MonthlyTests(unittest.TestCase):
    def test_uses_congress_picks_when_available(self):
        daily = {"SPY": daily_series(300, -0.3)}  # weak market -> half invested
        broker = FakeAlpaca(prices={"NVDA": 100.0, "MSFT": 400.0, "SPY": 210.0}, daily=daily, clock=OPEN_CLOCK)
        picks = [{"ticker": "NVDA", "members": 3, "filings": 4, "latest_report": "2026-03-01"},
                 {"ticker": "MSFT", "members": 1, "filings": 1, "latest_report": "2026-03-02"},
                 {"ticker": "ZZZZ", "members": 1, "filings": 1, "latest_report": "2026-03-02"}]
        with mock.patch.object(congress, "recent_purchases", return_value=picks):
            bot = MonthlyBot(client=broker, status=fresh_status(MonthlyBot))
            self.assertEqual(bot.run(), 0)
        self.assertEqual(sorted(broker.holdings), ["MSFT", "NVDA"])
        invested = broker.equity() - broker.cash
        self.assertAlmostEqual(invested / broker.equity(), 0.5, places=2)
        self.assertEqual(bot.status.memory["source"], "Congress purchases")

    def test_falls_back_to_momentum_without_key(self):
        daily = {s: daily_series(50, 0.01 * (i + 1)) for i, s in enumerate(LARGE_CAPS)}
        daily["SPY"] = daily_series(300, 0.3)
        prices = {s: b[-1]["c"] for s, b in daily.items()}
        broker = FakeAlpaca(prices=prices, daily=daily, clock=OPEN_CLOCK)
        with mock.patch.object(congress, "recent_purchases", return_value=None):
            bot = MonthlyBot(client=broker, status=fresh_status(MonthlyBot))
            bot.run()
        self.assertEqual(len(broker.holdings), 10)
        self.assertEqual(bot.status.memory["source"], "momentum backup")


class DailyTests(unittest.TestCase):
    def broker(self, clock, price_bump=1.005, last_equity=None):
        intra = {s: intraday(100.0, 98.0) for s in DAY_TRADE_WATCHLIST + ["SPY"]}
        prices = {s: 99.0 for s in DAY_TRADE_WATCHLIST + ["SPY"]}
        prices["NVDA"] = 100.0 * price_bump  # only NVDA breaks out
        return FakeAlpaca(prices=prices, intraday=intra, clock=clock, last_equity=last_equity)

    def test_waits_during_opening_range(self):
        b = self.broker(clock_at(9, 45))
        bot = DailyBot(client=b, status=fresh_status(DailyBot))
        bot.run()
        self.assertEqual(b.order_log, [])
        self.assertEqual(bot.status.data["state"], "waiting")

    def test_buys_breakout_with_bracket(self):
        b = self.broker(clock_at(10, 30))
        bot = DailyBot(client=b, status=fresh_status(DailyBot))
        bot.run()
        self.assertEqual(len(b.order_log), 1)
        order = b.order_log[0]
        self.assertEqual(order["symbol"], "NVDA")
        self.assertEqual(order["order_class"], "bracket")
        self.assertLess(order["stop_loss"], 100.5)
        self.assertGreater(order["take_profit"], 100.5)
        self.assertEqual(order["qty"], 99)  # 10% of $100k at $100.50
        # Next run: doesn't buy NVDA again
        DailyBot(client=b).run()
        self.assertEqual(len(b.order_log), 1)

    def test_ignores_breakout_that_ran_too_far(self):
        b = self.broker(clock_at(10, 30), price_bump=1.03)
        DailyBot(client=b, status=fresh_status(DailyBot)).run()
        self.assertEqual(b.order_log, [])

    def test_flattens_before_close(self):
        b = self.broker(clock_at(15, 40))
        b.holdings = {"NVDA": 10}
        b.avg = {"NVDA": 100.0}
        bot = DailyBot(client=b, status=fresh_status(DailyBot))
        bot.run()
        self.assertEqual(b.holdings, {})
        self.assertEqual(b.closed_all, 1)

    def test_loss_limit_stops_trading(self):
        b = self.broker(clock_at(11, 0), last_equity=110_000)
        bot = DailyBot(client=b, status=fresh_status(DailyBot))
        bot.run()
        self.assertEqual(bot.status.data["state"], "stopped")
        self.assertEqual(b.order_log, [])


class StatusTests(unittest.TestCase):
    def test_closed_market_status(self):
        b = FakeAlpaca(prices={"SPY": 500.0}, clock={"is_open": False, "timestamp": "2026-03-07T15:00:00Z",
                                                      "next_open": "2026-03-09T13:30:00Z",
                                                      "next_close": "2026-03-09T20:00:00Z"})
        bot = DailyBot(client=b, status=fresh_status(DailyBot))
        bot.run()
        self.assertEqual(bot.status.data["state"], "market_closed")
        self.assertIn("Mon Mar 09", bot.status.data["summary"])
        self.assertEqual(bot.status.data["benchmark"]["price"], 500.0)
        self.assertEqual(len(bot.status.data["equity_history"]), 1)


if __name__ == "__main__":
    unittest.main()
