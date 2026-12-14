# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""PERIODOGRAM, WELCH, SPECTROGRAM, CSD and DETREND of series near 1e180 and 1e200 against scipy.signal:
writes tests/engine/fixtures/detrend-large-reference.json.

Run: uv run tests/tools/generate_detrend_large_reference.py

The series are a level that fills the float's mantissa, alone or with a ripple the mantissa can still
hold, so removing the mean is exact only if the mean is: np.mean adds pairwise, and a left-to-right sum
drifts off the level and leaves a residual whose square overflows.
"""

import json
import math
from pathlib import Path

import numpy as np
from scipy import signal

SEED = 20261215
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "detrend-large-reference.json"
LEVELS = [1e180, -3e200]
LENGTHS = [16, 200]
RIPPLE = 1e-10
NPERSEG = 8
NOVERLAP = 4


def series(rng, level, n, rippled):
    ripple = rng.uniform(-1, 1, n) * abs(level) * RIPPLE if rippled else np.zeros(n)
    return (level + ripple).tolist()


def detrend_case(x):
    return {"function": "DETREND", "x": x, "detrend": "constant", "values": signal.detrend(np.array(x), type="constant").tolist()}


def spectral_cases(x, detrend):
    a = np.array(x)
    f, p = signal.periodogram(a, detrend=detrend)
    yield {"function": "PERIODOGRAM", "x": x, "detrend": detrend, "frequencies": f.tolist(), "values": p.tolist()}
    segment = {"nperseg": NPERSEG, "noverlap": NOVERLAP, "window": "hann", "detrend": detrend}
    f, p = signal.welch(a, **segment)
    yield {"function": "WELCH", "x": x, "args": segment, "frequencies": f.tolist(), "values": p.tolist()}
    f, p = signal.csd(a, a, **segment)
    yield {"function": "CSD", "x": x, "args": segment, "frequencies": f.tolist(), "re": p.real.tolist(), "im": p.imag.tolist()}
    f, t, s = signal.spectrogram(a, **segment)
    yield {"function": "SPECTROGRAM", "x": x, "args": segment, "frequencies": f.tolist(), "times": t.tolist(), "grid": s.tolist()}
    yield detrend_case(x)


def main():
    rng = np.random.default_rng(SEED)
    levels = [(level, n) for level in LEVELS for n in LENGTHS]
    # Any ripple the mantissa can hold at these levels squares past the largest float, in scipy too.
    flat = [case for level, n in levels for case in spectral_cases(series(rng, level, n, False), "constant")]
    rippled = [detrend_case(series(rng, level, n, True)) for level, n in levels]
    # Values far below the largest beside it: np.mean takes them as given, unrounded by any scaling.
    q = 2.0**-52
    mixed = [detrend_case([24.0, -9 * q, -24.0, 8.25 * q, 2.0**1022, -(2.0**1022), 0.0, 0.0])]
    cases = flat + rippled + mixed
    OUT.write_text(json.dumps({"seed": SEED, "cases": finite_or_null(cases)}, allow_nan=False) + "\n")


def finite_or_null(value):
    """JSON has no inf or nan: a power scipy overflowed to inf is written null."""
    if isinstance(value, list):
        return [finite_or_null(item) for item in value]
    if isinstance(value, dict):
        return {key: finite_or_null(item) for key, item in value.items()}
    return value if not isinstance(value, float) or math.isfinite(value) else None


if __name__ == "__main__":
    main()
