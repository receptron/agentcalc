# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5"]
# ///
"""Reference values for ISO.TODATE and TZ.CONVERT.

Writes tests/engine/fixtures/time-zone-reference.json, which tests/engine/test_timeZoneReference.ts
compares the engine against:
- "timestamps": ISO 8601 text and its instant from pandas.to_datetime(utc=True), as a date serial.
- "conversions": a wall time in one zone and the wall time in another. A wall time is placed in
  its zone by Python's zoneinfo with fold=0 (PEP 495): a skipped time moves forward by the gap and
  a repeated one is its first instant, as JavaScript's Temporal "compatible" does. pandas'
  tz_localize(nonexistent="shift_forward") instead lands on the gap's end, so it is used here
  only to cross-check every case outside a gap. Wall times are drawn across 2000-2030 and around
  each zone's clock changes in 2023-2025, so gaps and overlaps are covered.
The draw is seeded, so the values regenerate exactly (run `yarn format` afterwards). Results depend
on the tz database: Python's and the JavaScript runtime's must agree on these years.
Regenerate with:  uv run tests/tools/generate_time_zone_reference.py
"""

import json
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

SEED = 1097
OUT = Path(__file__).resolve().parent.parent / "engine" / "fixtures" / "time-zone-reference.json"
SERIAL_ORIGIN = datetime(1899, 12, 30)
ZONES = [
    "UTC",
    "America/New_York",
    "America/Los_Angeles",
    "America/St_Johns",
    "America/Sao_Paulo",
    "Europe/London",
    "Europe/Berlin",
    "Asia/Tokyo",
    "Asia/Kolkata",
    "Australia/Sydney",
    "Australia/Lord_Howe",
    "Pacific/Chatham",
]
FIRST = datetime(2000, 1, 1)
LAST = datetime(2030, 12, 31)
RANDOM_WALLS = 150
# The clock changes walked around, a few years' worth per zone.
TRANSITIONS_FROM = datetime(2023, 1, 1)
TRANSITIONS_TO = datetime(2025, 12, 31)
STEP = timedelta(minutes=15)
TIMESTAMPS = [
    "2024-03-10T12:00:00Z",
    "2024-03-10T21:00:00+09:00",
    "2024-03-10T08:00:00-04:00",
    "2024-01-10T12:00:00",
    "2024-01-10 12:00",
    "2024-01-10",
    "2023-12-31T23:59:59.999Z",
    "2024-02-29T00:00:00+05:30",
    "1999-12-31T22:00:00-0330",
    "2030-06-15T06:45:30.25+14:00",
    "2000-01-01T00:00:00-12:00",
]


def serial(naive):
    return (naive - SERIAL_ORIGIN) / timedelta(days=1)


def wall_in(naive, zone):
    """The UTC instant of a wall time in a zone, fold=0."""
    return naive.replace(tzinfo=ZoneInfo(zone), fold=0).astimezone(timezone.utc)


def is_skipped(naive, zone):
    return wall_in(naive, zone).astimezone(ZoneInfo(zone)).replace(tzinfo=None) != naive


def transitions(zone):
    """Wall times one step either side of each offset change, plus the half-step inside it."""
    info = ZoneInfo(zone)
    instant = TRANSITIONS_FROM.replace(tzinfo=timezone.utc)
    while instant < TRANSITIONS_TO.replace(tzinfo=timezone.utc):
        later = instant + timedelta(hours=6)
        if instant.astimezone(info).utcoffset() != later.astimezone(info).utcoffset():
            wall = later.astimezone(info).replace(tzinfo=None, minute=0, second=0)
            yield from (wall - timedelta(hours=1) + STEP * k for k in range(0, 12))
        instant = later


def pandas_check(naive, source, target, expected):
    if is_skipped(naive, source):
        return
    stamp = pd.Timestamp(naive).tz_localize(source, ambiguous=True).tz_convert(target).tz_localize(None)
    assert stamp.to_pydatetime() == expected, (naive, source, target, stamp, expected)


def conversion(naive, source, target):
    converted = wall_in(naive, source).astimezone(ZoneInfo(target)).replace(tzinfo=None)
    pandas_check(naive, source, target, converted)
    return {"wall": serial(naive), "from": source, "to": target, "converted": serial(converted)}


def walls(rng):
    span = int((LAST - FIRST).total_seconds())
    for _ in range(RANDOM_WALLS):
        yield rng.choice(ZONES), FIRST + timedelta(seconds=rng.randrange(span))
    for zone in ZONES:
        for wall in transitions(zone):
            yield zone, wall


def main():
    rng = random.Random(SEED)
    stamps = [{"text": text, "serial": serial(pd.to_datetime(text, utc=True).tz_localize(None).to_pydatetime())} for text in TIMESTAMPS]
    conversions = [conversion(wall, zone, rng.choice(ZONES)) for zone, wall in walls(rng)]
    conversions += [conversion(wall, rng.choice(ZONES), zone) for zone, wall in walls(rng)]
    OUT.write_text(json.dumps({"timestamps": stamps, "cases": conversions}, indent=2) + "\n")


if __name__ == "__main__":
    main()
