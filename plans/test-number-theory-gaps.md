# test: tighten the number theory round 2 tests (#49)

Test-only: the engine already answers each case; these pin it.

- `DISCRETELOG(4999999851,4,19999999403)` is 9999999700: 4 has prime order 9999999701, just under the square of the
  baby-step limit, and the exponent is the largest, so lowering the limit by one fails the test. Checked with SymPy
  (`discrete_log`, `n_order`, `isprime`).
- Arity: each of the eleven functions is called with one argument fewer than its least count and one more than its
  greatest, from a table written in the test (not read from the registry).
- Element-wise arrays in a second and third argument: `DIVISORSIGMA(12,{0,2})` and `DISCRETELOG(4,{2,3},{7,17})` (→ 2, 12: reusing the first base or modulus answers 2 or 4).
- The property test names its modulus range; the draws are unchanged.

## Verification

- Lowering the baby-step limit by one, and letting MOBIUS take two arguments, each pass the old tests and fail the new
  ones.
