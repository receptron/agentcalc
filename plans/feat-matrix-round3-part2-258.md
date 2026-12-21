# Matrix functions, round 3, part 2

Issue: #258. Part 1 (MKRON, MCOND, MNULL, MORTH) is plans/feat-matrix-round3.md.

## Split

Two PRs, one set of invariants each:

- A (this plan's first half): MSCHUR and MHESS, decompositions whose answer is not unique and so must follow LAPACK's steps to match scipy's signs and order.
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

For a fixed order of blocks and distinct eigenvalues, a Schur form is unique only up to the sign of each Schur vector and the orientation of each 2×2 block, and a Hessenberg form with no zero subdiagonal up to signs; repeated eigenvalues, another block order or a split Hessenberg form leave more freedom. LAPACK fixes all of it by its arithmetic. Where a sign is decided by rounding (a converged subdiagonal entry at rounding level, exact zeros produced by cancellation), a different but correct floating-point evaluation (FMA in the BLAS, dnrm2 versus hypot) can flip it. Reproduced with OpenBLAS's own dlahqr and a Python transliteration: the transliteration agrees with this port and both differ from OpenBLAS on such cases.

So the generator records, per case, whether scipy's own answer survives perturbing A at rounding level. Stable cases are compared entry by entry, signs included. The others are checked for A = Z·T·Zᵀ, ZᵀZ = I, the shape of T (standard 2×2 blocks) and, for MSCHUR, T's eigenvalues against scipy's. A stable case can in principle still differ (a complex block's orientation decided inside the iteration); the pinned fixture has none.

## Verification

`uv run tests/tools/generate_matrix_schur_reference.py`, then `node --import tsx --test tests/engine/test_matrixSchur.ts`. Property trials replay with MATRIX_SCHUR_SEED. Tolerances are in the test with their reasons.
