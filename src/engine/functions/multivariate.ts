/**
 * PCA and FACTOR.ANALYSIS: not Excel or Sheets functions; scikit-learn's PCA and statsmodels' principal-axis
 * Factor with its rotations, over a table's complete rows. The rules live in completeRows.ts, pca-math.ts,
 * factor-analysis-math.ts, factor-rotation-math.ts and factor-table-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { CompleteRows } from "./completeRows";
import { blockCompleteRows, blockFirstError, blockRow } from "./cellBlock";
import { FACTOR_PARTS, factorTable } from "./factor-table-math";
import { ROTATIONS } from "./factor-rotation-math";
import { PCA_PARTS, pcaTable } from "./pca-math";
import { booleanArg, cellBlock, isLeftOut, numberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

interface Table {
  data: CompleteRows;
  names: CellValue[] | undefined;
}

/** The table at 0, its first row the columns' names when has_header (at `headerAt`) is TRUE; an error cell
 *  in it, the header included, is the answer before has_header's own error. */
function tableArg(args: string[], context: FunctionContext, headerAt: number): Read<Table> {
  const block = cellBlock(args, context, 0);
  const failed = blockFirstError(block);
  if (failed) return failed;
  const hasHeader = booleanArg(args, context, headerAt, false);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const data = blockCompleteRows(block, hasHeader ? 1 : 0);
  if (isSpreadsheetErrorValue(data)) return data;
  const header = hasHeader ? blockRow(block, 0) : [];
  return { data, names: hasHeader ? Array.from({ length: data.width }, (_, column) => header[column] ?? "") : undefined };
}

/** A count, truncated, #NUM! below 1 whatever the data; undefined when it may be left out and is. */
function countArg(args: string[], context: FunctionContext, at: number): Read<number> | undefined {
  if (isLeftOut(args, at)) return undefined;
  const count = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(count)) return count;
  return Math.trunc(count) < 1 ? NUM_ERROR : Math.trunc(count);
}

// PCA(data, [n_components], [standardize], [part], [has_header])
const pcaHandler: FunctionHandler = (args, context) => {
  const table = tableArg(args, context, 4);
  if (isSpreadsheetErrorValue(table)) return table;
  const count = countArg(args, context, 1);
  if (isSpreadsheetErrorValue(count)) return count;
  const standardize = booleanArg(args, context, 2, true);
  if (isSpreadsheetErrorValue(standardize)) return standardize;
  const part = wordArg(args, context, 3, PCA_PARTS, "summary");
  return isSpreadsheetErrorValue(part) ? part : pcaTable({ data: table.data, names: table.names, count, standardize, part });
};

// FACTOR.ANALYSIS(data, n_factors, [rotation], [part], [has_header])
const factorHandler: FunctionHandler = (args, context) => {
  const table = tableArg(args, context, 4);
  if (isSpreadsheetErrorValue(table)) return table;
  const count = countArg(args, context, 1) ?? NUM_ERROR;
  if (isSpreadsheetErrorValue(count)) return count;
  const rotation = wordArg(args, context, 2, ROTATIONS, "varimax");
  if (isSpreadsheetErrorValue(rotation)) return rotation;
  const part = wordArg(args, context, 3, FACTOR_PARTS, "loadings");
  return isSpreadsheetErrorValue(part) ? part : factorTable({ data: table.data, names: table.names, count, rotation, part });
};

[
  {
    name: "PCA",
    handler: pcaHandler,
    minArgs: 1,
    maxArgs: 5,
    description:
      'Principal components of the rows holding a number in every column (others left out), as scikit-learn\'s PCA: of the correlation matrix (standardize TRUE, the default) or the sample covariance matrix; part "summary" (the default) a row per component with its eigenvalue, variance ratio and cumulative ratio, "loadings" the unit eigenvectors as columns, "scores" each row\'s projection, aligned with the data (blank for a row left out); each component signed so its largest loading is positive; names from the first row when has_header is TRUE; spills (not an Excel function)',
    examples: ["PCA(B2:E100)", 'PCA(B2:E100, 2, TRUE, "loadings")', 'PCA(B1:E100, 2, TRUE, "scores", TRUE)'],
  },
  {
    name: "FACTOR.ANALYSIS",
    handler: factorHandler,
    minArgs: 2,
    maxArgs: 5,
    description:
      'Exploratory factor analysis of the rows holding a number in every column, by principal-axis factoring of the correlation matrix as statsmodels\' Factor: rotation "varimax" (the default), "promax" or "none"; part "loadings" (the default) variables × factors, "communality" or "uniqueness" a value per variable; each factor signed so its largest loading is positive; #NUM! when the fit does not settle; names from the first row when has_header is TRUE; spills (not an Excel function)',
    examples: ["FACTOR.ANALYSIS(B2:G200, 2)", 'FACTOR.ANALYSIS(B1:G200, 2, "promax", "loadings", TRUE)', 'FACTOR.ANALYSIS(B2:G200, 2, , "communality")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
