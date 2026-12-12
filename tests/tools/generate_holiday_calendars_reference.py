# /// script
# requires-python = ">=3.12"
# dependencies = ["holidays==0.110"]
# ///
"""Reference holidays for HOLIDAYS, from the holidays package 0.110.

Writes tests/engine/fixtures/holiday-calendars-reference.json, which tests/engine/test_holidayCalendars.ts
compares the engine against: for each calendar code HOLIDAYS accepts and each supported year, every
holiday of `holidays.country_holidays(country, subdiv=..., years=year)` as [ISO date, name], sorted by
date, the name as the package gives it (its default language; two holidays on one date joined by "; ").
Regenerate with:  uv run tests/tools/generate_holiday_calendars_reference.py  (then `yarn format`).
"""

import json
from pathlib import Path

import holidays

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "holiday-calendars-reference.json"
FIRST_YEAR = 1980
LAST_YEAR = 2050
CALENDARS = {
    "JP": ("JP", None),
    "US": ("US", None),
    "GB": ("GB", None),
    "GB-ENG": ("GB", "ENG"),
    "GB-NIR": ("GB", "NIR"),
    "GB-SCT": ("GB", "SCT"),
    "GB-WLS": ("GB", "WLS"),
}


def year_rows(country: str, subdiv: str | None, year: int) -> list[list[str]]:
    calendar = holidays.country_holidays(country, subdiv=subdiv, years=year)
    return [[day.isoformat(), name] for day, name in sorted(calendar.items())]


def main() -> None:
    calendars = {
        code: {str(year): year_rows(country, subdiv, year) for year in range(FIRST_YEAR, LAST_YEAR + 1)}
        for code, (country, subdiv) in CALENDARS.items()
    }
    reference = {
        "source": f"holidays {holidays.__version__}",
        "firstYear": FIRST_YEAR,
        "lastYear": LAST_YEAR,
        "calendars": calendars,
    }
    OUT.write_text(json.dumps(reference, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
