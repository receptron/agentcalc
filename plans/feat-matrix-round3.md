# Matrix functions, round 3

Issue: receptron/GUIChatPluginSpreadsheet#1744 (first part)

## Goal and split

Add real matrix products, conditioning and subspace bases compatible with NumPy and SciPy. This PR covers MKRON, MCOND, MNULL and MORTH. MLOGM, MSQRTM, MSCHUR, MHESS and MPOLAR follow separately.

## Design and decisions

Register all four as Mathematical in linear-algebra.ts and keep their numeric rules in matrix-subspace-math.ts. Share MINVERSE’s matrix reader, MNORM’s order reader and MRANK’s optional numeric argument reader.

- MKRON checks the multiplied dimensions with fitsInSheet before allocating blocks. Oversize and overflow give #NUM!.
- Before the SVD or inverse, scale nonzero inputs to MCOND, MNULL and MORTH by a power of two so the largest magnitude is in [1, 2). Ratios and bases are invariant, and restoring large singular values or inverting tiny inputs can otherwise overflow. Leave MSVD unchanged.
- MCOND accepts rectangular matrices for ±2. The default and 2 give σmax/σmin, while -2 gives σmin/σmax. A zero denominator gives #NUM!, so -2 returns 0 for a nonzero matrix with σmin = 0 and #NUM! for the zero matrix. Other supported orders multiply MNORM values for A and its inverse, inheriting MINVERSE’s shape and singularity checks.
- MNULL and MORTH retain σ > max(rcond, ε)·σmax with default max(m,n)·ε. MSVD substitutes completion vectors at or below ε·σmax, so even rcond 0 discards 1e-17·σmax where SciPy may retain it (ε = 2⁻⁵²). Negative cutoffs give #NUM! and empty bases give #CALC!. A zero matrix has the full identity as its null basis.
- Keep SciPy’s default even though rounding in the one-sided Jacobi SVD can leave noise above the cutoff where LAPACK puts it below. For a floating-point outer product of theoretical rank one, test both bases with rcond = 1E-12. MRANK needs the corresponding absolute tol = 1E-12·σmax.
- Apply Householder QR to the retained left singular vectors in descending order for MORTH. Jacobi can skip rotations between tiny correlated columns. Use the thin SVD directly for null vectors of tall or square matrices. For wide A, return resolved right vectors excluded by rcond in descending order after QR, then use the same Householder reflectors to complete the zero space. This avoids padding A or perturbing the rank decision. Turn each basis column by MSVD’s leading sign rule.

## Verification

Generate the pinned NumPy and SciPy cases with `uv run tests/tools/generate_matrix_subspace_reference.py`. Run `npx tsx --test tests/engine/test_matrixSubspace.ts` to compare formulas, using signed vectors for distinct singular values in every dimension and projectors for repeated values, including implicit zeros in wide matrices. The fixture’s distinct flag covers only the thin spectrum. For repeated implicit zeros, also check signed column order against full MQR with zero padding. Cover invalid arguments, size limits, overflow and exact cutoffs separately. Replay the printed MATRIX_SUBSPACE_SEED to check orthogonality, nullity, range projection, the mixed-product identity and spectral conditioning. Run format, lint, typecheck and the registry documentation test.
