"""Congressional trade disclosures (STOCK Act filings).

Uses Quiver Quantitative's API when QUIVER_API_KEY is set (Hobbyist plan or
above). Without a key, `recent_purchases` returns None and the monthly bot
uses its backup strategy instead.

Remember: members have up to 45 days to disclose a trade, so this data is
always late. The bot works from the date a trade became public (ReportDate),
not the date it happened.
"""

from __future__ import annotations

import os
from collections import defaultdict
from datetime import date, datetime, timedelta

import requests

QUIVER_URL = "https://api.quiverquant.com/beta/live/congresstrading"


def _get(row: dict, *names: str):
    lower = {k.lower(): v for k, v in row.items()}
    for n in names:
        if n.lower() in lower and lower[n.lower()] not in (None, ""):
            return lower[n.lower()]
    return None


def _parse_date(value) -> date | None:
    if not value:
        return None
    text = str(value)[:10]
    try:
        return datetime.strptime(text, "%Y-%m-%d").date()
    except ValueError:
        return None


def fetch_quiver(api_key: str) -> list[dict]:
    resp = requests.get(
        QUIVER_URL,
        headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
        timeout=60,
    )
    resp.raise_for_status()
    return resp.json()


def summarize_purchases(rows: list[dict], days: int, today: date | None = None) -> list[dict]:
    """Group disclosed stock purchases from the last `days` days by ticker.

    Returns [{ticker, members, filings, latest_report}] sorted by how many
    different members bought, then by number of filings.
    """
    today = today or date.today()
    cutoff = today - timedelta(days=days)
    members: dict[str, set] = defaultdict(set)
    filings: dict[str, int] = defaultdict(int)
    latest: dict[str, date] = {}
    for row in rows:
        ticker = _get(row, "Ticker", "ticker", "symbol")
        kind = str(_get(row, "Transaction", "type", "transaction_type") or "").lower()
        reported = _parse_date(_get(row, "ReportDate", "report_date", "disclosure_date", "filed"))
        who = _get(row, "Representative", "Name", "politician", "member") or "unknown"
        if not ticker or "purchase" not in kind and kind != "buy":
            continue
        if reported is None or reported < cutoff or reported > today:
            continue
        ticker = str(ticker).upper().strip().replace("/", ".")
        if not ticker.replace(".", "").isalpha() or len(ticker) > 6:
            continue  # skips bonds, options and other odd entries
        members[ticker].add(who)
        filings[ticker] += 1
        latest[ticker] = max(latest.get(ticker, reported), reported)
    out = [
        {"ticker": t, "members": len(members[t]), "filings": filings[t], "latest_report": latest[t].isoformat()}
        for t in members
    ]
    out.sort(key=lambda r: (r["members"], r["filings"], r["latest_report"]), reverse=True)
    return out


def recent_purchases(days: int = 30) -> list[dict] | None:
    key = os.getenv("QUIVER_API_KEY")
    if not key:
        return None
    return summarize_purchases(fetch_quiver(key), days)
