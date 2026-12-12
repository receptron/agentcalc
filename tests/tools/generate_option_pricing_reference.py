# /// script
# requires-python = ">=3.12"
# dependencies = ["QuantLib==1.44"]
# ///
"""BLACKSCHOLES, IMPLIEDVOL and BINOMIAL.OPTION against QuantLib 1.44: writes
tests/engine/fixtures/option-pricing-reference.json.

Run: uv run tests/tools/generate_option_pricing_reference.py

Each case prices a vanilla option on flat curves (Actual/365 Fixed, so T is a whole number of days over
365) with a continuous dividend yield:
  - AnalyticEuropeanEngine's NPV, delta, gamma, vega, theta and rho (theta per year, vega and rho per
    unit of volatility and rate, as QuantLib reports them), near the money and deep in or out of it;
  - VanillaOption.impliedVolatility of that price, solved to 1e-12, recorded where the volatility is
    identifiable from the price (vega at least MIN_VEGA; deeper, many volatilities give the same double);
  - BinomialVanillaEngine(process, "crr", steps) for American and European options.

QuantLib 1.44's American tree drops the payoff at expiry when the time grid's last point, (T / n) * n,
falls below T in floating point (DiscretizedVanillaOption compares the expiry against that point), and
then prices the American option below the European one. Those cases are marked "terminalDropped"; the
engine keeps the payoff, and the test checks it against QuantLib only where QuantLib keeps it too.
"""

import json
import math
import random
from pathlib import Path

import QuantLib as ql

SEED = 1669
CASES = 80
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "option-pricing-reference.json"
TODAY = ql.Date(15, ql.June, 2026)
DAY_COUNT = ql.Actual365Fixed()
DAYS_PER_YEAR = 365
IV_ACCURACY = 1e-12
IV_EVALUATIONS = 1000
IV_MIN = 1e-7
IV_MAX = 10.0
MIN_VEGA = 1e-3
STEPS = [2, 3, 10, 50, 101, 200, 1000]

ql.Settings.instance().evaluationDate = TODAY


def process_of(spot, rate, dividend, vol):
    flat = lambda r: ql.YieldTermStructureHandle(ql.FlatForward(TODAY, r, DAY_COUNT))
    surface = ql.BlackVolTermStructureHandle(ql.BlackConstantVol(TODAY, ql.NullCalendar(), vol, DAY_COUNT))
    return ql.BlackScholesMertonProcess(ql.QuoteHandle(ql.SimpleQuote(spot)), flat(dividend), flat(rate), surface)


def option_of(kind, strike, days, american):
    payoff = ql.PlainVanillaPayoff(ql.Option.Call if kind == "call" else ql.Option.Put, strike)
    expiry = TODAY + days
    exercise = ql.AmericanExercise(TODAY, expiry) if american else ql.EuropeanExercise(expiry)
    return ql.VanillaOption(payoff, exercise)


def draw(rng, deep):
    spot = round(rng.uniform(20, 200), 2)
    days = rng.choice([1, 7, 30, 91, 182, 365, 730, 1825])
    vol = round(rng.uniform(0.05, 0.9), 4)
    # Near the money: the strike within a few standard deviations of the spot; deep: anywhere in the range.
    spread = vol * math.sqrt(days / DAYS_PER_YEAR)
    strike = round(rng.uniform(20, 200), 2) if deep else round(spot * math.exp(rng.uniform(-2.5, 2.5) * spread), 2)
    return {
        "type": rng.choice(["call", "put"]),
        "spot": spot,
        "strike": strike,
        "days": days,
        "rate": round(rng.uniform(-0.01, 0.08), 4),
        "dividend": rng.choice([0.0, round(rng.uniform(0, 0.06), 4)]),
        "vol": vol,
    }


def analytic(case):
    option = option_of(case["type"], case["strike"], case["days"], False)
    process = process_of(case["spot"], case["rate"], case["dividend"], case["vol"])
    option.setPricingEngine(ql.AnalyticEuropeanEngine(process))
    greeks = {name: getattr(option, name)() for name in ["NPV", "delta", "gamma", "vega", "theta", "rho"]}
    implied = None
    if greeks["vega"] >= MIN_VEGA:
        implied = option.impliedVolatility(greeks["NPV"], process, IV_ACCURACY, IV_EVALUATIONS, IV_MIN, IV_MAX)
    return {"kind": "analytic", **case, "price": greeks.pop("NPV"), **greeks, "implied": implied}


def binomial(case, rng, american):
    steps = rng.choice(STEPS)
    option = option_of(case["type"], case["strike"], case["days"], american)
    process = process_of(case["spot"], case["rate"], case["dividend"], case["vol"])
    option.setPricingEngine(ql.BinomialVanillaEngine(process, "crr", steps))
    years = DAY_COUNT.yearFraction(TODAY, TODAY + case["days"])
    dropped = american and (years / steps) * steps < years
    return {"kind": "binomial", **case, "steps": steps, "exercise": "american" if american else "european", "binomial": option.NPV(), "terminalDropped": dropped}


def main():
    rng = random.Random(SEED)
    cases = [analytic(draw(rng, deep)) for deep in [False, True] for _ in range(CASES // 2)]
    cases += [binomial(draw(rng, False), rng, american) for american in [True, True, False] for _ in range(CASES // 2)]
    OUT.write_text(json.dumps({"QuantLib": ql.__version__, "seed": SEED, "daysPerYear": DAYS_PER_YEAR, "cases": cases}) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
