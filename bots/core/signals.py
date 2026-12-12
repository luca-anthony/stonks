"""Simple, testable math used by the strategies. No broker calls in here."""

from __future__ import annotations

from datetime import datetime


def closes(bars: list[dict]) -> list[float]:
    return [float(b["c"]) for b in bars if b.get("c") is not None]


def sma(values: list[float], n: int) -> float | None:
    if len(values) < n:
        return None
    return sum(values[-n:]) / n


def pct_return(values: list[float], lookback: int, skip: int = 0) -> float | None:
    """Return over `lookback` bars, ignoring the most recent `skip` bars."""
    if len(values) < lookback + skip + 1:
        return None
    end = values[-1 - skip]
    start = values[-1 - skip - lookback]
    if start <= 0:
        return None
    return end / start - 1


def momentum_ranking(daily: dict[str, list[dict]], lookback: int, skip: int, trend_sma: int) -> list[tuple[str, float]]:
    """Rank symbols by past return, keeping only ones trading above their moving average."""
    scores: list[tuple[str, float]] = []
    for sym, bars in daily.items():
        c = closes(bars)
        r = pct_return(c, lookback, skip)
        avg = sma(c, trend_sma)
        if r is None or avg is None:
            continue
        if c[-1] > avg:
            scores.append((sym, r))
    scores.sort(key=lambda x: x[1], reverse=True)
    return scores


def market_is_healthy(spy_bars: list[dict], n: int = 200) -> bool | None:
    """True if SPY is above its n-day average. None if there isn't enough data."""
    c = closes(spy_bars)
    avg = sma(c, n)
    if avg is None:
        return None
    return c[-1] > avg


def opening_range(intraday: list[dict], range_end: datetime, min_bars: int = 3) -> tuple[float, float] | None:
    """High and low of all bars that started before `range_end` (bars from today's open)."""
    first = [b for b in intraday if datetime.fromisoformat(b["t"].replace("Z", "+00:00")) < range_end]
    if len(first) < min_bars:
        return None
    return max(float(b["h"]) for b in first), min(float(b["l"]) for b in first)
