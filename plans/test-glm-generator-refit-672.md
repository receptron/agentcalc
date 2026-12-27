# test: the GLM reference generator leaves out a case whose refit statsmodels refuses (#672)

## Finding

`uv run tests/tools/generate_glm_reference.py` failed before writing the fixture. In the random plan, a negative
binomial identity case's first IRLS fit converged with a fitted mean of exactly 0, on the family's edge. Refitting from
those parameters, statsmodels evaluates the deviance at that start, gets NaN and raises `ValueError`.

## Fix (generator only)

`maximum` stops refitting, and returns None, when the fit it would refit from has a mean on the family's edge: that fit
is no interior maximum, and statsmodels refuses it as a start. The script already leaves out a maximum with a mean on
the edge. No error is caught, so a refit that fails for another reason still stops the script. The fixture is regenerated with the script's pinned dependencies: the same cases with
the same formulas and rows. The expected values move only in their last digits, from this machine's numerics, and
`test_glm.ts` passes on them. Two runs write byte-identical files.

## Tests

- `uv run tests/tools/generate_glm_reference.py`, then `npx prettier --write` on the fixture: no diff on a second run.
- `node --import tsx --test tests/engine/test_glm.ts` passes on the regenerated fixture.
