# refactor: one twoSum, and why the two scaled sums stay apart (#139)

## Changes

1. `exact-sum-math.ts` imports `twoSum` from `double-double-math.ts` and drops its own copy. The two bodies were identical character for character, and no other module imported the `exact-sum-math.ts` export.
2. `exactLambda.ts`: the local `scaledSum(a, b, t)` computes (a + b)·t as a pair. It is renamed `sumTimes`, which says what it returns. Nothing reads the old name as a string (grep of `tests/` and `src/`).
3. `scaledSum.ts` (`scaledAdd`) and `scaled-sum-math.ts` (`sumAtCommonExponent`) stay separate. Each header now says why the other one is not a substitute.

Dekker's TwoProduct stays out of scope here; #54 tracks it.

## Verification (behaviour preservation, run side by side, not argued)

A differential harness ran the old and new code on generated inputs. It was deleted afterwards because half of it is the code this change removes:

- `twoSum`: the two copies over pairs of doubles drawn across zero, signed zero, subnormal numbers, the tiny and huge ends of the range, and values one ulp from 1. They agreed with `Object.is` on both outputs in every case.
- `sumAtCommonExponent(parts)` against `plainValue(parts.reduce(scaledAdd))` over 1–6 scaled numbers. The inputs had zeros on stray exponents, subnormal mantissas on large exponents, exponents thousands of bits apart, and parts that cancel to within 2^-40. They differ:
  - in the sign of a zero sum;
  - in the last digits where a subnormal mantissa on a large exponent meets cancelling parts. `scaledAdd` adds pairwise at each pair's larger exponent. `sumAtCommonExponent` brings every part to the largest exponent first, so a subnormal mantissa is rounded there.

  So neither can be written as the other without changing an answer, and the issue's rule (keep both, say why) applies.

## Permanent test

`tests/engine/test_twoSum.ts` keeps the generator and the property from the harness. Over generated doubles (seed printed, `TWO_SUM_SEED`), `twoSum(p, q)` must return the correctly rounded sum and its exact error, checked against the BigInt dyadic oracle in `tests/engine/exactDyadic.ts`, which shares no code with the engine.

Existing suites for INTEGRATE, NSUM, NPRODUCT, INVLAPLACE, the special functions and the exact solvers pass unchanged.
