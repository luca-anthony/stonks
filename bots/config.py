"""Knobs for each bot. Change numbers here, push, and the next run uses them."""

MONTHLY = {
    "max_holdings": 10,            # how many stocks to own at once
    "congress_lookback_days": 30,  # purchases disclosed in the last 30 days
    "min_members": 1,              # ticker needs at least this many members buying
    "use_market_filter": True,     # if SPY is below its 200-day average...
    "weak_market_exposure": 0.5,   # ...only invest 50% of the account
    "min_trade_dollars": 25,       # ignore tiny rebalancing trades
}

WEEKLY = {
    "max_holdings": 5,
    "lookback_days": 63,           # about 3 months of trading days
    "trend_sma": 50,               # only buy stocks above their 50-day average
    "use_market_filter": True,
    "weak_market_exposure": 0.5,
    "min_trade_dollars": 25,
}

DAILY = {
    "opening_range_minutes": 30,   # watch the first 30 minutes to set the range
    "last_entry_minutes_before_close": 90,  # no new trades in the last 90 minutes
    "flatten_minutes_before_close": 30,     # sell everything 30 minutes before close
    "position_pct": 0.10,          # each trade uses 10% of the account
    "max_trades_per_day": 3,
    "max_stop_pct": 0.015,         # stop-loss never more than 1.5% below entry
    "reward_to_risk": 2.0,         # take profit at 2x the amount risked
    "daily_loss_limit_pct": 0.02,  # stop trading for the day after a 2% loss
}
