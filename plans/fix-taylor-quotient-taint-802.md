# fix: a TAYLOR quotient taints only the steps that read a loss (#802, quotients)

## Problem

#618's guard taints a quotient from its first tainted operand index on: `taintedAt` takes every index up to k, and
`carriedRecurrence` carries the previous step's taint forward. A step that reads no lost coefficient is then worked on
bounds, which cannot vouch for a normal-sized cancellation, so the answer is refused:
`(1E-200*1E-200*x+x^2+2*x^4)/(0.5+x^2)` at order 4, and the same with `SIN(2^-1023*x+…)` since #796.

## Design (settled with Codex, posted on the PR)

Codex recommended three PRs sharing one term rule: quotients first, then products, then whole powers. This PR is the
quotient part; #802 stays open for products and powers.

q_k = (a_k − Σ_{j≥1} b_j·q_{k−j})/b₀ is tainted where:

- it lost a term or quotient itself (`plainLossAt`, unchanged);
- a_k or b₀ is not trusted;
- a term b_j·q_{k−j} reads a loss: one factor is lost (an untrusted divisor coefficient, or a tainted earlier quotient
  coefficient) and the other does not absorb it. An exact 0 (trusted, or untainted, with plain value 0) absorbs a lost
  factor only where that factor's bound is one a step can work with; a coefficient with no such bound is never absorbed.

Tainted steps are bounded as before; untainted ones are carried as their plain value. Every answer is still main's
plain series or `#NUM!`.

## Tests

- `tests/engine/test_taylorRationalUnderflow.ts`: the issue's formula, its SIN form, and two former refusals whose
  coefficients never read the loss, now answered; a loss carried across a gap, an untrusted b₀, a b₀ with no bound and a
  divisor coefficient with no bound stay refused.
- Mutations: dropping the earlier-coefficient reading, the b₀ reading, the absorption, or the bound condition each turns
  the suite red.
- Differential against main over generated quotients with lost coefficients: every answer unchanged or a former
  `#NUM!` now answered, each of those within 2^−40 of the exact series.
