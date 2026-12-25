# fix: TAYLOR of a constant power whose start's power rounds to 0 (#584)

## Finding

`powerFromNonzero` builds p_k = (1/(k·a₀)) Σ ((r+1)·j − k)·a_j·p_{k−j} from p₀ = a₀^r. Where a₀^r rounds to 0, every
p_k is a multiple of that 0 and comes out 0, though a coefficient such as r·a₀^(r−1)·a₁ is a normal double. The plain
series reports no lost bits (its products are exact zeros), and the exact route was refused for p₀ = 0.

## Fix

Where p₀ rounds to 0 and r and every coefficient are finite, the series goes to `exactPowerSeries` at once: p₀ is formed
exactly (or as a double-double for a power that is not formed exactly) and each coefficient rounded once. That route
grows with the bits it spans, so it runs only where some coefficient could reach the doubles (`mayReachDoubles`):
p_k/p₀ is at most k·2^k·((|r| + k)·M)^k with M the largest |a_j/a₀|; past it every coefficient is 0, answered as such
rather than by the plain series, whose weight times a slope can overflow beside the lost start. A subnormal p₀ keeps #503's rule.

## Left out

A later division reads a coefficient that rounded to 0 as exact, so `x^2/x` at 1E-200 now answers what `x*x/x` already
does on main (0, 2, −1E200). Settled with Codex as a defect of the division, filed as #618.

A later product can expose the lost constant the same way: `(1E-170+1E308*x)^2*(5E-171-1E308*x)` answers a slope of
1E−32 where it is 0, as the explicit square times the same factor does; the range caveat in docs/functions.md covers it.

## Tests

- mpmath references (tests/tools/generate_taylor_power_underflow_reference.py): the issue's formulas, a fractional
  power, a large whole power, a negative power whose coefficients are all below the doubles.
- `(1E290+1.7E308*x)^-1.12`, pinned in test_taylorPowerOverflow.ts as the plain `[0, NaN]`, now answers its x
  coefficient (mpmath); that pin moves to the reference list.
- `x^2` answers as `x*x`; a power past the reach answers 0 throughout without working it.
- `(0.5+1E300*x)^1E300` is 0 throughout, not `#NUM!`; `(2^-600 + 2^-475·x)^2` answers the smallest double exactly, and
  its tie below rounds to 0.
- Generated: a = 2^e·b(2^t·x) with p₀ below the doubles answers 2^(e·r + t·k) times b^r's exactly rounded coefficients.
