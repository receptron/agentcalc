# Fix: GLM's Gaussian identity fit keeps a column's small entries (part of #637)

## Problem

`GLM` divides each design column by a power of two near its largest entry before fitting. For a column whose entries
span past the doubles' precision, the division rounds the smallest entries to 0 or moves them. A Gaussian identity
fit is the least-squares fit, so a lost entry changes the slope: `[0,1e60]`, `[1e150,1e-280]`, `[-1e150,0]` answered 0
in place of `1e-250`.

## Change

Gaussian identity fits take each column's power from `gaussianIdentityExponent`
(`glm-gaussian-exponent-math.ts`): `exactNearOneExponent`, the near-1 power backed off to one dividing every entry
exactly, where the scaled column's squares and its products with the outcomes stay below the largest double by
pairScale's headroom; `nearOneExponent`, as before, anywhere else. Unlike count fits' `losslessNearOneExponent`,
there is no headroom floor: the check is on the actual products, so an entry the floor would round is kept where the
products allow it.

`exactNearOneExponent` is split out of `losslessNearOneExponent`, which is now `max(exact, headroom)`; old and new
`losslessNearOneExponent` were run side by side over generated columns (signed, zero, subnormal, non-finite) with no
difference.

Where the exact shift's products would overflow, the column is divided near 1 as before, so such an input answers
what main answers, whatever its entries lose.

## Scope

Part of #637. The issue's other reproducers stay open, as Codex's consult on the issue split them:

- mixed weight blocks (the logit case at s = 0.49) need a smaller common shift of the information system;
- the observed terms of Poisson, negative binomial and binomial identity overflow before their retry.

## Tests

`test_glmRows.ts`, each slope against Σxy/Σx² computed exactly and rounded once:

- the issue's rows, with the first x at `1e60` and `1e40` (red on main);
- Codex's rows where only an unfloored exact shift keeps the small entry, at two units;
- Codex's rows where the exact shift would overflow the products with the outcomes, at four units, with the
  standard error mapping back exactly.
