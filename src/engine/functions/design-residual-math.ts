/**
 * What a design's columns cannot explain of a vector: its least-squares residual, by iterative refinement on the exact
 * residual with the design's pseudo-inverse at numpy's matrix_rank cut-off.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { exactResidual } from "./exact-residual-math";
import { dot, euclidean } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { tallKeptSvd, type Svd } from "./svd-math";

// Each pass fits what the last left and subtracts the fit exactly, so each correction shrinks by the design's relative
// accuracy; near-collinear columns slow that down, so passes go on while each correction at least halves the last.
const MOST_RESIDUAL_PASSES = 32;
const SHRINK_FACTOR = 0.5;

interface Pass {
  left: number[];
  correction: number;
  settled: boolean;
}

const column = (matrix: Matrix, at: number): number[] => matrix.map((row) => row[at] ?? 0);

/** V·Σ⁻¹·Uᵀ·values over the kept singular values: the minimum-norm least-squares coefficients. */
function pseudoInverseTimes({ values: sigmas, u, v }: Svd, values: readonly number[]): number[] {
  const weights = sigmas.map((sigma, at) => dot(column(u, at), values) / sigma);
  return v.map((row) => dot(row, weights));
}

/** The next pass, or the same one settled once its correction no longer halves the last (it is rounding then). */
function nextPass(tall: Matrix, svd: Svd, pass: Pass): Pass {
  if (pass.settled) return pass;
  const left = exactResidual(tall, pass.left, pseudoInverseTimes(svd, pass.left));
  const correction = euclidean(left.map((value, row) => (pass.left[row] ?? 0) - value));
  if (correction >= SHRINK_FACTOR * pass.correction) return { ...pass, settled: true };
  return { left, correction, settled: false };
}

/** The residual map of a design and its largest singular value. */
export interface DesignResidual {
  residualOf: (values: readonly number[]) => number[];
  largestSingularValue: number;
}

/** What remains of values past their least-squares fit on the m×n `tall` design (m ≥ n), singular values at or below
 *  σmax·m·ε left out as numpy's lstsq leaves them; refined on the exact residual. */
export function designResidual(tall: Matrix): DesignResidual | SpreadsheetError {
  const svd = tallKeptSvd(tall, tall.length * Number.EPSILON);
  if (isSpreadsheetErrorValue(svd)) return svd;
  const residualOf = (values: readonly number[]): number[] =>
    Array.from({ length: MOST_RESIDUAL_PASSES }).reduce<Pass>((pass) => nextPass(tall, svd, pass), { left: [...values], correction: Infinity, settled: false })
      .left;
  return { residualOf, largestSingularValue: Math.max(0, ...svd.values) };
}
