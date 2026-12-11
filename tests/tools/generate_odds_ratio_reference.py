# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.18.1"]
# ///
"""Reference estimates for ODDSRATIO and RELATIVERISK.

Writes tests/engine/fixtures/odds-ratio-reference.json, which tests/engine/test_oddsRatio.ts compares
the engine against: each "table" is the spill of statistic, low and high, read off
scipy.stats.contingency's odds_ratio(table, kind=...).confidence_interval(confidence_level,
alternative) and relative_risk(...).confidence_interval(confidence_level).
Regenerate with:  uv run tests/tools/generate_odds_ratio_reference.py
"""

import json
import math
import random
from pathlib import Path

from scipy.stats.contingency import odds_ratio, relative_risk

SEED = 1487
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "odds-ratio-reference.json"
rng = random.Random(SEED)
tables = []


def text(value):
    value = float(value)
    if math.isnan(value):
        return "#DIV/0!"
    return repr(value) if math.isfinite(value) else "#NUM!"


def rows(statistic, interval):
    return [["statistic", text(statistic)], ["low", text(interval.low)], ["high", text(interval.high)]]


def literal(table):
    return "{" + ";".join(",".join(str(c) for c in row) for row in table) + "}"


FIXED = [[[12, 5], [3, 9]], [[8, 2], [1, 5]], [[3, 0], [2, 4]], [[0, 3], [2, 4]], [[0, 0], [2, 4]], [[20, 31], [17, 9]], [[1, 1], [1, 1]], [[150, 87], [96, 140]], [[900, 100], [100, 900]], [[3000, 1500], [1000, 3000]]]


def odds_cases():
    generated = [[[rng.randint(0, 40), rng.randint(0, 40)], [rng.randint(0, 40), rng.randint(0, 40)]] for _ in range(12)]
    for table in FIXED + generated:
        for kind in ["conditional", "sample"]:
            result = odds_ratio(table, kind=kind)
            for level, alternative in [(0.95, "two-sided"), (0.9, "less"), (0.99, "greater")]:
                formula = f'=ODDSRATIO({literal(table)},"{kind}",{level},"{alternative}")'
                tables.append({"formula": formula, "columns": [[0]], "values": rows(result.statistic, result.confidence_interval(level, alternative))})
        result = odds_ratio(table)
        tables.append({"formula": f"=ODDSRATIO({literal(table)})", "columns": [[0]], "values": rows(result.statistic, result.confidence_interval())})


def risk_cases():
    fixed = [(12, 17, 3, 12), (27, 122, 44, 487), (10, 75, 12, 225), (0, 10, 4, 12), (5, 10, 0, 12), (0, 10, 0, 12), (7, 7, 3, 9)]
    generated = []
    for _ in range(10):
        n1, n2 = rng.randint(1, 300), rng.randint(1, 300)
        generated.append((rng.randint(0, n1), n1, rng.randint(0, n2), n2))
    for counts in fixed + generated:
        result = relative_risk(*counts)
        for level in [0.95, 0.8]:
            formula = f"=RELATIVERISK({','.join(str(c) for c in counts)},{level})"
            tables.append({"formula": formula, "columns": [[0]], "values": rows(result.relative_risk, result.confidence_interval(level))})


odds_cases()
risk_cases()
OUT.write_text(json.dumps({"seed": SEED, "tables": tables}, indent=2) + "\n")
print(f"{len(tables)} tables")
