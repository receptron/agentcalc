# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""WELCH, CSD, COHERENCE, RFFT, FFTFREQ, RFFTFREQ, HILBERT and CORRELATE against scipy.signal and
numpy.fft: writes tests/engine/fixtures/spectral-reference.json.

Run: uv run tests/tools/generate_spectral_reference.py

Each case holds the arguments as the engine takes them (a window as its name, or Kaiser's beta as a
number) and scipy's or numpy's answer. Cases scipy refuses hold the engine's error instead.
"""

import json
import warnings
from pathlib import Path

import numpy as np
from scipy import signal

SEED = 20261212
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "spectral-reference.json"
WINDOWS = ["hann", "hamming", "blackman", "blackmanharris", "nuttall", "flattop", "boxcar", "triang", "bartlett", "cosine", "bohman", "parzen"]
DETRENDS = {"constant": "constant", "linear": "linear", "none": False}
SPECTRAL = 30


def series(rng, n):
    t = np.arange(n)
    tone = rng.uniform(0.5, 3) * np.sin(2 * np.pi * rng.uniform(0.01, 0.45) * t + rng.uniform(0, 6))
    return (tone + rng.normal(0, 1, n) + rng.uniform(-5, 5) + rng.uniform(-0.05, 0.05) * t).round(4)


def scipy_window(window):
    return ("kaiser", window) if isinstance(window, float) else window


def segment_args(rng, n):
    """fs, nperseg, noverlap, window, detrend, scaling: None where the engine's argument is left out."""
    nperseg = None if rng.random() < 0.3 else int(rng.integers(1, n + 1))
    used = nperseg if nperseg is not None else min(256, n)
    noverlap = None if rng.random() < 0.4 else int(rng.integers(0, used))
    window = round(float(rng.uniform(0, 12)), 3) if rng.random() < 0.15 else str(rng.choice(WINDOWS))
    return {
        "fs": None if rng.random() < 0.3 else round(float(rng.uniform(0.5, 500)), 3),
        "nperseg": nperseg,
        "noverlap": noverlap,
        "window": window,
        "detrend": str(rng.choice(list(DETRENDS))),
        "scaling": str(rng.choice(["density", "spectrum"])),
    }


def scipy_kwargs(args):
    kwargs = {"window": scipy_window(args["window"]), "detrend": DETRENDS[args["detrend"]]}
    if args["fs"] is not None:
        kwargs["fs"] = args["fs"]
    if args["nperseg"] is not None:
        kwargs["nperseg"] = args["nperseg"]
    if args["noverlap"] is not None:
        kwargs["noverlap"] = args["noverlap"]
    return kwargs


def spectral_cases(rng):
    cases = []
    for _ in range(SPECTRAL):
        n = int(rng.integers(2, 320))
        x, y = series(rng, n), series(rng, n)
        args = segment_args(rng, n)
        kwargs = scipy_kwargs(args)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            f, pxx = signal.welch(x, scaling=args["scaling"], **kwargs)
            _, pxy = signal.csd(x, y, scaling=args["scaling"], **kwargs)
            _, cxy = signal.coherence(x, y, **kwargs)
        base = {"x": x.tolist(), "args": args}
        cases.append({"function": "WELCH", **base, "frequencies": f.tolist(), "values": pxx.tolist()})
        cases.append({"function": "CSD", **base, "y": y.tolist(), "frequencies": f.tolist(), "re": pxy.real.tolist(), "im": pxy.imag.tolist()})
        cases.append({"function": "COHERENCE", **base, "y": y.tolist(), "frequencies": f.tolist(), "values": cxy.tolist()})
    return cases


def refused_cases(rng):
    """Arguments scipy refuses, each with the engine's answer."""
    x = series(rng, 40).tolist()
    plain = {"fs": None, "nperseg": None, "noverlap": None, "window": "hann", "detrend": "constant", "scaling": "density"}
    refused = [({**plain, "nperseg": 8, "noverlap": 8}, "#NUM!"), ({**plain, "nperseg": 8, "noverlap": 9}, "#NUM!"), ({**plain, "fs": 0.0}, "#NUM!"), ({**plain, "fs": -2.0}, "#NUM!"), ({**plain, "window": "nosuchwindow"}, "#VALUE!")]
    for args, error in refused:
        try:
            signal.welch(np.array(x), scaling=args["scaling"], **scipy_kwargs(args))
            raise AssertionError(f"scipy accepted {args}")
        except ValueError:
            pass
    return [{"function": "WELCH", "x": x, "args": args, "error": error} for args, error in refused]


def transform_cases(rng):
    cases = []
    for n in [1, 2, 3, 4, 5, 7, 8, 16, 31, 64, 100, 127]:
        x = series(rng, n)
        spectrum = np.fft.rfft(x)
        analytic = signal.hilbert(x)
        cases.append({"function": "RFFT", "x": x.tolist(), "re": spectrum.real.tolist(), "im": spectrum.imag.tolist()})
        cases.append({"function": "HILBERT", "x": x.tolist(), "re": analytic.real.tolist(), "im": analytic.imag.tolist(), "envelope": np.abs(analytic).tolist()})
    for n in [1, 2, 3, 4, 5, 8, 9, 17, 64]:
        d = round(float(rng.choice([1.0, rng.uniform(0.001, 10), -rng.uniform(0.1, 3)])), 6)
        cases.append({"function": "FFTFREQ", "n": n, "d": d, "values": np.fft.fftfreq(n, d).tolist()})
        cases.append({"function": "RFFTFREQ", "n": n, "d": d, "values": np.fft.rfftfreq(n, d).tolist()})
    return cases


def correlate_case(rng, na, nb, mode):
    a, b = series(rng, na), series(rng, nb)
    values = signal.correlate(a, b, mode)
    full_lags = signal.correlation_lags(na, nb, "full")
    full = signal.correlate(a, b, "full")
    offsets = [k for k in range(len(full) - len(values) + 1) if np.allclose(full[k : k + len(values)], values, rtol=1e-13, atol=0)]
    assert len(offsets) == 1, (na, nb, mode, offsets)
    computed = full_lags[offsets[0] : offsets[0] + len(values)]
    scipy_lags = signal.correlation_lags(na, nb, mode)
    return {"function": "CORRELATE", "a": a.tolist(), "b": b.tolist(), "mode": mode, "values": values.tolist(), "lags": computed.tolist(), "scipy_lags_disagree": bool(len(scipy_lags) != len(computed) or (scipy_lags != computed).any())}


def correlate_cases(rng):
    return [correlate_case(rng, na, nb, mode) for na in [1, 2, 3, 4, 7, 10] for nb in [1, 2, 5, 6, 11] for mode in ["full", "same", "valid"]]


def main():
    rng = np.random.default_rng(SEED)
    cases = spectral_cases(rng) + refused_cases(rng) + transform_cases(rng) + correlate_cases(rng)
    OUT.write_text(json.dumps({"scipy": "1.18.1", "numpy": "2.5.2", "seed": SEED, "cases": cases}) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
