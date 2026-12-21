# Matrix functions, round 3, part 2

Issue: #258. Part 1 (MKRON, MCOND, MNULL, MORTH) is plans/feat-matrix-round3.md.

## Split

Two PRs, one set of invariants each:

- A (merged as #362): MSCHUR and MHESS, decompositions whose answer is not unique and so must follow LAPACK's steps to match scipy's signs and order.
- B: MLOGM, MSQRTM and MPOLAR, matrix functions whose answer is unique (principal logarithm and square root, polar factor P), so any accurate method matches scipy to a tolerance. B builds its logarithm and square root on A's real Schur form.

## A: MSCHUR and MHESS

Ground truth: scipy.linalg 1.18.1 `schur(A)` (LAPACK `gees`) and `hessenberg(A, calc_q=True)` (`gehrd`, `orghr`).

- Registered beside MQR and MLU in matrix-decompositions.ts: the form stacked above the orthogonal factor, part "T"/"Z" and "H"/"Q" (scipy's names) answering one, as MQR's parts do.
- MHESS (hessenberg-form-math.ts): gehd2's reflector per column through larfg, the tail scaled by 1/(α − β) and the update w·(τ·v) in larf's order. Side 1 or 2: H = A, Q = I, as scipy returns them.
- MSCHUR (real-schur-math.ts): gees step by step. Scale into [√safmin/ε, its reciprocal] when outside; gebal "P" (eigenvalue-isolation-math.ts, LAPACK 3.12's loop order, checked against scipy's own gebal); the Hessenberg block; lahqr (schur-iteration-math.ts) with lanv2 (standard-block-math.ts); gebak on Z's rows; scaling undone; T cleared below the subdiagonal as hseqr does.
- lanv2's SIGN(1, −0) is +1 in the LAPACK scipy links (found on a matrix whose 2×2 block had diagonal −0 and 0); a test calls realSchur on that block directly, because a formula reads −0.0 as 0.
- Not ported: hseqr's rescue by laqr0 when lahqr runs out of steps (#NUM! instead), laqr0 itself for n above 75, and gees's re-standardization of a 2×2 block whose entries underflow when a tiny matrix is scaled back. Documented.
- larfg is the one factorization-math.ts already uses: master's larfg also rescales a column whose β is above half the largest number, this one does not, so its unscaled α − β can overflow where master's would not. On the all-1E308 test matrix scipy 1.18.1 is non-finite too and MHESS answers #NUM!; `MHESS({0,0,0;0,0,0;1E308,0,0})` stays finite in both.
- Errors: not square, an unknown part, text: #VALUE!; an entry or answer not finite, or the iteration not settling: #NUM!.

## Why entry-by-entry parity holds only where scipy is stable

For a fixed order of blocks and distinct eigenvalues, a Schur form is unique only up to the sign of each Schur vector and the orientation of each 2×2 block, and a Hessenberg form with no zero subdiagonal and Q's first column fixed up to signs; repeated eigenvalues, another block order or a split Hessenberg form leave more freedom. LAPACK fixes all of it by its arithmetic. Where a sign is decided by rounding (a converged subdiagonal entry at rounding level, exact zeros produced by cancellation), a different but correct floating-point evaluation (FMA in the BLAS, dnrm2 versus hypot) can flip it. Reproduced with OpenBLAS's own dlahqr and a Python transliteration: the transliteration agrees with this port and both differ from OpenBLAS on such cases.

So the generator records, per case, whether scipy's own answer survives perturbing A at rounding level. Stable cases are compared entry by entry, signs included. The others are checked for A = Z·T·Zᵀ, ZᵀZ = I, the shape of T (standard 2×2 blocks) and, for MSCHUR, T's eigenvalues against scipy's. A stable case can in principle still differ (a complex block's orientation decided inside the iteration); the pinned fixture has none.

## Verification

`uv run tests/tools/generate_matrix_schur_reference.py`, then `npx prettier --write tests/engine/fixtures/matrix-schur-reference.json` and `node --import tsx --test tests/engine/test_matrixSchur.ts`. Property trials replay with MATRIX_SCHUR_SEED. Tolerances are in the test with their reasons.

## B: MSQRTM, MLOGM and MPOLAR

Ground truth: scipy.linalg 1.18.1 `sqrtm`, `logm` and `polar`. Each answer is unique where it is real (P always, U for full rank), so the reference is compared entry by entry.

- MSQRTM (quasi-triangular-root-math.ts, matrix-root-log-math.ts): A's real Schur form from part A, then Higham's real block method (1987): each 1×1 or standard 2×2 block's principal root in closed form, the real part α taken without cancellation for a pair left of the imaginary axis, then each block above the diagonal from a Sylvester equation of at most 4 unknowns. A = Z·T·Zᵀ gives √A = Z·√T·Zᵀ.
- MLOGM: inverse scaling and squaring (Kenney and Laub 1989) on T: roots until ‖T^(1/2^k) − I‖₁ ≤ 1/4, then log(I + X) by the 8-point Gauss–Legendre rule (gaussRule, the [8/8] Padé approximant), times 2^k. scipy uses Al-Mohy and Higham's 2012 choice of k and degree in complex arithmetic; any accurate method reaches the same unique logarithm.
- MPOLAR (polar-math.ts): svd-math.ts's SVD A = W·S·Vᵀ; U = W·Vᵀ, P = V·S·Vᵀ (right) or W·S·Wᵀ (left). Arguments: part "U"/"P" as MQR's, side "right" (scipy's default) or "left". Stacked parts of different widths (left side, wide A) are filled with #N/A as VSTACK fills them.
- #NUM! where scipy's answer is complex or not finite: a negative real eigenvalue (both), a zero eigenvalue (MLOGM), a nilpotent Jordan block (MSQRTM).
- Deliberate differences, each pinned by a test: MLOGM of a singular matrix is #NUM! (scipy answers finite numbers built from its floor for log 0, with a warning); MSQRTM of a singular matrix whose root exists, such as diag(0, 0, 1), is that root (the Sylvester equation with a zero right side answers 0, where scipy divides 0 by 0 into infinities); a pair within rounding of the negative real axis, such as {-1,1E-8;-1E-8,-1}, has a real MLOGM where scipy's complex arithmetic leaves an imaginary residue. The generator leaves logm of singular matrices and of that pair out.
- Errors: not square (MSQRTM, MLOGM), an unknown part or side, text: #VALUE!.

Verification: `uv run tests/tools/generate_matrix_root_reference.py`, `npx prettier --write tests/engine/fixtures/matrix-root-reference.json`, then `node --import tsx --test tests/engine/test_matrixRoot.ts`; property trials (√A·√A = A, e^log A = A, A = U·P with U orthonormal and P symmetric) replay with MATRIX_ROOT_SEED.
