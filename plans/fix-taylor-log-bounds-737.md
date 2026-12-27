# fix: TAYLOR bounds LOG and LOG10 where a later factor lifts a lost coefficient (part of #737)

## Problem

#796 gave `EXP`, `LN`, `SIN`, `COS`, `SINH` and `COSH` a bounded route, so a consumer lifting a coefficient they lost
below the normal doubles keeps its plain answer only within the bound. `LOG` and `LOG10` are still read as exact:
`1E300*LOG10(1+1E-200*x)` to order 2 answers 0 at x² where the true coefficient is about −2.2E−101.

## Design (Codex consultation on #737)

- `boundedQuotientSeries` in `taylor-rational-bounds.ts`: the existing bounded quotient step worked over a whole series.
- `taylor-function-bounds.ts`: rules take the argument list; the six rules take one argument (`unary`); `LOG(a)`,
  `LOG10(a)` and `LOG(a, base)` are `boundedLnSeries(a) / boundedLnSeries(base)`, base 10 where it is left out. The
  base's logarithm carries its rounding into the reciprocal, and a varying base's higher coefficients are read too.
- A null route (a logarithm not defined, a base logarithm whose bound reaches 0, another arity) leaves the plain series.
- `ROUTE_GENERATIONS`: a later route's bound can vouch for a lift an earlier route refused (Codex's mixed `LN` +
  `LOG10` example), so `rangeGuard` reads the plain calls, the first generation (#796's six) and the second (plus the
  logarithms) each on its own, and a refusal in any reading stands.
- Out of scope: a call whose argument carries a lost coefficient (nested arguments), and the other families, in the order
  posted on #737.

## Tests

`tests/engine/test_taylorFunctionUnderflow.ts`: Codex's counterexamples (default, explicit below-one and varying bases, a
lifted subnormal, structural zeros, a quotient identically 1, the kept refusal of the earlier routes), `functionView`'s
arities and null routes, the bound of a lost coefficient, `boundedQuotientSeries`'s divisor rounding, and the generations.
