# /// script
# requires-python = ">=3.12"
# dependencies = ["pandas==3.1.2"]
# ///
"""DATE.RANGE arguments and expected spills from pandas 3.1.2 date_range, with seed 1737.

Writes tests/engine/fixtures/date-range-reference.json for tests/engine/test_dateRange.ts.
Dates are Excel serials, omitted arguments are empty strings, and errors are sheet error codes.
Regenerate with uv run tests/tools/generate_date_range_reference.py, then yarn format.
"""

import json
import random
from datetime import datetime, timedelta
from pathlib import Path

import pandas as pd

SEED = 1737
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "date-range-reference.json"
EPOCH = datetime(1899, 12, 30)
FIRST = datetime(1900, 3, 1)
LAST = datetime(9999, 12, 31)
SECONDS_PER_DAY = 86400
MAX_DATES = 1_000_000
ALIASES = "D B W W-MON W-TUE W-WED W-THU W-FRI W-SAT W-SUN MS ME BMS BME QS QE YS YE h min s".split()
PREFIXES = ["", "2", "3", "7", "15", "25"]
TICKS = {"s": 1, "min": 60, "h": 3600}
rng = random.Random(SEED)


def serial(stamp):
    if stamp is None:
        return ""
    # Excel inserts a fictitious leap day after February 1900.
    delta = stamp - EPOCH - timedelta(days=int(stamp < FIRST))
    return (delta.days * SECONDS_PER_DAY + delta.seconds) / SECONDS_PER_DAY


def expected(start, end, periods, freq, holidays):
    offset = freq or "D"
    if holidays:
        if not freq.endswith("B"):
            return "#VALUE!"
        offset = pd.offsets.CustomBusinessDay(n=int(freq[:-1] or 1), holidays=holidays)
    if periods is not None and (periods < 0 or periods > MAX_DATES):
        return "#NUM!"
    if offset == "D" and start is not None and end is not None and (end - start).days >= MAX_DATES:
        return "#NUM!"

    dates = pd.date_range(start, end, periods, freq=offset, unit="s")
    if dates.empty:
        return "#CALC!"
    if len(dates) > MAX_DATES or dates[0].year < 1900 or dates[-1].year > LAST.year:
        return "#NUM!"
    return [serial(date.to_pydatetime()) for date in dates]


def case(start=None, end=None, periods=None, freq="", holidays=None):
    args = [serial(start), serial(end), "" if periods is None else periods, freq,
            [serial(day) for day in holidays] if holidays else ""]
    return {"args": args, "expected": expected(start, end, periods, freq, holidays)}


def edges():
    for alias in ALIASES:
        # Use pandas to select an on-offset instant even for the weekday anchors.
        on = pd.date_range(datetime(2023, 12, 17), periods=1, freq=alias, unit="s")[0].to_pydatetime()
        off = on + timedelta(days=5 if alias == "B" else 1, hours=10, minutes=30)
        for prefix in PREFIXES:
            freq = prefix + alias
            yield case(on, periods=4, freq=freq)
            yield case(off, periods=4, freq=freq)
            yield case(end=off, periods=4, freq=freq)
            yield case(off, off + timedelta(seconds=TICKS.get(alias, SECONDS_PER_DAY) * 95), freq=freq)
        if alias not in TICKS:
            yield case(on.replace(hour=12) - timedelta(days=7), on.replace(hour=6), freq=alias)
            yield case(on.replace(hour=6) - timedelta(days=7), on.replace(hour=12), freq=alias)
    for year in (2024, 2100, 2000):
        for freq in ("ME", "BME", "MS", "BMS", "QE", "QS"):
            yield case(datetime(year, 1, 31), datetime(year, 4, 1), freq=freq)
    jan = datetime(2026, 1, 1)
    holidays = [jan, jan, datetime(2026, 1, 3), datetime(2026, 1, 9)]
    for freq in ("B", "2B", "7B"):
        yield case(jan, periods=6, freq=freq, holidays=holidays)
        yield case(end=holidays[-1], periods=6, freq=freq, holidays=holidays)
        yield case(jan, datetime(2026, 1, 31), freq=freq, holidays=holidays)
    yield case(jan, periods=3, freq="D", holidays=holidays)
    yield case(jan, periods=0)
    yield case(end=jan, periods=0)
    yield case(jan, FIRST)
    yield case(FIRST, periods=6)
    yield case(FIRST, LAST)
    yield case(jan, periods=MAX_DATES + 1, freq="s")
    yield case(LAST, periods=2, freq="s")
    yield case(LAST.replace(hour=23, minute=59, second=59), periods=2, freq="s")
    yield case(LAST, periods=2, freq="D")
    yield case(LAST, periods=2, freq="YE")
    yield case(end=LAST, periods=8, freq="BME")


def random_case():
    alias = rng.choice(ALIASES)
    freq = rng.choice(PREFIXES) + alias
    # Sample common sheet dates as often as the entire supported calendar.
    limit = rng.choice([datetime(2200, 12, 31), LAST])
    base = FIRST + timedelta(days=rng.randint(0, (limit - FIRST).days))
    start = base + timedelta(seconds=rng.choice([0, rng.randrange(SECONDS_PER_DAY)]))
    span = timedelta(seconds=rng.randint(1, 240) * TICKS.get(alias, SECONDS_PER_DAY))
    end = start + min(span, datetime.max.replace(microsecond=0) - start)
    holidays = [base, base + timedelta(days=min(4, (LAST - base).days))] if alias == "B" and rng.choice([True, False]) else None
    periods = rng.randint(1, 12)
    pair = rng.choice([(start, end, None), (start, None, periods), (None, end, periods)])
    return case(*pair, freq, holidays)


if __name__ == "__main__":
    cases = [*edges(), *(random_case() for _ in range(400))]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}, indent=2) + "\n")
