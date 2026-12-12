"""Status file each bot writes after every run. The website reads these files.

data/<bot>.json holds what the bot is doing, its account, positions, recent
orders, an activity log and an equity history for the charts.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DATA_DIR = Path(os.getenv("STONKS_DATA_DIR", Path(__file__).resolve().parents[2] / "data"))

MAX_LOG = 200
MAX_HISTORY = 3000
MAX_ORDERS = 60


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


class Status:
    def __init__(self, bot: str, name: str, description: str, schedule: str):
        self.path = DATA_DIR / f"{bot}.json"
        self.data: dict[str, Any] = self._load()
        self.data.update({"bot": bot, "name": name, "description": description, "schedule": schedule})
        self.data.setdefault("log", [])
        self.data.setdefault("equity_history", [])
        self.data.setdefault("benchmark", {})
        self.data.setdefault("stats", {"runs": 0, "orders_placed": 0})
        self.data.setdefault("memory", {})  # small scratch space the strategies use between runs
        self.data["thinking"] = []

    def _load(self) -> dict:
        try:
            return json.loads(self.path.read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return {}

    # ---------- what the website shows ----------
    @property
    def memory(self) -> dict:
        return self.data["memory"]

    def log(self, msg: str, level: str = "info") -> None:
        print(f"[{level}] {msg}")
        self.data["log"].insert(0, {"t": now_iso(), "level": level, "msg": msg})
        del self.data["log"][MAX_LOG:]

    def think(self, msg: str) -> None:
        """Plain-language reasoning for the 'what it's doing' panel (replaced every run)."""
        print(f"[think] {msg}")
        self.data["thinking"].append(msg)

    def set_state(self, state: str, summary: str) -> None:
        """state: trading | holding | waiting | market_closed | stopped | error | not_configured"""
        self.data["state"] = state
        self.data["summary"] = summary

    def record_account(self, account: dict, positions: list[dict], prices: dict[str, float] | None = None) -> None:
        equity = float(account.get("equity") or 0)
        last_equity = float(account.get("last_equity") or equity or 0)
        self.data["account"] = {
            "equity": equity,
            "cash": float(account.get("cash") or 0),
            "buying_power": float(account.get("buying_power") or 0),
            "day_change": equity - last_equity,
            "day_change_pct": ((equity / last_equity) - 1) * 100 if last_equity else 0,
        }
        self.data["positions"] = [
            {
                "symbol": p["symbol"],
                "qty": float(p.get("qty") or 0),
                "avg_entry": float(p.get("avg_entry_price") or 0),
                "price": float(p.get("current_price") or 0),
                "market_value": float(p.get("market_value") or 0),
                "unrealized_pl": float(p.get("unrealized_pl") or 0),
                "unrealized_plpc": float(p.get("unrealized_plpc") or 0) * 100,
            }
            for p in positions
        ]
        start = self.data.setdefault("start_equity", equity)
        self.data["stats"]["total_return_pct"] = ((equity / start) - 1) * 100 if start else 0
        hist = self.data["equity_history"]
        hist.append({"t": now_iso(), "equity": round(equity, 2)})
        del hist[:-MAX_HISTORY]

    def record_benchmark(self, spy_price: float | None) -> None:
        if not spy_price:
            return
        bench = self.data["benchmark"]
        bench.setdefault("symbol", "SPY")
        bench.setdefault("start_price", spy_price)
        bench["price"] = spy_price
        bench["return_pct"] = ((spy_price / bench["start_price"]) - 1) * 100
        hist = bench.setdefault("history", [])
        hist.append({"t": now_iso(), "price": round(spy_price, 2)})
        del hist[:-MAX_HISTORY]

    def record_orders(self, orders: list[dict], bot: str) -> None:
        mine = [o for o in orders if str(o.get("client_order_id", "")).startswith(f"{bot}-")]
        self.data["recent_orders"] = [
            {
                "t": o.get("submitted_at"),
                "symbol": o.get("symbol"),
                "side": o.get("side"),
                "qty": o.get("qty") or o.get("filled_qty"),
                "notional": o.get("notional"),
                "status": o.get("status"),
                "filled_price": o.get("filled_avg_price"),
                "type": o.get("order_class") or o.get("type"),
            }
            for o in mine[:MAX_ORDERS]
        ]

    def save(self, mode: str) -> None:
        self.data["mode"] = mode
        self.data["last_run"] = now_iso()
        self.data["stats"]["runs"] += 1
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, indent=1, default=str))
        tmp.replace(self.path)
