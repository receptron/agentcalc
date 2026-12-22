# fix: INTEG.TEXT reads terms that cancel over one divisor (#453)

## Problem

Since #344, a sum with x that reads as a constant is read only where an identity the engine keeps shows it constant
(`cancelsByIdentity`, symbolic-float.ts). `(1)*x^3/(x^4 + 2)` parses as the quotient `((1)*x^3)/(x^4 + 2)`, which the
c·V reading does not see, so `(1)*x^3/(x^4 + 2) + (-1)*x^3/(x^4 + 2)` is declined and the generated substitution test
fails for the seeds that draw it (`INTEG_SEED=755652`).
#451 is the same cause: `(-1)*x^3/(x^4 + 5) + (1)*x^3/(x^4 + 5) + …` at `INTEG_SEED=157825`.

Since #246, a pair read as 0 that is an error somewhere (here, where x^3 and x^4 overflow) is kept as written, as
its own antiderivative, rather than dropped; the expected texts follow that.

## Rule

`cancelsByIdentity` takes two quotients over the same divisor node (nodes are interned, so "written alike") to cancel
where their numerators cancel by the same identities, recursively. Rounding and the subnormal flush of a quotient are
sign-symmetric, so numerators that are a value and its negation (or equal) give quotients that are too; where the
divisor is 0 or a step is an error, both sides are. As with the other identities, this holds at a zero or normal
x: at a subnormal x the engine flushes some products and not x itself (`x/x + (-x)/x` at `EXP(-720)` is 2).

Left as before: a divisor written differently (`x^2+1` against `1+x^2`), numerators that cancel only on paper
(`(0.1+0.2)*x` against `-0.3*x`), and `a + (−a)` for a part a that is not the parameter.

## Generated bodies

`generatedBody` (symbolicIntegralChecks.ts) redraws a body when two or more of its terms add up to a constant at three
sample points, as the engine evaluates them. Such a sum is read only through an identity, so three like terms
(`(-1)*x^3 + (-2)*x^3 + (3)*x^3`, `INTEG_SEED=88225`; three over one divisor, `INTEG_SEED=120`) and equal squares written
differently (`(-2)*(1*x + 0.5)^2 + (2)*(-1*x + -0.5)^2`, `INTEG_SEED=10750`) are rightly declined; they are pinned as
declines instead. A pair the identities do read (`SIN(u) - SIN(u)`) is redrawn too; the identity suites cover it.

## Verification

- `constantValue`'s seeded property (test_symbolicFloat.ts) generates the over-divisor shapes, nested too, and checks
  the engine's value at fixed points; declines for the cases left as before.
- INTEG.TEXT texts for the issue's body, a nested quotient and x over a divisor; declines in both test files.
- Removing the quotient rule, or dropping the same-divisor condition, turns the suites red.
- The failing seed passes.
