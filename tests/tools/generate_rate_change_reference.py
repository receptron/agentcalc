# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""RESAMPLE.POLY and DECIMATE against scipy.signal.resample_poly and decimate: writes
tests/engine/fixtures/rate-change-reference.json.

Run: uv run tests/tools/generate_rate_change_reference.py && yarn format

Each case holds the arguments as the engine takes them (None where an argument is left out) and scipy's answer,
or the engine's error where scipy refuses: #N/A for a series no longer than filtfilt's padding, #NUM! otherwise.
"""

import json
import warnings
from pathlib import Path

import numpy as np
from scipy import signal

SEED = 20261215
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "rate-change-reference.json"
WINDOWS = ["hann", "hamming", "blackman", "boxcar", "triang", "flattop"]
RESAMPLES = 60
DECIMATES = 80
MAX_RATE = 7
MAX_Q = 12


def series(rng, n):
    t = np.arange(n)
    tone = rng.uniform(0.5, 3) * np.sin(2 * np.pi * rng.uniform(0.01, 0.45) * t + rng.uniform(0, 6))
    return (tone + rng.normal(0, 1, n) + rng.uniform(-5, 5) + rng.uniform(-0.05, 0.05) * t).round(4)


def window_arg(rng):
    roll = rng.random()
    return None if roll < 0.4 else round(float(rng.uniform(0, 12)), 3) if roll < 0.6 else str(rng.choice(WINDOWS))


def resample_case(rng):
    x = series(rng, int(rng.integers(1, 300)))
    up, down = int(rng.integers(1, MAX_RATE + 1)), int(rng.integers(1, MAX_RATE + 1))
    window = window_arg(rng)
    kwargs = {} if window is None else {"window": ("kaiser", window) if isinstance(window, float) else window}
    values = signal.resample_poly(x, up, down, **kwargs)
    return {"function": "RESAMPLE.POLY", "x": x.tolist(), "up": up, "down": down, "window": window, "values": values.tolist()}


def decimate_args(rng):
    ftype = None if rng.random() < 0.4 else str(rng.choice(["iir", "fir"]))
    fir = ftype == "fir"
    order = None if rng.random() < 0.6 else int(rng.integers(0, 61)) if fir else int(rng.integers(0, 11))
    zero_phase = None if rng.random() < 0.4 else bool(rng.random() < 0.5)
    return {"q": int(rng.integers(1, MAX_Q + 1)), "n": order, "ftype": ftype, "zero_phase": zero_phase}


def decimate_case(rng):
    x = series(rng, int(rng.integers(1, 400)))
    args = decimate_args(rng)
    kwargs = {"n": args["n"], "ftype": args["ftype"] or "iir", "zero_phase": True if args["zero_phase"] is None else args["zero_phase"]}
    case = {"function": "DECIMATE", "x": x.tolist(), "args": args}
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            case["values"] = signal.decimate(x, args["q"], **kwargs).tolist()
    except ValueError as error:
        case["error"] = "#N/A" if "padlen" in str(error) else "#NUM!"
    return case


def main():
    rng = np.random.default_rng(SEED)
    cases = [resample_case(rng) for _ in range(RESAMPLES)] + [decimate_case(rng) for _ in range(DECIMATES)]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
