"""Which stocks the bots are allowed to look at. Edit these lists freely."""

# Large, heavily traded US stocks across sectors. The weekly bot (and the
# monthly bot's backup plan) picks from these.
LARGE_CAPS = [
    "AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA", "AVGO", "BRK.B", "JPM",
    "V", "MA", "UNH", "LLY", "JNJ", "XOM", "CVX", "PG", "HD", "COST",
    "WMT", "KO", "PEP", "MRK", "ABBV", "BAC", "WFC", "CRM", "ORCL", "ADBE",
    "AMD", "INTC", "QCOM", "TXN", "CSCO", "NFLX", "DIS", "MCD", "NKE", "SBUX",
    "CAT", "DE", "GE", "HON", "LMT", "RTX", "BA", "UPS", "GS", "MS",
    "PFE", "TMO", "ABT", "DHR", "LIN", "NEE", "PM", "T", "VZ", "IBM",
]

# Very liquid names for the day-trading bot (tight spreads, lots of volume).
DAY_TRADE_WATCHLIST = [
    "SPY", "QQQ", "AAPL", "MSFT", "NVDA", "AMZN", "META", "GOOGL", "TSLA", "AMD",
    "NFLX", "AVGO", "JPM", "COST", "PLTR",
]

BENCHMARK = "SPY"
