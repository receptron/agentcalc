# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""BUTTER, CHEBY1, FIRWIN, LFILTER, FILTFILT, MEDFILT, DETREND and the windows against scipy.signal:
writes tests/engine/fixtures/digital-filters-reference.json.

Run: uv run tests/tools/generate_digital_filters_reference.py

Each case carries what scipy answers, or "error" with the engine's error where scipy raises.
"""

import json
import warnings
from pathlib import Path

import numpy as np
from scipy import signal

SEED = 20261212
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "digital-filters-reference.json"
BANDS = ["lowpass", "highpass", "bandpass", "bandstop"]
WINDOWS = ["boxcar", "triang", "bartlett", "hann", "hamming", "blackman", "blackmanharris", "nuttall", "flattop", "cosine", "bohman", "parzen"]
DESIGNS = 60
FIRS = 60
RUNS = 40
MEDIANS = 20
DETRENDS = 12


def series(rng, n):
    t = np.arange(n)
    return (np.sin(t / rng.uniform(2, 12)) * rng.uniform(1, 30) + rng.normal(0, rng.uniform(0.1, 3), n) + rng.uniform(-50, 50)).round(4)


def frequencies(rng, band):
    if band in ("lowpass", "highpass"):
        return [round(float(rng.uniform(0.02, 0.95)), 4)]
    low = rng.uniform(0.02, 0.7)
    return [round(float(low), 4), round(float(rng.uniform(low + 0.05, 0.97)), 4)]


def design_case(rng, kind):
    band = BANDS[rng.integers(0, 4)]
    order = int(rng.integers(1, 9 if band in ("lowpass", "highpass") else 6))
    wn = frequencies(rng, band)
    fs = None if rng.random() < 0.6 else float(rng.choice([2.0, 100.0, 1000.0, 44100.0]))
    given = [w * fs / 2 for w in wn] if fs else wn
    critical = given[0] if len(given) == 1 else given
    ripple = round(float(rng.uniform(0.1, 3)), 3)
    if kind == "BUTTER":
        sos = signal.butter(order, critical, band, fs=fs, output="sos")
    else:
        sos = signal.cheby1(order, ripple, critical, band, fs=fs, output="sos")
    return {"function": kind, "order": order, "ripple": ripple, "wn": given, "band": band, "fs": fs, "sos": sos.tolist()}


def fir_case(rng):
    count = int(rng.integers(1, 4))
    cutoff = sorted(set(round(float(c), 4) for c in rng.uniform(0.05, 0.95, count)))
    taps = int(rng.integers(1, 64))
    window = rng.choice([*WINDOWS, "kaiser"])
    window_arg = float(round(rng.uniform(0, 12), 3)) if window == "kaiser" else str(window)
    pass_zero = [True, False, *BANDS][rng.integers(0, 6)]
    pass_zero = bool(pass_zero) if isinstance(pass_zero, (bool, np.bool_)) else str(pass_zero)
    case = {"function": "FIRWIN", "taps": taps, "cutoff": cutoff, "window": window_arg, "pass_zero": pass_zero}
    try:
        case["taps_out"] = signal.firwin(taps, cutoff, window=window_arg, pass_zero=pass_zero).tolist()
    except ValueError:
        case["error"] = "#NUM!"
    return case


def stable_denominator(rng):
    poles = rng.uniform(-0.9, 0.9, int(rng.integers(1, 4)))
    return np.poly(poles).round(6).tolist()


def run_case(rng, kind):
    x = series(rng, int(rng.integers(5, 120)))
    if rng.random() < 0.5:
        sos = signal.butter(int(rng.integers(1, 6)), frequencies(rng, "lowpass")[0], output="sos")
        case = {"function": kind, "sos": sos.tolist(), "x": x.tolist()}
        run = signal.sosfilt if kind == "LFILTER" else signal.sosfiltfilt
        args = (sos, x)
    else:
        b = rng.normal(0, 1, int(rng.integers(1, 5))).round(4).tolist()
        a = stable_denominator(rng)
        case = {"function": kind, "b": b, "a": a, "x": x.tolist()}
        run = signal.lfilter if kind == "LFILTER" else signal.filtfilt
        args = (b, a, x)
    try:
        case["y"] = run(*args).tolist()
    except ValueError:
        case["error"] = "#N/A"
    return case


def median_case(rng):
    x = series(rng, int(rng.integers(1, 40)))
    kernel = int(rng.integers(0, 12)) * 2 + 1
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return {"function": "MEDFILT", "x": x.tolist(), "kernel": kernel, "y": signal.medfilt(x, kernel).tolist()}


def detrend_case(rng):
    n = int(rng.integers(2, 60))
    x = (series(rng, n) + rng.uniform(-3, 3) * np.arange(n)).round(4)
    kind = ["linear", "constant"][rng.integers(0, 2)]
    return {"function": "DETREND", "x": x.tolist(), "type": kind, "y": signal.detrend(x, type=kind).tolist()}


def window_cases():
    cases = []
    for name in WINDOWS:
        for length in (1, 2, 3, 8, 17):
            for symmetric in (True, False):
                values = signal.get_window(name, length, fftbins=not symmetric)
                cases.append({"function": "WINDOW", "window": name, "length": length, "symmetric": symmetric, "values": values.tolist()})
    for beta in (0.0, 4.0, 14.0):
        values = signal.get_window(("kaiser", beta), 9, fftbins=False)
        cases.append({"function": "WINDOW", "window": beta, "length": 9, "symmetric": True, "values": values.tolist()})
    return cases


def main():
    rng = np.random.default_rng(SEED)
    cases = [design_case(rng, kind) for kind in ("BUTTER", "CHEBY1") for _ in range(DESIGNS)]
    cases += [fir_case(rng) for _ in range(FIRS)]
    cases += [run_case(rng, kind) for kind in ("LFILTER", "FILTFILT") for _ in range(RUNS)]
    cases += [median_case(rng) for _ in range(MEDIANS)]
    cases += [detrend_case(rng) for _ in range(DETRENDS)]
    cases += window_cases()
    OUT.write_text(json.dumps({"scipy": "1.18.1", "numpy": "2.5.2", "seed": SEED, "cases": cases}) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
