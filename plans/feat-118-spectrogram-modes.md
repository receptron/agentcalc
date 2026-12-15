# SPECTROGRAM's other modes (part of #118)

#118 is the rest of time-frequency analysis: CWT, RESAMPLE.POLY, DECIMATE and SPECTROGRAM's other modes. Each
part can ship and be reverted on its own, so they go in separate PRs. This is the first: SPECTROGRAM's modes
`"complex"`, `"magnitude"`, `"angle"` and `"phase"`, as scipy 1.18.1's `signal.spectrogram`.

## What scipy computes

These were measured on scipy 1.18.1.

- The segments are cut, detrended and windowed as in mode `"psd"`.
- `"complex"` is each segment's rfft times √scale, where scale is the psd's (1/(fs·Σw²) for density,
  1/(Σw)² for spectrum). It is not doubled for the one-sided bins.
- `"magnitude"` is its modulus; `"angle"` is its angle in [−π, π].
- `"phase"` is the angle unwrapped down each segment's frequencies (`np.unwrap` over the frequency axis, not
  over time).

## Design

- `SPECTROGRAM(x, [fs], [nperseg], [noverlap], [window], [detrend], [scaling], [mode])`. mode is a word, read in
  any case; psd by default. Anything else is #VALUE!.
- The grid is the psd's: times along the top, frequencies down the side.
  - `"complex"` writes each body cell as complex text, as FFT and CSD do.
- The modes take the transform from `unroundedFourierTransform`: FFT's transform without its clean-up of
  parts at or below n·ε·largest. That clean-up erased an exact small bin beside large ones, and with it the
  bin's angle (review round 1). Without the clean-up, a length that is not a power of two leaves rounding in
  the edge bins' imaginary part, so those are set to +0 as numpy's rfft leaves them. psd keeps the shared
  transform, and `fourierTransform` composes the same steps as before.
- `unroundedFourierTransform` also scales by a power of two only when the series is near overflow, as far as
  its sums need: scaling toward 1, as FFT does, underflowed a tiny exact part beside large ones (review round
  2). The complex text format's handling of subnormal and near-overflow parts is shared, and tracked in #174.
  - There is no split option, because a grid has no single direction to split along.
- `phase-unwrap-math.ts` is a pure port of `numpy.unwrap` (discont π, period 2π), numpy's float `mod`
  included.
- A complex part, or a magnitude, past the largest number is #NUM!, where scipy answers inf.

## Tests

- `tests/tools/generate_time_frequency_reference.py` adds the mode cases on a random stream of their own, so the
  psd and wavelet cases in the fixture stay byte for byte as they were. It also adds `numpy.unwrap` on its
  edges and on random phases.
  - The angle and phase cases use detrend `"none"`. A detrended segment's 0 Hz bin is rounding residue, and its
    angle is 0 or π by the residue's sign alone, in scipy as here.
- `test_timeFrequencyReference.ts` checks every mode within the existing tolerance, and checks `unwrapped`
  against numpy to the last bit.
- `test_timeFrequency.ts` covers:
  - an unknown mode, or a number, is #VALUE!;
  - mode is read in any case, and a left-out mode is psd;
  - every mode lays out the same grid;
  - complex text's modulus and angle are the magnitude and angle modes;
  - an overflowing bin is #NUM!;
  - a negative series' edge bins have the angle π.
- Mutations: the scale without its square root, a phase not unwrapped, and unwrap without numpy's −π rule each
  fail the reference test.
- Where scaling by the square root of the scale overflows a part, "angle" and "phase" follow the pure rule
  `scaledBinAngle` (scaled-angle-math.ts). A bin numpy's sums keep finite takes the angle after scaling,
  infinities included, as scipy does. A bin the transform marks `reworked` (its direct sums overflow, so scipy
  answers NaN) takes the angle before scaling, the exact one the contract allows.
