# DUNNETT.TEST: each treatment against a control (receptron/GUIChatPluginSpreadsheet#1725, part 2)

## Scope of this PR

`DUNNETT.TEST(control, treatment1, [treatment2, …], [alternative])`, scipy's `dunnett`: Dunnett's
single-step test of each treatment's mean against the control's. One range per group, the control first,
as GAMESHOWELL.TEST and DUNN.TEST read groups (part 1 settled ranges rather than values and labels).
alternative is `"two-sided"` (the default), `"less"` or `"greater"`, as scipy names it, in any case.

## Answers

A header, then one row per treatment, numbered from 2 (the control is group 1):
`group, diff, statistic, pval, lower, upper`.

- diff: the treatment's mean less the control's, the double nearest the exact difference of the exact
  sums (exactRational).
- statistic: t = diff / (s·√(1/nᵢ + 1/n₀)), s² the pooled within-group variance on N − k degrees of
  freedom, as scipy's `_statistic_dunnett`; formed from t² as an exact rational, rounded once.
- pval: P(max |Tⱼ| > |t|) two-sided, P(max Tⱼ > t) greater, P(max Tⱼ > −t) less, the Tⱼ multivariate t
  with correlation λⱼλₗ, λⱼ = √(nⱼ/(nⱼ + n₀)), on N − k degrees of freedom.
- lower, upper: the 95% simultaneous interval diff ∓ c·s·√(1/nᵢ + 1/n₀), c the critical value whose tail
  is 0.05 (scipy's `confidence_interval` default). A one-sided test leaves the open side blank (scipy's
  ±inf, which a cell cannot hold).

## Rules (each a pure function in its own file)

- `dunnett-tail-math.ts`: the multivariate t tail. The product correlation makes
  Tⱼ = (λⱼW + √(1 − λⱼ²)Eⱼ)/S, W and Eⱼ standard normals and S = √(χ²/ν), so the tail is a double
  integral over S (the studentized range's density and breaks, shared from studentized-range-math.ts) and
  over W, of 1 − Πⱼ(1 − qⱼ), qⱼ the normal tail of Eⱼ past the bound, formed as −expm1(Σ log1p(−qⱼ)) so a
  small p keeps its digits. Deterministic, where scipy integrates by randomised quasi-Monte Carlo.
  The W range reaches past λⱼ·b, where W sits given the comparison past b (far out for λ near 1 and a
  large b), with breaks around each comparison's turn (where its bound meets W) at multiples of its step
  width √(1 − λ²)/λ where that width is below 1 (for λ near 1 it is far narrower than W's bulk); breaks
  closer than half the narrowest width merge, so nearly equal comparisons do not multiply the pieces; a bound past the largest number
  (c·S overflowing) is passed by none, one below the most negative by all. W's bulk keeps breaks out to
  ±10 however far the peaks stretch the range. The tail is clamped between one comparison's Student tail and the Bonferroni sum, bounds
  that hold exactly; where they meet (one treatment, or a tail of 0 or 1) the tail is that, without the
  integral.
- The critical value: Brent's root of ln p(c) − ln 0.05 inside Šidák's bracket (one comparison's Student
  quantile below, Šidák's above, since the comparisons are positively dependent); a bracket that does not
  change sign falls back to one grown by doubling. One treatment is Student's quantile itself.
- `dunnett-math.ts`: the table and its errors:
  - no treatment, an empty group, or N − k ≤ 0: `#DIV/0!`;
  - a one-value group is taken, as scipy takes it (its spread is zero in the pooled variance);
  - no spread in any group: a treatment whose mean differs has t `#NUM!` (infinite) and p 0 or 1; one
    whose mean equals the control's makes the table `#DIV/0!`, where scipy answers nan;
  - an unknown alternative `#VALUE!`; an error among the values is the answer.
- The handler refuses more than 12 groups (`#VALUE!`): each p and each root step is a double integral.
  There is no maxArgs, so every count of groups past twelve reaches the handler; overGroupsWithWord takes
  an optional group limit, checked from the same decision about the last argument that sets how many
  ranges are read, before the handler reads any: neither a large range nor an error cell in one comes
  before the #VALUE!, and a volatile last argument cannot make the count checked differ from the count
  read. (The evaluator resolves an argument that chooses a reference before any handler runs, for every
  function; that is outside this rule.)
- Not changed here: overGroupsWithWord evaluates a computed last argument once to classify it and again to
  read it, as it does on main for every group test; filed as receptron/agentcalc#102.
- An interval end is diff + direction·c·se formed exactly (diff exact, c the double it is, se an integer root
  64 binary digits finer than a unit) and rounded once; `#NUM!` only when the end, or diff, is itself past
  the largest number.
- Declined: an end that nearly cancels is only as good as c, a double (and for two or more treatments a
  root found to Brent's tolerance); its error is c's rounding times se, the conditioning of the end in c.
  scipy's interval is far looser (its root is found to a 1e-3 tolerance on the level).
- Declined: a statistic past the largest double (only reachable on one degree of freedom, where its p is
  subnormal) answers p 0 rather than the subnormal value; subnormal p is tracked in receptron/agentcalc#47.

## Ground truth

`tests/tools/generate_dunnett_reference.py`, scipy 1.18.1 with a fixed rng. The statistic is scipy's.
Its p value and interval are randomised, so the generator integrates the same tail deterministically
(scipy's quad over S, Gauss-Legendre panels over W), asserts scipy's p and critical value agree with that
within scipy's own accuracy, and the fixture holds the deterministic values, compared at 1e-9.

## Tests

- Fixture: three fixed cases (one with a one-value treatment), random ones up to five treatments, each
  alternative; every case through the pure rule, and one per alternative through the sheet.
- Rules in both directions: default alternative and case, unknown alternative, no treatment, empty group,
  no degrees of freedom, error cells, the group limit, constant groups, blank open sides.
- One treatment is Student's t: p is T.DIST.2T, the critical value T.INV.2T.
- Properties with `DUNNETT_SEED`: a change of scale moves diff and the interval with it and leaves t and p;
  p between one comparison's Student p and Bonferroni's; the interval holds diff; two-sided p at least the
  one-sided p on t's side.
- Numerical edges: very unequal groups with a far-out tail (checked against the Student bounds, no
  absolute floor; the fixture's p values, from the generator's own quadrature, are compared with no
  absolute floor either); the orthant probability at statistics of 0 with a very narrow step in W; a large
  negative one-sided bound against mpmath's bivariate probability; c·S overflowing, both ways (the
  positive one against mpmath's √(2/π)·E[max(X₁, X₂)⁺]/t on one degree of freedom); interval ends whose
  parts overflow or are subnormal, beside a normal diff or not.
- One treatment against scipy's t.sf and t.ppf values, written in the test.

## Docs

docs/functions.md: the Statistical list and a DUNNETT.TEST paragraph after the post-hoc one; the registry
description.
