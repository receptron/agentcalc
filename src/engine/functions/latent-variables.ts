/**
 * PLS and MDS: not Excel or Sheets functions; scikit-learn's PLSRegression over the rows complete in two
 * blocks, and its ClassicalMDS on a distance matrix. The rules live in pls-math.ts and mds-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { completeRows, firstErrorCell, type CompleteRows } from "./completeRows";
import { classicalScaling } from "./mds-math";
import { matrixArg } from "./matrix";
import { PLS_PARTS, plsTable } from "./pls-math";
import { cellGrid, numberArg, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const DEFAULT_DIMENSIONS = 2;

interface Blocks {
  data: CompleteRows;
  xWidth: number;
}

const widthOf = (grid: CellArray): number => grid.reduce((widest, row) => Math.max(widest, row.length), 0);

/** X and Y side by side, row by row, X padded to its width so Y's columns line up; an error cell in X, then
 *  in Y, is the answer, and blocks of different heights are #N/A. */
function blocksArg(args: string[], context: FunctionContext): Read<Blocks> {
  const x = cellGrid(args, context, 0);
  const xFailed = firstErrorCell(x);
  if (xFailed) return xFailed;
  const y = cellGrid(args, context, 1);
  const yFailed = firstErrorCell(y);
  if (yFailed) return yFailed;
  if (x.length !== y.length) return NA_ERROR;
  const xWidth = widthOf(x);
  const padded = x.map((row, index): CellValue[] =>
    row.concat(
      Array.from({ length: xWidth - row.length }, (): CellValue => ""),
      y[index] ?? [],
    ),
  );
  const data = completeRows(padded);
  return isSpreadsheetErrorValue(data) ? data : { data, xWidth };
}

/** A count, truncated: #NUM! below 1 whatever the data. */
function countOf(count: Read<number>): Read<number> {
  if (isSpreadsheetErrorValue(count)) return count;
  return Math.trunc(count) < 1 ? NUM_ERROR : Math.trunc(count);
}

// PLS(X, Y, n_components, [part])
const plsHandler: FunctionHandler = (args, context) => {
  const blocks = blocksArg(args, context);
  if (isSpreadsheetErrorValue(blocks)) return blocks;
  const count = countOf(numberArg(args, context, 2));
  if (isSpreadsheetErrorValue(count)) return count;
  const part = wordArg(args, context, 3, PLS_PARTS, "coefficients");
  return isSpreadsheetErrorValue(part) ? part : plsTable({ ...blocks, count, part });
};

// MDS(distances, [n_components])
const mdsHandler: FunctionHandler = (args, context) => {
  const distances = matrixArg(args, context, 0);
  if (isSpreadsheetErrorValue(distances)) return distances;
  const count = countOf(optionalNumberArg(args, context, 1, DEFAULT_DIMENSIONS));
  return isSpreadsheetErrorValue(count) ? count : classicalScaling(distances, count);
};

[
  {
    name: "PLS",
    handler: plsHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      'Partial least squares regression of Y\'s columns on X\'s, as scikit-learn\'s PLSRegression(scale=True), over the rows holding a number in every cell of X and Y (others left out): part "coefficients" (the default) the intercept row then a row per X column, so Y ≈ intercept + X·coefficients; "predictions" the fitted Y; "x_scores" or "y_scores" per row and component (blank for a row left out); "x_weights", "x_loadings" or "y_loadings" per variable and component; each component\'s X weights signed so the largest is positive; spills (not an Excel function)',
    examples: ["PLS(B2:F101, G2:H101, 2)", 'PLS(B2:F101, G2:H101, 2, "x_scores")'],
  },
  {
    name: "MDS",
    handler: mdsHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Classical (Torgerson) multidimensional scaling of a square symmetric distance matrix, as scikit-learn's ClassicalMDS: each item's coordinates in n_components dimensions (2 by default) from the double-centred squared distances' leading eigenvectors, each signed so its largest component is positive; #NUM! when a kept eigenvalue is clearly negative; spills (not an Excel function)",
    examples: ["MDS(DISTANCE.MATRIX(B2:E30), 2)", "MDS(B2:K11)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
