/**
 * MDS: classical (Torgerson) multidimensional scaling, as scikit-learn's ClassicalMDS answers it: the squared
 * distances double-centred, B = −½·J·D²·J, then B's leading eigenvectors scaled by the roots of their
 * eigenvalues, each vector turned so its component of largest magnitude is positive.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { mean } from "./analysis-math";
import { symmetricEigen } from "./eigen-math";
import { symmetricPart, transpose } from "./linear-algebra-math";
import { finiteOrNum, type Matrix } from "./matrix-math";

// A negative eigenvalue within this share of the largest eigenvalue's magnitude is rounding of 0.
const ROUNDING_SHARE = 1e-9;
const HALF = 0.5;

/** −½ of the squared distances less their column means, then less the result's row means. */
function doubleCentred(distances: Matrix): Matrix {
  const squares = distances.map((row) => row.map((value) => value * value));
  const columnMeans = transpose(squares).map((column) => mean(column));
  const byColumn = squares.map((row) => row.map((value, col) => value - (columnMeans[col] ?? 0)));
  return byColumn.map((row) => {
    const rowMean = mean(row);
    return row.map((value) => -HALF * (value - rowMean));
  });
}

/** Each entry averaged with its mirror: centring by column, then by row, rounds the two halves differently. */
const mirrorAveraged = (matrix: Matrix): Matrix => matrix.map((row, r) => row.map((value, c) => (value + (matrix[c]?.[r] ?? value)) * HALF));

/** √λ, 0 for rounding below 0; #NUM! for an eigenvalue clearly below 0 (distances not Euclidean in this many dimensions). */
const rootOf = (value: number, largest: number): number | SpreadsheetError => {
  if (value >= 0) return Math.sqrt(value);
  return -value <= ROUNDING_SHARE * largest ? 0 : NUM_ERROR;
};

/** The rows' coordinates in `count` dimensions: #VALUE! for a matrix not square or not symmetric, #NUM! for
 *  a count below 1 or past its size, a squared distance past the largest number, or a kept eigenvalue clearly below 0. */
export function classicalScaling(distances: Matrix, count: number): Matrix | SpreadsheetError {
  const symmetric = symmetricPart(distances);
  if (isSpreadsheetErrorValue(symmetric)) return symmetric;
  if (count < 1 || count > symmetric.length) return NUM_ERROR;
  const centred = finiteOrNum(doubleCentred(symmetric));
  const eigen = isSpreadsheetErrorValue(centred) ? centred : symmetricEigen(mirrorAveraged(centred));
  if (isSpreadsheetErrorValue(eigen)) return eigen;
  const largest = eigen.values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const roots = eigen.values
    .toReversed()
    .slice(0, count)
    .map((value) => rootOf(value, largest));
  const failed = roots.find((root): root is SpreadsheetError => isSpreadsheetErrorValue(root));
  if (failed) return failed;
  const lengths = roots.filter((root): root is number => typeof root === "number");
  const vectors = transpose(eigen.vectors).toReversed();
  return transpose(lengths.map((length, index) => (vectors[index] ?? []).map((value) => length * value)));
}
