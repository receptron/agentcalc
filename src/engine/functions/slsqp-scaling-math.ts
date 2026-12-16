/**
 * The SLSQP subproblem in coordinates scaled by powers of two so that B's diagonal lies in [1, 4): d = D·d' with
 * D_kk = 2^-e_k, e_k half B_kk's binary exponent. QUADPROG reads curvature below a share of Q's scale as flat, so a B
 * whose diagonal spans many decades (one steep coordinate) would read as unbounded; Kraft's LDLᵀ solve has no such
 * test. B is held as LDLᵀ factors, and D·B·D is the factors L' = D·L·D⁻¹ and D' = D²·D_B. Every scaling is by a power
 * of two, so it rounds nothing. Pure.
 */

import { halfScaleExponent } from "./equilibration";
import { factorDiagonal, type LdlFactor } from "./ldl-factor-math";
import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";

export interface ScalableSubproblem {
  curvature: LdlFactor;
  gradient: number[];
  box: VariableBound[];
  inequalityGradients: Matrix;
  equalityGradients: Matrix;
}

/** e_k for each coordinate: half the binary exponent of |B_kk| (0 for a zero or non-finite diagonal entry). */
export const diagonalExponents = (curvature: LdlFactor): number[] => factorDiagonal(curvature).map((value) => halfScaleExponent([value]));

const scaledColumns = (rows: Matrix, exponents: number[]): Matrix => rows.map((row) => row.map((entry, k) => timesPowerOfTwo(entry, -(exponents[k] ?? 0))));

/** The factors of D·B·D: L'_ij = L_ij·2^(e_j − e_i), D'_i = D_i·2^(−2·e_i). */
const scaledCurvature = (curvature: LdlFactor, exponents: number[]): LdlFactor => ({
  lower: curvature.lower.map((row, i) => row.map((entry, j) => (j < i ? timesPowerOfTwo(entry, (exponents[j] ?? 0) - (exponents[i] ?? 0)) : entry))),
  diagonal: curvature.diagonal.map((value, i) => timesPowerOfTwo(value, -2 * (exponents[i] ?? 0))),
});

/** The subproblem in d' = D⁻¹·d: B' = D·B·D, ∇f' = D·∇f, J' = J·D, and the box divided by D. */
export function scaledSubproblem<T extends ScalableSubproblem>(input: T, exponents: number[]): T {
  const unshifted = (value: number, k: number): number => timesPowerOfTwo(value, exponents[k] ?? 0);
  return {
    ...input,
    curvature: scaledCurvature(input.curvature, exponents),
    gradient: input.gradient.map((entry, k) => timesPowerOfTwo(entry, -(exponents[k] ?? 0))),
    box: input.box.map((side, k) => ({ lower: unshifted(side.lower, k), upper: unshifted(side.upper, k) })),
    inequalityGradients: scaledColumns(input.inequalityGradients, exponents),
    equalityGradients: scaledColumns(input.equalityGradients, exponents),
  };
}

/** d = D·d'. */
export const unscaledStep = (scaledD: number[], exponents: number[]): number[] => scaledD.map((entry, k) => timesPowerOfTwo(entry, -(exponents[k] ?? 0)));
