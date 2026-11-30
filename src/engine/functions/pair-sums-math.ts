/**
 * The rules behind SUMX2MY2, SUMX2PY2 and SUMXMY2: a sum over the numeric pairs two arrays share by
 * position. `numericPairs` puts the first array (Excel's array_x) in `ys` and the second in `xs`.
 */

import type { NumericPairs } from "./analysis-math";

type PairTerm = (x: number, y: number) => number;

const sumOverPairs =
  (term: PairTerm) =>
  ({ ys: firstArray, xs: secondArray }: NumericPairs): number =>
    firstArray.reduce((sum, x, index) => sum + term(x, secondArray[index] ?? 0), 0);

export const sumOfSquareDifferences = sumOverPairs((x, y) => x * x - y * y);
export const sumOfSquareSums = sumOverPairs((x, y) => x * x + y * y);
export const sumOfSquaredDifferences = sumOverPairs((x, y) => (x - y) ** 2);
