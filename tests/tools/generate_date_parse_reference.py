# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5"]
# ///
"""Reference values for DATEPARSE.

Writes tests/engine/fixtures/date-parse-reference.json, which tests/engine/test_dateParseReference.ts
compares the engine against. Each case is an Excel format code, the strptime format it stands for,
a text, and what datetime.strptime reads (null when it raises), as a date serial. Formats are drawn
from date parts in each order with assorted separators, names, two- and four-digit years, weekday
names and times; texts are rendered from random moments (padded or not, names in any case, spaces
doubled) and then, for half of them, broken (a character dropped, added or changed, a field out of
range), so refusals are covered as well as readings.

Two rules differ from Python on purpose and are applied to its answer here:
- a two-digit year is read with Excel's window (00-29 the 2000s, 30-99 the 1900s), not Python's 69;
- a format without a date part answers the time of day alone, not a time on 1900-01-01;
- a year before 1900 is refused, as Excel's calendar starts there (after the pandas check).
Every case whose year pandas can hold (through 2262) is also read with
pandas.to_datetime(format=..., errors="coerce") and must agree with strptime; the run fails if not.
A fraction of seven or more digits is left out of that check: pandas reads %f to the nanosecond.
The draw is seeded, so the values regenerate exactly (run `yarn format` afterwards).
Regenerate with:  uv run tests/tools/generate_date_parse_reference.py
"""

import json
import random
import re
from datetime import date, datetime
from pathlib import Path

import pandas as pd

SEED = 1233
CASES = 3000
OUT = Path(__file__).resolve().parent.parent / "engine" / "fixtures" / "date-parse-reference.json"
PANDAS_LAST_YEAR = 2262
EXCEL_EPOCH = date(1899, 12, 30)
FIRST_REAL_DAY = date(1900, 3, 1)
SECONDS_PER_DAY = 86400

YEARS = [("yyyy", "%Y"), ("yy", "%y")]
MONTHS = [("mm", "%m"), ("m", "%m"), ("mmm", "%b"), ("mmmm", "%B")]
DAYS = [("dd", "%d"), ("d", "%d")]
SEPARATORS = [".", "/", "-", " ", "", ", ", " / "]
ORDERS = ["dmy", "mdy", "ymd", "my"]
WEEKDAYS = [None, ("dddd, ", "%A, "), ("ddd ", "%a ")]
TIMES = [
    None,
    (" hh:mm", " %H:%M"),
    (" hh:mm:ss", " %H:%M:%S"),
    (" h:mm AM/PM", " %I:%M %p"),
    ("Thh:mm:ss", "T%H:%M:%S"),
    (" hh:mm:ss.000", " %H:%M:%S.%f"),
]
TIME_ONLY = [("hh:mm", "%H:%M"), ("h:mm:ss AM/PM", "%I:%M:%S %p"), ("hh:mm:ss.00", "%H:%M:%S.%f")]


def draw_format(rng):
    """An (Excel code, strptime format) pair."""
    if rng.random() < 0.1:
        return rng.choice(TIME_ONLY)
    parts = {"d": rng.choice(DAYS), "m": rng.choice(MONTHS), "y": rng.choice(YEARS)}
    sep = rng.choice(SEPARATORS)
    order = rng.choice(ORDERS)
    excel = sep.join(parts[p][0] for p in order)
    python = sep.join(parts[p][1] for p in order)
    weekday = rng.choice(WEEKDAYS) if "d" in order else None
    time = rng.choice(TIMES)
    if weekday:
        excel, python = weekday[0] + excel, weekday[1] + python
    if time:
        excel, python = excel + time[0], python + time[1]
    return excel, python


def number(rng, value, width):
    text = str(value)
    return text.zfill(width) if rng.random() < 0.7 else text


def any_case(rng, text):
    return rng.choice([text, text.upper(), text.lower()])


def render(rng, python, moment):
    """`moment` written in `python`'s directives, numbers padded or not and names in any case."""
    fields = {
        "%Y": lambda: str(moment.year).zfill(4),
        "%y": lambda: str(moment.year % 100).zfill(2),
        "%m": lambda: number(rng, moment.month, 2),
        "%d": lambda: number(rng, moment.day, 2),
        "%b": lambda: any_case(rng, moment.strftime("%b")),
        "%B": lambda: any_case(rng, moment.strftime("%B")),
        "%a": lambda: any_case(rng, moment.strftime("%a")),
        "%A": lambda: any_case(rng, moment.strftime("%A")),
        "%H": lambda: number(rng, moment.hour, 2),
        "%I": lambda: number(rng, moment.hour % 12 or 12, 2),
        "%p": lambda: any_case(rng, "AM" if moment.hour < 12 else "PM"),
        "%M": lambda: number(rng, moment.minute, 2),
        "%S": lambda: number(rng, moment.second, 2),
        "%f": lambda: str(moment.microsecond).zfill(6)[: rng.randint(1, 6)],
    }
    out, i = [], 0
    while i < len(python):
        code = python[i : i + 2]
        if code in fields:
            out.append(fields[code]())
            i += 2
        else:
            out.append(python[i] * (2 if python[i] == " " and rng.random() < 0.2 else 1))
            i += 1
    return "".join(out)


def break_text(rng, text):
    """`text` with one thing wrong: a character dropped, added or changed, or a field out of range."""
    i = rng.randrange(len(text) + 1)
    choice = rng.randrange(6)
    if choice == 0 and text:
        return text[: max(i - 1, 0)] + text[i:]
    if choice == 1:
        return text[:i] + rng.choice("0123456789 x.:/") + text[i:]
    if choice == 2 and text:
        j = min(i, len(text) - 1)
        return text[:j] + rng.choice("0123456789 aZ-") + text[j + 1 :]
    if choice == 3:
        return text + rng.choice([" ", "0", "Z", "x"])
    if choice == 4:
        return " " + text
    return text.replace(rng.choice(["0", "1", "2", "3", "5"]), rng.choice(["6", "9", "3"]), 1)


def moment_of(rng, python):
    year = rng.randint(1930, 2029) if "%y" in python else rng.choice([rng.randint(1900, 2200), rng.randint(1900, 9999)])
    start = datetime(year, 1, 1).toordinal()
    day = date.fromordinal(rng.randint(start, datetime(year, 12, 31).toordinal()))
    return datetime(day.year, day.month, day.day, rng.randint(0, 23), rng.randint(0, 59), rng.randint(0, 59), rng.randint(0, 999999))


def serial(parsed, python):
    """strptime's answer as DATEPARSE reads it: Excel's two-digit window, and a time alone without its date."""
    seconds = parsed.hour * 3600 + parsed.minute * 60 + parsed.second + parsed.microsecond / 1e6
    if "%Y" not in python and "%y" not in python and "%m" not in python and "%b" not in python and "%B" not in python:
        return seconds / SECONDS_PER_DAY
    year = parsed.year
    if "%y" in python:
        year = 2000 + year % 100 if year % 100 < 30 else 1900 + year % 100
    day = date(year, parsed.month, parsed.day)
    days = (day - EXCEL_EPOCH).days - (1 if day < FIRST_REAL_DAY else 0)
    return days + seconds / SECONDS_PER_DAY


def strptime_serial(text, python):
    try:
        parsed = datetime.strptime(text, python)
    except ValueError:
        return None
    return serial(parsed, python)


def pandas_agrees(text, python, expected):
    if "%f" in python and re.search(r"\.\d{7,}", text):
        return True  # pandas reads %f to the nanosecond, strptime to the microsecond
    if expected is not None and "%y" not in python:
        year = datetime.strptime(text, python).year
        if year > PANDAS_LAST_YEAR:
            return True
    parsed = pd.to_datetime(pd.Series([text]), format=python, errors="coerce")[0]
    if pd.isna(parsed):
        return expected is None
    if expected is None:
        return parsed.year > PANDAS_LAST_YEAR
    return abs(serial(parsed.to_pydatetime(), python) - expected) < 1e-9


def main():
    rng = random.Random(SEED)
    cases, disagreements = [], []
    while len(cases) < CASES:
        excel, python = draw_format(rng)
        text = render(rng, python, moment_of(rng, python))
        if rng.random() < 0.5:
            text = break_text(rng, text)
        expected = strptime_serial(text, python)
        if not pandas_agrees(text, python, expected):
            disagreements.append((text, python, expected))
        if expected is not None and expected < 1:
            expected = None if "%Y" in python or "%y" in python else expected
        cases.append({"format": excel, "strptime": python, "text": text, "serial": expected})
    if disagreements:
        raise SystemExit(f"pandas and strptime disagree: {disagreements[:10]}")
    OUT.write_text(json.dumps({"cases": cases}, indent=2) + "\n")
    print(f"{len(cases)} cases, {sum(c['serial'] is None for c in cases)} refused")


if __name__ == "__main__":
    main()
