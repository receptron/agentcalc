/**
 * libsvm's kernels as scikit-learn 1.10.0's fork computes them (svm.cpp): training reads K(xᵢ, xⱼ) from a float32
 * Gram matrix, with rbf as exp(−γ(‖xᵢ‖² + ‖xⱼ‖² − 2xᵢ·xⱼ)); prediction evaluates in double, with rbf as exp(−γ‖x − s‖²)
 * over the differences. Dot products add left to right, as BLAS does for the few columns a sheet's fit holds. Pure.
 */

import type { Matrix } from "./matrix-math";
import { numpySum } from "./numpy-sum";
import type { TrainingKernel } from "./svm-solver-math";

export const SVM_KERNELS = ["rbf", "linear", "poly"] as const;
export type SvmKernel = (typeof SVM_KERNELS)[number];
export const GAMMA_WORDS = ["scale", "auto"] as const;

// scikit-learn's defaults for the poly kernel: degree 3, coef0 0.
const DEGREE = 3;
const COEF0 = 0;

/** A kernel with its γ. */
export interface KernelSetting {
  kernel: SvmKernel;
  gamma: number;
}

const dot = (a: readonly number[], b: readonly number[]): number => a.reduce((sum, value, k) => sum + value * (b[k] ?? 0), 0);

/** libsvm's powi: the power by repeated squaring, in its order of products. */
function powi(base: number, times: number): number {
  const state = { square: base, product: 1.0 };
  for (let t = times; t > 0; t = Math.floor(t / 2)) {
    if (t % 2 === 1) state.product *= state.square;
    state.square *= state.square;
  }
  return state.product;
}

/** γ for "scale", 1 / (columns · var(x)) over every entry, or 1 for no spread; "auto", 1 / columns; else the number. */
export function gammaOf(word: (typeof GAMMA_WORDS)[number] | number, rows: Matrix): number {
  const columns = rows[0]?.length ?? 1;
  if (typeof word === "number") return word;
  if (word === "auto") return 1.0 / columns;
  const entries = rows.flat();
  const mean = numpySum(entries) / entries.length;
  const variance = numpySum(entries.map((value) => (value - mean) * (value - mean))) / entries.length;
  return variance !== 0 ? 1.0 / (columns * variance) : 1.0;
}

/** Kernel::kernel_function between two training rows, with their squared norms for rbf. */
function trainingValue(setting: KernelSetting, a: readonly number[], b: readonly number[], squares: readonly [number, number]): number {
  if (setting.kernel === "linear") return dot(a, b);
  if (setting.kernel === "poly") return powi(setting.gamma * dot(a, b) + COEF0, DEGREE);
  return Math.exp(-setting.gamma * (squares[0] + squares[1] - 2 * dot(a, b)));
}

/** Kernel::k_function between a point and a support vector, as prediction evaluates it. */
export function kernelValue(setting: KernelSetting, x: readonly number[], support: readonly number[]): number {
  if (setting.kernel === "linear") return dot(x, support);
  if (setting.kernel === "poly") return powi(setting.gamma * dot(x, support) + COEF0, DEGREE);
  const differences = x.map((value, k) => value - (support[k] ?? 0));
  return Math.exp(-setting.gamma * dot(differences, differences));
}

/** The work a Gram matrix over `rows` rows of `columns` columns costs: each entry a dot product. */
export const gramWork = (rows: number, columns: number): number => rows * rows * (columns + 1);

/** The training kernel over `rows`: the Gram matrix in float32, and the diagonal in double as libsvm's QD. */
export function trainingKernel(setting: KernelSetting, rows: Matrix): TrainingKernel {
  const n = rows.length;
  const squares = rows.map((row) => dot(row, row));
  const gram = new Float32Array(n * n);
  rows.forEach((a, i) => {
    for (let j = 0; j <= i; j++) {
      const value = trainingValue(setting, a, rows[j] ?? [], [squares[i] ?? 0, squares[j] ?? 0]);
      gram[i * n + j] = value;
      gram[j * n + i] = value;
    }
  });
  const diagonal = rows.map((row, i) => trainingValue(setting, row, row, [squares[i] ?? 0, squares[i] ?? 0]));
  return { rounded: (a, b) => gram[a * n + b] ?? 0, diagonal: (a) => diagonal[a] ?? 0 };
}
