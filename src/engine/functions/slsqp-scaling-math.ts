/**
 * The SLSQP subproblem in coordinates scaled by powers of two so that B's diagonal lies in [1, 4): d = D·d' with
 * D_kk = 2^-e_k, e_k half B_kk's binary exponent. QUADPROG reads curvature below a share of Q's scale as flat, so a B
 * whose diagonal spans many decades (one steep coordinate) would read as unbounded; Kraft's LDLᵀ solve has no such
 * test. Every scaling is by a power of two, so it rounds nothing. Pure.
 */

import { halfScaleExponent } from "./equilibration";
import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";

export interface ScalableSubproblem {
  hessian: Matrix;
  gradient: number[];
  box: VariableBound[];
  inequalityGradients: Matrix;
  equalityGradients: Matrix;
}

/** e_k for each coordinate: half the binary exponent of |B_kk| (0 for a zero or non-finite diagonal entry). */
export const diagonalExponents = (hessian: Matrix): number[] => hessian.map((row, k) => halfScaleExponent([row[k] ?? 0]));

const scaledColumns = (rows: Matrix, exponents: number[]): Matrix => rows.map((row) => row.map((entry, k) => timesPowerOfTwo(entry, -(exponents[k] ?? 0))));

/** The subproblem in d' = D⁻¹·d: B' = D·B·D, ∇f' = D·∇f, J' = J·D, and the box divided by D. */
export function scaledSubproblem<T extends ScalableSubproblem>(input: T, exponents: number[]): T {
  const unshifted = (value: number, k: number): number => timesPowerOfTwo(value, exponents[k] ?? 0);
  return {
    ...input,
    hessian: input.hessian.map((row, i) => row.map((entry, j) => timesPowerOfTwo(entry, -((exponents[i] ?? 0) + (exponents[j] ?? 0))))),
    gradient: input.gradient.map((entry, k) => timesPowerOfTwo(entry, -(exponents[k] ?? 0))),
    box: input.box.map((side, k) => ({ lower: unshifted(side.lower, k), upper: unshifted(side.upper, k) })),
    inequalityGradients: scaledColumns(input.inequalityGradients, exponents),
    equalityGradients: scaledColumns(input.equalityGradients, exponents),
  };
}

/** d = D·d'. */
export const unscaledStep = (scaledD: number[], exponents: number[]): number[] => scaledD.map((entry, k) => timesPowerOfTwo(entry, -(exponents[k] ?? 0)));
