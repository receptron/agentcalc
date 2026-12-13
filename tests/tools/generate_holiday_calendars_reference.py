# /// script
# requires-python = ">=3.12"
# dependencies = ["holidays==0.110"]
# ///
"""Reference holidays for HOLIDAYS, from the holidays package 0.110.

Writes two fixtures that tests/engine/test_holidayCalendars.ts compares the engine against, every holiday
of `holidays.country_holidays(country, subdiv=..., years=year)` for each calendar code and each year
1980-2050, the name as the package gives it (its default language; two holidays on one date joined by "; "):
- tests/engine/fixtures/holiday-calendars-reference.json: JP, US and GB, as [ISO date, name] rows;
- tests/engine/fixtures/holiday-calendars-us-reference.json: every US subdivision, compactly: a table of
  names, then per code and year one string of space-separated `MMDD:index` pairs into that table.
Regenerate with:  uv run tests/tools/generate_holiday_calendars_reference.py  (then `yarn format`).
"""

import json
from pathlib import Path

import holidays

FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
OUT = FIXTURES / "holiday-calendars-reference.json"
US_OUT = FIXTURES / "holiday-calendars-us-reference.json"
FIRST_YEAR = 1980
LAST_YEAR = 2050
YEARS = range(FIRST_YEAR, LAST_YEAR + 1)
CALENDARS = {
    "JP": ("JP", None),
    "US": ("US", None),
    "GB": ("GB", None),
    "GB-ENG": ("GB", "ENG"),
    "GB-NIR": ("GB", "NIR"),
    "GB-SCT": ("GB", "SCT"),
    "GB-WLS": ("GB", "WLS"),
}


def year_holidays(country: str, subdiv: str | None, year: int) -> list[tuple[str, str]]:
    calendar = holidays.country_holidays(country, subdiv=subdiv, years=year)
    return [(day.isoformat(), name) for day, name in sorted(calendar.items())]


def write(path: Path, reference: dict) -> None:
    path.write_text(json.dumps(reference, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def header() -> dict:
    return {"source": f"holidays {holidays.__version__}", "firstYear": FIRST_YEAR, "lastYear": LAST_YEAR}


def main_calendars() -> None:
    calendars = {
        code: {str(year): [list(row) for row in year_holidays(country, subdiv, year)] for year in YEARS}
        for code, (country, subdiv) in CALENDARS.items()
    }
    write(OUT, {**header(), "calendars": calendars})


def us_subdivisions() -> None:
    subdivisions = holidays.country_holidays("US").subdivisions
    raw = {f"US-{sub}": {year: year_holidays("US", sub, year) for year in YEARS} for sub in subdivisions}
    names = sorted({name for years in raw.values() for rows in years.values() for _, name in rows})
    index = {name: at for at, name in enumerate(names)}

    def packed(rows: list[tuple[str, str]]) -> str:
        return " ".join(f"{iso[5:7]}{iso[8:10]}:{index[name]}" for iso, name in rows)

    calendars = {code: {str(year): packed(rows) for year, rows in years.items()} for code, years in raw.items()}
    write(US_OUT, {**header(), "names": names, "calendars": calendars})


if __name__ == "__main__":
    main_calendars()
    us_subdivisions()
