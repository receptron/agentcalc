# CWT: the continuous wavelet transform (#118)

The last part of #118. SPECTROGRAM's modes and RESAMPLE.POLY / DECIMATE went in their own PRs.

## Reference

`pywt.cwt(data, scales, wavelet, sampling_period=1.0, method="conv")` in PyWavelets 1.10.0, with the real
wavelets `"morl"` and `"mexh"`. The complex wavelets (`cmor`, `shan`, `fbsp`, `cgau`), the Gaussian
derivatives and `method="fft"` are not offered: the issue names the two real ones, and the FFT method answers
the same transform with different rounding.

## How pywt computes it

- The wavelet is sampled on `linspace(−8, 8, 2¹²)` (precision 12):
  - Morlet is cos(5t)·e^(−t²/2);
  - the Mexican hat is (1 − t²)·e^(−t²/2)·2/(√3·π^¼).
- `int_psi` is its running sum times the step.
- For a scale s, the kernel is `int_psi[j]` reversed, where j = trunc(k/(s·step)) for k = 0 … 16·s, kept below 2¹².
- The coefficients are −√s times `diff(convolve(x, kernel))`, with ⌊(m − 2)/2⌋ trimmed from the front for a kernel of length m, so n
  values stay.
- A kernel shorter than two samples is pywt's "Selected scale too small".
- The frequencies are `central_frequency(wavelet)/scale/sampling_period`. The central frequency is the argmax
  of the sampled wavelet's FFT, folded: 13/16 for Morlet and 1/4 for the Mexican hat.

## Implementation

- `cwt-math.ts` is pure.
  - `integratedWavelet` and `centralFrequency` (through the existing `fourierTransform`) follow the steps above.
  - A scale's kernel is read lazily from the integral, not built, so a large scale costs only the products
    that meet the series. Its length is found from an estimate checked one either side. A differential of the
    lazy kernel against the built one over generated scales found no difference.
  - `cwt(x, scales, wavelet, samplingPeriod)` answers the coefficients and frequencies, or #NUM!:
    - for a scale not above 0, or a sampling period of 0 (a negative one gives negative frequencies, as pywt);
    - for a scale too small for the grid;
    - for rows wider than a sheet;
    - for more than `MAX_CWT_PRODUCTS` products, counted exactly (`convolution-work-math.ts`) before any work.
  - Each convolution sum is taken in order by `orderedDot` (`ordered-dot-math.ts`), and again with the series
    divided by a power of two where only that order overflows, so a sum pywt answers finite is finite here too.
  - The order is np.convolve's: it walks the longer operand forward, so a kernel longer than the series takes
    the series backward (`convolutionTermOrder`). numpy's dot adds longer sums in blocks, which is not copied;
    a remainder below the rounding of its terms can differ from pywt's.
- `cwt.ts` registers `CWT(x, scales, wavelet, [sampling_period])` in Engineering. wavelet is required, as in pywt,
  and read in any case. It spills one row per scale: the frequency, then a coefficient per point.

## Tests

- `tests/tools/generate_cwt_reference.py` (pinned PyWavelets and numpy, seeded) writes
  `tests/engine/fixtures/cwt-reference.json`:
  - generated series with log-uniform and whole scales;
  - edge scales where the kernel length and the too-small refusal turn.
- `test_cwtReference.ts` checks every case: coefficients and frequencies to a relative tolerance, refusals exactly.
- `test_cwt.ts` covers the refusals, the products bound before any work, the layout, the central frequencies,
  and a row series.
- Mutations each fail a test:
  - a rounded instead of truncated grid index;
  - a ceiling trim;
  - an off step;
  - no small-scale refusal;
  - a floored kernel count.
