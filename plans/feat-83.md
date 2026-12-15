# feat: STRUVE, the Struve functions H_v and L_v of a real order (#83)

## Scope

`STRUVE(v, x, [kind])`: H_v(x) (kind `"H"`, the default) or L_v(x) (kind `"L"`), as scipy 1.18.1
`special.struve` / `modstruve`, with mpmath 1.3.0 `struveh` / `struvel` where scipy is loose.

- Real order |v| ≤ 250 (`MAX_ORDER`). Past it the methods below stop covering every x (L at a negative order
  cancels past 2^50 in its series; H at a large order needs Miller's method run past its cost cap), so the order
  is bounded rather than answered `#NUM!` at scattered points.
- x ≥ 0; x < 0 only at a whole v, by f(−x) = (−1)^(v+1)·f(x) (the series' powers of x are then whole).
- x = 0: 0 for v > −1, 2/π at v = −1, 0 at v = −3/2, −5/2, … (DLMF 11.4.3, 11.4.4: there H and L are ±J and I of
  a positive half-integer order; scipy and mpmath answer nan or ±inf), infinite (`#NUM!`) at any other v < −1.
- `#NUM!`: outside that domain, past a double's range, and where no method here reaches its error bound.
- `#VALUE!`: a kind other than H or L (any case), text for a number.

## Method (clean room, from DLMF only)

1. **Power series** (DLMF 11.2.1, 11.2.2), summed in double-double with the terms and the sum each on their own
   binary exponent. Its first term (x/2)^(v+1)/(Γ(3/2)Γ(v+3/2)) is a scaled number: the power taken in whole
   chunks inside the double range, 1/Γ by Stirling's form past Γ's range and by reflection below 0, the order sums
   v + c carried as pairs and applied to first order (1 + δ·ln(x/2), 1 − δ·ψ(b)). Kept while its largest term is
   at most 2^50 times the sum. For a negative order the terms fall and rise again past k = −v − 3/2, so the sum
   stops only past it.
2. **H by Y_v + K_v**: K_v from its expansion (DLMF 11.6.1), used only once at least v − ½ terms are summed — the
   condition under which DLMF bounds its remainder by the first term left out. Y_v of the real order: J and Y at
   the lattice point μ = v − round(v) and μ + 1 from Hankel's expansions (DLMF 10.17.3, 10.17.4), then the
   recurrence (DLMF 10.6.1) up in double-double; a negative order by Y_−ν = sin(νπ)J_ν + cos(νπ)Y_ν (DLMF 10.4.5
   rearranged), with J_ν by Miller's method once ν is past x. Each value carries an error bound; the answer is
   kept when the bound is within 2^−46 of the larger of its size and the envelope √(2/(πx)).
3. **H by its Bessel series** (DLMF 11.4.19), J_(v+½+k) by Miller's method (backward recurrence in double-double,
   normalised to the Hankel J_μ and J_μ₊₁ by least squares): where v + ½ is past x every term is positive. Same
   acceptance as 2.

L needs no I_v route within the domain: its series has positive terms for v ≥ −3/2 and, by measurement over the
generated grids, stays under the cancellation limit for −250 ≤ v.

## Files

- `src/engine/functions/struve-math.ts`: the series, K_v, the Bessel series and `struveValue` (domain).
- `src/engine/functions/bessel-lattice-math.ts`: Hankel J/Y, upward Y, Miller's J, real-order Y.
- `src/engine/functions/scaled-power-math.ts`: scaled powers, 1/Γ, products.
- `src/engine/functions/double-double-math.ts`: `ddDivide` (pair by pair).
- `src/engine/functions/struve.ts`: the registry entry; `index.ts`, `elementwiseFunctions.ts`.
- Tests: `tests/engine/test_struve.ts` (fixture both ways, domain, errors, recurrences DLMF 11.4.23, 11.4.25 and
  closed forms 11.4.5–11.4.12 over generated arguments, `STRUVE_SEED`), `tests/engine/test_struveNumerics.ts`
  (helpers against plain doubles and the Bessel Wronskian, `STRUVE_NUMERICS_SEED`).
- Fixture: `tests/tools/generate_struve_reference.py` → `tests/engine/fixtures/struve-reference.json`.
- Docs: `docs/functions.md` (list and paragraph), `docs/ChangeLog.md` (Unreleased).
