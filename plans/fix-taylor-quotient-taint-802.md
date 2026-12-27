# fix: a TAYLOR quotient taints only the steps that read a loss (#802, quotients)

## Problem

#618's guard taints a quotient from its first tainted operand index on: `taintedAt` takes every index up to k, and
`carriedRecurrence` carries the previous step's taint forward. A step that reads no lost coefficient is then worked on
bounds, which cannot vouch for a normal-sized cancellation, so the answer is refused:
`(1E-200*1E-200*x+x^2+2*x^4)/(0.5+x^2)` at order 4.

## Design (settled with Codex, posted on the PR)

Codex recommended three PRs sharing one term rule: quotients first, then products, then whole powers. This PR is the
quotient part; #802 stays open for products and powers.

q_k = (a_k − Σ_{j≥1} b_j·q_{k−j})/b₀ is tainted where:

- it lost a term or quotient itself (`plainLossAt`, unchanged);
- a_k or b₀ is not trusted;
- a term b_j·q_{k−j} reads a loss: one factor is lost (an untrusted divisor coefficient, or a tainted earlier quotient
  coefficient) and the other does not absorb it. An exact 0 (trusted, or untainted, with plain value 0) absorbs a lost
  factor only where that factor's bound is one a step can work with; a coefficient with no such bound is never absorbed.

Only the CHECK narrows. #618's prefix rule still chooses which steps are worked on bounds, which bounds a view
carries, and which nodes a strict reader (a function, a comparison, an IF's condition, an exponent) sees as refused.
A view carries both readings: `trusted` (#618's, which chooses bounds) and `vouched` (which chooses checks). A sum or
product checks what it would taint from the vouched coefficients; a quotient applies the term rule above. Checked
coefficients are always a subset of #618's tainted ones, and they are checked against the same bounds. So every number
main answered is answered unchanged, and only main's refusals of steps that read no loss become answers. Products and
powers keep the prefix rule for their own taint, so a product still refuses what reads a checked coefficient after it.

Which coefficients are vouched for, stated as what is permitted: a coefficient read exactly by a sum, product,
quotient or whole power from vouched operands, or one checked against #618's bound, and carried unchanged through a
negation or an IF's picked arm. Any other node vouches for none of its coefficients when a child it reads as a plain
double is not trusted, since that child may have lost a coefficient the node's plain value cannot show (round 2:
`SIN(2^-550*2^-550*x^3)` in a divisor). A coefficient a sum or product would check but #618 left unbounded is vouched
for by neither.

Codex review round 1 showed why every #618 quantity must stay: carrying exact plain values for unchecked steps lost a
main answer at a subnormal step (`(2^-1030+(2^-51+2^-101)*x)/(2+2^-1022*x^2)`, also through `+0`), and answering a
quotient let `EXP(700+…)` read its lost coefficient as 0.

## Tests

- `tests/engine/test_taylorRationalUnderflow.ts`, #802 block. Answered: the issue's formula, its SIN form, a former
  refusal whose odd coefficients never read the loss, and main's answers at a subnormal step (alone and through `+0`).
  Refused: a loss carried across a gap, an untrusted b₀, a b₀ with no bound, a divisor coefficient with no bound,
  `EXP(700+…)` of the issue's quotient, and a consumer that reads the quotient through #618's bounds.
- Mutations: dropping the earlier-coefficient reading, the numerator reading, the b₀ reading, the absorption, the
  bound condition, #618's bounds in the recurrence or in the view, or the strict reader's refusal each turns the
  suite red. Dropping the cap of checked coefficients to #618's tainted ones does not: it holds by the subset argument.
- Differentials against main over generated quotients, consumers and strict readers: no number main answered changes;
  each newly answered series is the exact series of the doubles the formula forms.
