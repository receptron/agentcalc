/**
 * KFOLD's rule, as scikit-learn 1.10.0's `KFold(n_splits, shuffle, random_state)`: the rows in order, or
 * shuffled as `np.random.RandomState(seed).shuffle` shuffles them, cut into folds of n // k rows, the first
 * n % k folds one row longer; each row answers its fold's number, counted from 1.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { mersenneTwister } from "./mt19937";
import { permutation } from "./sample-math";

/** scikit-learn's least n_splits. */
const LEAST_FOLDS = 2;

/** Whether KFOLD takes `rows` and `folds`: whole numbers, at least two folds and no more folds than rows (scikit-learn
 *  raises otherwise), and a column of `rows` that fits on a sheet. */
export const foldsFit = (rows: number, folds: number): true | SpreadsheetError =>
  Number.isInteger(rows) && Number.isInteger(folds) && folds >= LEAST_FOLDS && folds <= rows && fitsInSheet(rows, 1) ? true : NUM_ERROR;

/** Each row's fold number from 1 to `folds`, rows shuffled by `seed` when one is given. */
export function foldNumbers(rows: number, folds: number, seed: number | undefined): number[] {
  const order = seed === undefined ? Array.from({ length: rows }, (_at, at) => at) : permutation(rows, mersenneTwister(seed));
  const [size, longer] = [Math.floor(rows / folds), rows % folds];
  const foldAt = (place: number): number =>
    place < longer * (size + 1) ? Math.floor(place / (size + 1)) : longer + Math.floor((place - longer * (size + 1)) / size);
  const numbers: number[] = Array.from({ length: rows }, () => 0);
  order.forEach((row, place) => {
    numbers[row] = foldAt(place) + 1;
  });
  return numbers;
}
