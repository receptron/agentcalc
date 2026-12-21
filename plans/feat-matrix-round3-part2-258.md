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

- Schur form: realSchur from part A, except that an upper triangular A is its own T with Z = I (as scipy's sqrtm takes it), and a lower triangular A is answered as f(Aᵀ)ᵀ, so gees's global scaling cannot erase a tiny eigenvalue beside a huge one. A matrix that is already a standard real Schur form (2×2 pairs with equal diagonals and opposite off-diagonal signs) is its own T too, so the iteration's deflation cannot split a pair whose off-diagonals are below rounding of its diagonal. A matrix whose entries are all below gees's smallest scaled norm (real-schur-math.ts's SMALL_NORM) is shifted up by an even power of two before its Schur form (the singularity tests run on A itself), and the answer shifted back; a larger one is not, as the shift's multiple of ln 2 would cancel a small logarithm such as that of a number just below 1. A 2×2 standard block whose entries are all below that norm is shifted up by an even power of two before its root and logarithm (root shifted back by half of it, the log's diagonal adds its multiple of ln 2), so a subnormal modulus is not rounded; a larger block is not shifted, which could cancel a small logarithm or flush its smallest entry.
- Singular A: both #NUM!, judged by isSingularAsMinverse (matrix-math.ts: getrf's zero pivot or the equilibrated elimination's, MINVERSE's two tests, without computing the inverse). The Schur form moves a zero eigenvalue off 0 by rounding, so a root there can belong to a nearby matrix ({1,1;-1,-1}, a nilpotent with no root; also beside a far-away summand), uncoupled zeros (diag(0,0,1)) and coupled ones ({0,1,1;0,1,1;0,0,0}) cannot be told apart by the recurrence, and a logarithm does not exist. Earlier rounds tried narrower rules (a zero right side, a squares-back residual); each let one of these through, so the rule is stated as what is answered: nonsingular matrices.
- MSQRTM (quasi-triangular-root-math.ts): Higham's real block method (1987): each 1×1 or standard 2×2 block's principal root in closed form, the real part α taken without cancellation for a pair left of the imaginary axis, then each block above the diagonal from a Sylvester equation of at most 4 unknowns (never singular for a nonsingular A: two principal roots never sum to 0).
- MLOGM (quasi-triangular-log-math.ts): inverse scaling and squaring (Kenney and Laub 1989): roots until ‖T^(1/2^k) − I‖₁ ≤ 1/4, then log(I + X) by the 8-point Gauss–Legendre rule (gaussRule, the [8/8] Padé approximant), times 2^k by timesPowerOfTwo. The cap on roots covers any finite log (each root halves it). Repeated roots round an eigenvalue toward 1, so the diagonal blocks are then set from their closed forms (ln λ; ln|λ|·I + (arg λ/μ)(B − θI) for a pair, with b/μ as ±√|b|/√|c| so a subnormal μ cannot overflow). The entries above them are accurate normwise only: setting the superdiagonal from its divided difference changed nothing the tests see, so it was left out, and an entry far below the matrix's largest can still be lost.
- MPOLAR (polar-math.ts): a wide A as its transpose with the other side. svd-math.ts's rightSingularVectors (new export: the same sweeps, no left vectors, values still shifted) gives V and S; W's columns are the images A·vⱼ (from A shifted into [1, 2) when that shift is up and so exact, else from A, or from the shifted A where an entry overflows), each brought to its own scale, made orthonormal in σ's order by twice-projected Gram–Schmidt, and completed by a coordinate vector where nothing is left, choosing the first with half of itself off the basis so the cost is linear in the rows. U = W·Vᵀ, P = V·S·Vᵀ or W·S·Wᵀ, P built only when asked for, after the answer's size is checked against the sheet (fitsInSheet), with its Gram product formed from the shifted values and unshifted entry by entry; it is #NUM! wherever a singular value itself passes the largest number, as scipy's is infinite.
- Deliberate differences, each pinned by a test: singular A #NUM! for both; MLOGM of {-1,1E-8;-1E-8,-1} and {1,-1E16;1E-16,1} from their closed forms (scipy: an imaginary residue, a lost diagonal; the generator leaves both logm cases out); MPOLAR's U in rounding-level directions (Jacobi's global floor leaves them unrotated, so U there is that of a matrix within rounding of A; still orthonormal and giving A back).
- Agreed with scipy, documented: a 2×2 block whose diagonal sum overflows, such as {1E308,1E307;-1E307,1E308}, is #NUM! (scipy's root overflows too), and so is an answer whose Sylvester products overflow on the way, such as {1E300,1E305,0;0,1E300,1E305;0,0,1E300} (scipy's sqrtm gives an infinity too); a non-triangular matrix spanning more than gees's scaling range can lose its smallest eigenvalues.
- Errors: not square (MSQRTM, MLOGM), an unknown part or side, text: #VALUE!.

Verification: `uv run tests/tools/generate_matrix_root_reference.py`, `npx prettier --write tests/engine/fixtures/matrix-root-reference.json`, then `node --import tsx --test tests/engine/test_matrixRoot.ts`; property trials (√A·√A = A, e^log A = A, A = U·P with U orthonormal and P symmetric) replay with MATRIX_ROOT_SEED.
