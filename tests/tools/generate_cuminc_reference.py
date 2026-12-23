# /// script
# requires-python = ">=3.11"
# dependencies = ["lifelines==0.30.3", "pandas==2.3.3", "scikit-survival==0.28.0"]
# ///
"""Reference answers for CUMINC and GRAY.TEST, over samples drawn from a fixed seed.

CUMINC: the Aalen-Johansen cumulative incidence of one cause, tied events of different causes taken together, with the
variance lifelines' AalenJohansenFitter gives (Dinse and Larson's approximation) and its log(-log) 95% interval. Each
table is written from the formula and checked, before it is stored, against three packages, each where it can be:

- scikit-survival 0.28 cumulative_incidence_competing_risks(conf_type="log-log", var_type="Dinse_Approx"): the estimate
  and the interval (its variance enters through the interval), ties included, on curves with both the cause and another
  cause and no emptied risk set (one makes its whole variance NaN);
- lifelines 0.30.3 AalenJohansenFitter: the estimate, variance and interval, on curves with no tie between events of
  different causes that its check finds (it jitters those at random) and no event at time 0 (it sets its first row, at 0, to 0);
- R cmprsk 2.2-12 cuminc: the estimate of each group's curve at each time the cause happens.

Where everyone at risk has an event, Greenwood's term d/(n(n-d)) is infinite and multiplied by F(t) - F(t) = 0; both
Python packages answer NaN there, and the table leaves the term out. Those variance and interval cells, which include
every incidence of exactly 1 (everyone still at risk has the cause, and no other cause came before), are compared with no
package.
The run prints how many cells each package was compared on.

GRAY.TEST: R cmprsk cuminc(ftime, fstatus, group)$Tests for the cause (rho = 0, no strata); a stat of exactly -1
(cmprsk's mark for a singular covariance) and a cause that never happens are stored as null. A negative stat that is not
-1 is cmprsk's answer (its tie correction can make the covariance indefinite) and is stored; the fixed cases after
the drawn ones include one.

R is not a uv dependency: point RSCRIPT at an Rscript whose library has cmprsk (2.2-12 was used).
Writes tests/engine/fixtures/cuminc-reference.json, which tests/engine/test_cumincReference.ts compares the engine against.
Regenerate with:  RSCRIPT=/path/to/Rscript uv run tests/tools/generate_cuminc_reference.py && yarn format
"""

import json
import math
import os
import random
import subprocess
import tempfile
import warnings
from pathlib import Path

import numpy as np
from lifelines import AalenJohansenFitter
from sksurv.nonparametric import cumulative_incidence_competing_risks

SEED = 20261224
CASES = 160
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "cuminc-reference.json"
CODES = [[0, 1, 2], [0, 1, 2, 3], [0, 1, 3], [0, 2], [1, 2], [0, 1]]
LABELS = [[0, 1], [1, 2, 3], ["a", "b"], ["a", "b", "c", "d"], ["x"]]
Z = 1.959963984540054
TOLERANCE = 1e-9
# Cases no draw reached: a negative Gray statistic (cmprsk's tie correction leaves its covariance indefinite).
FIXED = [([1] * 9 + [3, 2, 2, 2], [2] * 9 + [0, 1, 1, 1], ["a"] * 10 + ["b"] * 3, 1)]
R_SCRIPT = r"""
suppressMessages(library(cmprsk))
args <- commandArgs(TRUE)
d <- read.csv(args[1], colClasses = c("numeric", "numeric", "character"))
out <- file(args[2], "w")
emit <- function(...) writeLines(paste(..., sep = ","), out)
for (g in unique(d$group)) {
  s <- d[d$group == g, ]
  for (cause in sort(unique(s$status[s$status != 0]))) {
    x <- cuminc(s$time, s$status)
    est <- x[[paste("1", cause)]]
    emit("est", g, cause, paste(sprintf("%.17g", est$time), collapse = " "), paste(sprintf("%.17g", est$est), collapse = " "))
  }
}
if (length(unique(d$group)) > 1 && any(d$status != 0)) {
  tests <- cuminc(d$time, d$status, d$group)$Tests
  for (cause in rownames(tests)) emit("gray", cause, sprintf("%.17g", tests[cause, "stat"]), sprintf("%.17g", tests[cause, "pv"]), tests[cause, "df"])
}
close(out)
"""


def steps(durations, kinds):
    """Each time with an event of any cause, in order: the time, at risk just before it, the cause's events, the others'."""
    rows = []
    for time in sorted(set(durations)):
        at = [k for d, k in zip(durations, kinds) if d == time]
        cause, other = at.count(1), at.count(2)
        if cause + other:
            rows.append((time, sum(1 for d in durations if d >= time), cause, other))
    return rows


def bounds(incidence, variance):
    if incidence <= 0 or incidence >= 1:
        return None, None
    assert variance >= 0, (incidence, variance)
    spread = Z * math.sqrt(variance) / (incidence * abs(math.log(incidence)))
    centre = math.log(-math.log(incidence))
    with np.errstate(over="ignore"):
        return float(np.exp(-np.exp(centre + spread))), float(np.exp(-np.exp(centre - spread)))


def table(durations, kinds):
    """The Aalen-Johansen rows with lifelines' variance, written straight from its three sums."""
    survival, incidence, rows, history, competed = 1.0, 0.0, [], [], False
    for time, at_risk, cause, other in steps(durations, kinds):
        events, competed = cause + other, competed or other > 0
        incidence += survival * cause / at_risk
        certain = at_risk == events and not competed
        if certain:
            incidence = 1.0  # everyone left had the cause, none another: exactly 1 (variance 0), where the sums round about it
        history.append((at_risk, events, cause, survival, incidence))
        survival *= (at_risk - events) / at_risk
        variance = 0.0
        for n, d, c, lagged, at_incidence in history:
            gap = incidence - at_incidence
            if n > d:
                variance += gap * gap * d / (n * (n - d))
            variance += lagged * lagged * c * (n - c) / n**3 - 2 * gap * lagged * c / n**2
        variance = 0.0 if certain else variance
        rows.append([time, at_risk, cause, other, incidence, variance, *bounds(incidence, variance)])
    return rows


def close(a, b):
    return abs(a - b) <= TOLERANCE * max(1.0, abs(a), abs(b))


CHECKED = {}


def compared(package, quantity, actual, expected, row):
    """One cell compared with a package, counted."""
    assert close(actual, expected), (package, quantity, row, actual)
    CHECKED[(package, quantity)] = CHECKED.get((package, quantity), 0) + 1


def check_sksurv(durations, kinds, rows):
    """scikit-survival on the cause as risk 1 and every other cause as risk 2. It wants both risks to happen (with one
    risk alone it reads the flags as one event type), and an emptied risk set makes its whole variance NaN; lifelines
    checks what it can of the rest."""
    if not any(kind == 1 for kind in kinds):
        assert all(row[4] == 0 for row in rows)
        return
    if not any(kind == 2 for kind in kinds) or any(row[1] == row[2] + row[3] for row in rows):
        return
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        times, incidence, interval = cumulative_incidence_competing_risks(
            np.array(kinds, dtype=int), np.array(durations, dtype=float), conf_type="log-log", var_type="Dinse_Approx"
        )
    for row in rows:
        at = int(np.searchsorted(times, row[0]))
        compared("sksurv", "estimate", incidence[1][at], row[4], row)
        if row[6] is not None:
            compared("sksurv", "interval", interval[1][0][at], row[6], row)
            compared("sksurv", "interval", interval[1][1][at], row[7], row)


def check_lifelines(durations, codes, cause, rows):
    """lifelines where it neither jitters (a tie between events of different causes) nor drops an event at time 0 (it
    sets its first row, at 0, to an incidence of 0)."""
    if not rows or rows[0][0] == 0 or AalenJohansenFitter._check_for_duplicates(durations=durations, events=codes):
        return
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        fit = AalenJohansenFitter().fit(durations, codes, event_of_interest=cause)
    for row in rows:
        compared("lifelines", "estimate", float(fit.cumulative_density_.loc[row[0]].iloc[0]), row[4], row)
        if row[1] == row[2] + row[3]:
            continue
        compared("lifelines", "variance", float(fit.variance_.loc[row[0]]), row[5], row)
        if row[6] is not None:
            # lifelines labels its two interval columns the other way round; the smaller is the lower bound.
            pair = sorted(float(v) for v in fit.confidence_interval_.loc[row[0]])
            compared("lifelines", "interval", pair[0], row[6], row)
            compared("lifelines", "interval", pair[1], row[7], row)


def kinds_of(codes, cause):
    return [0 if code == 0 else 1 if code == cause else 2 for code in codes]


def run_cmprsk(durations, codes, groups):
    """cmprsk's estimates by group and cause, and its Gray tests by cause."""
    with tempfile.TemporaryDirectory() as folder:
        data, out = Path(folder) / "data.csv", Path(folder) / "out.txt"
        script = Path(folder) / "run.R"
        script.write_text(R_SCRIPT)
        lines = ["time,status,group"] + [f"{d!r},{c},g{g}" for d, c, g in zip(durations, codes, groups)]
        data.write_text("\n".join(lines) + "\n")
        ran = subprocess.run([os.environ["RSCRIPT"], str(script), str(data), str(out)], capture_output=True, text=True)
        assert ran.returncode == 0, (ran.stderr, lines)
        estimates, tests = {}, {}
        for line in out.read_text().splitlines():
            parts = line.split(",")
            if parts[0] == "est":
                estimates[(parts[1], int(parts[2]))] = ([float(v) for v in parts[3].split()], [float(v) for v in parts[4].split()])
            else:
                tests[int(parts[1])] = [float(parts[2]), float(parts[3]), int(float(parts[4]))]
        return estimates, tests


def check_cmprsk(estimates, label, cause, rows):
    """cmprsk's est at each time it jumps (the second of each pair) agrees with the table."""
    found = estimates.get((f"g{label}", cause))
    if found is None:
        assert all(row[4] == 0 for row in rows)
        return
    times, values = found
    by_time = {t: v for t, v in zip(times[2::2], values[2::2])}
    for row in rows:
        if row[2]:
            compared("cmprsk", "estimate", by_time[row[0]], row[4], row)


def durations_of(rng, size):
    if rng.random() < 0.2:
        return [round(rng.uniform(0.01, 20), 2) for _ in range(size)]
    top = rng.choice([2, 4, 8, 20, 60])
    return [rng.randint(0, top) if rng.random() < 0.05 else rng.randint(1, top) for _ in range(size)]


def case(rng):
    size = rng.choice([1, 2, 3, 5, 8, 12, 20, 30, 60, 120])
    durations = durations_of(rng, size)
    pool = rng.choice(CODES)
    weights = [rng.random() for _ in pool]
    codes = rng.choices(pool, weights=weights, k=size)
    labels = rng.choice(LABELS)
    groups = [rng.choice(labels) for _ in range(size)]
    cause = rng.choice([1, 1, 2, 3])
    return built(durations, codes, groups, cause)


def built(durations, codes, groups, cause):
    """One case's tables and Gray test, each checked against the packages."""
    estimates, tests = run_cmprsk(durations, codes, groups)
    whole = table(durations, kinds_of(codes, cause))
    check_sksurv(durations, kinds_of(codes, cause), whole)
    check_lifelines(durations, codes, cause, whole)
    grouped = []
    for label in dict.fromkeys(groups):
        picked = [(d, c) for d, c, g in zip(durations, codes, groups) if g == label]
        rows = table([p[0] for p in picked], kinds_of([p[1] for p in picked], cause))
        check_sksurv([p[0] for p in picked], kinds_of([p[1] for p in picked], cause), rows)
        check_cmprsk(estimates, label, cause, rows)
        grouped += [[label, *row] for row in rows]
        check_lifelines([p[0] for p in picked], [p[1] for p in picked], cause, rows)
    gray = tests.get(cause)
    return {
        "durations": durations,
        "codes": codes,
        "groups": groups,
        "cause": cause,
        "cuminc": whole,
        "cuminc_groups": grouped,
        "gray": None if gray is None or gray[0] == -1 else gray,
    }


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)] + [built(*fixed) for fixed in FIXED]
    meta = {"seed": SEED, "lifelines": "0.30.3", "scikit-survival": "0.28.0", "cmprsk": "2.2-12"}
    OUT.write_text(json.dumps({**meta, "cases": cases}) + "\n")
    assert any(each["gray"] and each["gray"][0] < 0 for each in cases), "no negative Gray statistic stored"
    print("cells compared:", ", ".join(f"{package} {quantity} {count}" for (package, quantity), count in sorted(CHECKED.items())))


if __name__ == "__main__":
    main()
