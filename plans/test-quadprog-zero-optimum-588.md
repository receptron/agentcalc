# test: QUADPROG's Q·x check at an optimum of 0 (#588)

## Finding

`QUADPROG_SEED=765840` draws a program whose unique optimum is x* = 0 (Q positive definite; cvxpy 1.9.4 with Clarabel
agrees to its tolerance). The search starts at 0, takes one subspace step whose length is the rounding of the reduced
gradient, and answers x ≈ −1E-35 in two entries. That is a backward-stable answer far inside rounding of the program's
data. The verdict's Q·x check allowed Σ|Q_ij| × CLOSE_SHARE × max|x_j|, an error relative to x alone, which at x* = 0
asks for digits no rounded step can give.

## Fix (test only)

`curvatureFaults` adds CLOSE_SHARE × |c_i| to each entry's allowance: the solve balances Q·x against −c only to the
rounding of the gradient's terms, as the engine's own `gradientNoise` models them. The engine is unchanged.

## Tests

- The seed's program, judged at QUADPROG's answer.
- A two-variable program with optimum 0 along an equality: met at the rounding of c, rejected past it.
