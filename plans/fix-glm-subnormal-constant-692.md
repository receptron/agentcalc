# fix: GLM's constant-only binomial identity coefficient rounds once in its column's units (#692)

## Problem

`=GLM(A1:A512,B1:B512,"binomial","identity",FALSE,,,C1:C512)` with 512 rows `[2^53 − 12, 1E308, 2^53]` answered
9.99999999999999e-309 where Σs/(ΣT·1E308) rounds to 9.999999999999984e-309.

## Cause

The fit is reflected onto its failures and, being constant-only, takes `constantOnlyCoefficient`, which rounds the exact
Σs/(ΣT·entry) once in the scaled column's units. `rowInColumnUnits` then multiplies by the column's power of two, which
rounds again where the result is subnormal. That restore is shared by every scaled-design fitter (LOGIT, POISSON.REG,
COX and others), but this branch is the only one that holds an exact value before it (settled with Codex).

## Fix

- `constantOnlyShare` returns the exact rational; `constantOnlyCoefficient` rounds it in scaled units as before.
- GLM passes it to the coefficient table as `exactCoefficients`. `exactlyRestoredRow` (new pure file
  exact-coefficient-row-math.ts) rounds the coefficient once in the column's units, and the interval's ends once from
  the exact coefficient ± the scaled reach, so the interval still holds the coefficient. z and p stay those of the scaled
  fit; the standard error is restored as before.
- Elsewhere the second rounding stays, and the prose that called the restore exact now says it is exact for normal
  doubles: docs/functions.md (LOGIT), pairScale.ts and scaledNumber.ts.

## Verification

- `test_glmSubnormalConstant.ts` against `generate_glm_subnormal_constant_reference.py` (Python fractions): #692's two
  rows and generated constant-only cases over entries near ±1E308, with and without the summary rows, and the interval
  holding the coefficient. Red with the exact row bypassed, and red with the exact ends replaced by the restored ones.
- An end past the largest double is `#NUM!`, as GLM answers any overflow, on either side.
- `exactlyRestoredRow`'s ends against Python fractions (exact ± a double reach), where the rounded center's would
  differ.
