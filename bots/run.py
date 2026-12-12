"""Run one bot:  python -m bots.run monthly | weekly | daily"""

from __future__ import annotations

import os
import sys
from pathlib import Path

from .strategies.daily import DailyBot
from .strategies.monthly import MonthlyBot
from .strategies.weekly import WeeklyBot


def load_dotenv() -> None:
    """For running on your own computer: read keys from a .env file if there is one."""
    env = Path(__file__).resolve().parents[1] / ".env"
    if not env.exists():
        return
    for line in env.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            if value.strip() and key.strip() not in os.environ:
                os.environ[key.strip()] = value.strip().strip("'\"")


BOTS = {"monthly": MonthlyBot, "weekly": WeeklyBot, "daily": DailyBot}


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[1] not in BOTS:
        print(f"usage: python -m bots.run [{'|'.join(BOTS)}]")
        return 2
    load_dotenv()
    return BOTS[argv[1]]().run()


if __name__ == "__main__":
    sys.exit(main(sys.argv))
