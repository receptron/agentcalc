# RESAMPLE.POLY and DECIMATE (part of #118)

The second part of #118: a series brought to another sampling rate, as scipy 1.18.1's
`signal.resample_poly` (padtype `"constant"`) and `signal.decimate` compute it. SPECTROGRAM's modes and CWT
are separate PRs.

## What scipy computes

These were read from scipy 1.18.1's source.

- `upfirdn(h, x, up, down)`:
  - inserts up − 1 zeros after each value;
  - convolves with h, with zeros beyond the ends;
  - keeps every down-th sample.
- `resample_poly`:
  - reduces up/down by their gcd, and returns a copy for 1/1;
  - designs `h = firwin(2·half + 1, 1/max, window)` with half = 10·max(up, down), then multiplies h by up;
  - pads h in front with down − (half mod down) zeros;
  - keeps ⌈n·up/down⌉ samples of upfirdn from (half + that pad) ÷ down on.
  - Given taps instead of a window, it uses them as h, with half = (len − 1) ÷ 2.
- `decimate`, "iir": `cheby1(n, 0.05, 0.8/q, output="sos")`, n = 8 by default. Then sosfiltfilt (zero phase) or
  sosfilt, and every q-th value.
- `decimate`, "fir": `firwin(n + 1, 1/q, window="hamming")`, n = 20·q by default. For zero phase it calls
  resample_poly(x, 1, q, window=taps); otherwise it keeps upfirdn's first ⌈length(x)/q⌉ samples.

## Design

- `upfirdn-math.ts`: one output sample at a time, Σ h[k·down − i·up]·x[i] over the i where the tap exists,
  oldest value first, as scipy's loop adds. Its cost is the taps that meet each output, not the upsampled length.
- `polyphase-resample-math.ts`:
  - `resampledThrough(x, up, down, taps, half)` is the shared core;
  - `resamplePoly` reduces the rates by an exact Euclid (`exactCommonDivisor`; the engine's Excel GCD rounds to
    15 digits, review round 2) and designs the taps with the existing `firwin`.
  - The default designs take about 20·max(n, output) products whatever the rates. An explicit FIR order for
    DECIMATE can ask for any number of taps, so `upfirdnSamples` refuses work past `MAX_UPFIRDN_PRODUCTS`. An
    output longer than the sheet allows along the series is refused too. Both refusals are #NUM!, before any
    filtering.
  - The leading zeros are a delay on the taps' index, never built (review round 1).
  - A 1/1 rate hands the series back before the window is read, as scipy does.
- `decimate-math.ts` reuses `designIir`, `filterForwardBackward` / `runFilter`, `firwin` and `resampledThrough`.
  Their refusals carry through: #N/A for a series no longer than sosfiltfilt's padding, #NUM! for a design
  scipy cannot make, such as an FIR q of 1.
- `rate-change.ts` registers both, spilling along the series. The signatures follow the issue:
  - `RESAMPLE.POLY(x, up, down, [window])`, where window is a name or Kaiser's β, Kaiser 5 by default;
  - `DECIMATE(x, q, [n], [ftype], [zero_phase])`.

## Out of scope

resample_poly's other padtypes and an array of taps as its window, and a `dlti` system as decimate's ftype.

## Tests

- `tests/tools/generate_rate_change_reference.py` draws seeded resample and decimate cases with every
  argument varied or left out. Where scipy refuses, the case holds the engine's error.
  `test_rateChangeReference.ts` checks them within a relative 1e-10.
- `test_rateChange.ts` covers:
  - upfirdn on hand-worked cases;
  - refusals of each argument;
  - 1/1 giving the series back, and 4/6 equal to 2/3;
  - the output-length refusal;
  - a row series;
  - the #N/A edge at the padding length;
  - ⌈length(x)/q⌉ for every filter.
- Mutations: no ×up on the taps, a pad one longer, a half length of 9·max, a ripple of 0.06 dB, keeping every
  q-th from the second, and swapped FIR phase paths. Each fails the reference test.
