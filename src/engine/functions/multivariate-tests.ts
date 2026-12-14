/**
 * MVNORM.DIST, MVT.DIST, HOTELLING.TEST, BOXM.TEST and MAUCHLY.TEST: not Excel or Google Sheets
 * functions; scipy's multivariate_normal.pdf and multivariate_t.pdf, and pingouin's multivariate_ttest,
 * box_m and sphericity. The rules live in multivariate-density-math.ts and multivariate-tests-math.ts;
 * the answers are laid out in multivariate-layout-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { firstErrorCell } from "./completeRows";
import { labelCodes, longData } from "./long-data-math";
import { matrixArg } from "./matrix";
import type { Matrix } from "./matrix-math";
import { densityPoints, densityColumn, groupedRows, hotellingTable, chiSquareTable, pairedRows } from "./multivariate-layout-math";
import { normalDensities, studentDensities } from "./multivariate-density-math";
import { boxM, hotellingOneSample, hotellingPaired, hotellingTwoSample, mauchly } from "./multivariate-tests-math";
import { lineArg } from "./repeated-measures";
import { allRead, booleanArg, cellGrid, isLeftOut, numberArg, type Read } from "./table-args";

/** The numbers of a data argument, a row per observation; a row with a blank left out. */
function observationsArg(args: string[], context: FunctionContext, index: number, hasHeader = false): Read<number[][]> {
  const cells = cellGrid(args, context, index);
  const data = longData(hasHeader ? cells.slice(1) : cells, []);
  return isSpreadsheetErrorValue(data) ? data : data.numbers;
}

const MATRIX_ARGS = [0, 1, 2];

/** A matrix argument's first error cell, read from a range's stored cells when it has them, so that a range
 *  reaching far past the sheet is not laid out blank by blank. */
function errorCellOf(args: string[], context: FunctionContext, index: number): SpreadsheetError | undefined {
  const arg = requiredArg(context, args, index);
  const sparse = isSoleReference(arg) ? context.getSparseRangeValues?.(arg) : null;
  return sparse ? sparse.values.find(isSpreadsheetErrorValue) : firstErrorCell(cellGrid(args, context, index));
}

/** The matrices of the first three arguments: points, centre and covariance (or shape); an error cell in
 *  any of them is the answer before any is read as numbers. */
function matricesArg(args: string[], context: FunctionContext): Read<Matrix[]> {
  const failed = MATRIX_ARGS.reduce<SpreadsheetError | undefined>((found, index) => found ?? errorCellOf(args, context, index), undefined);
  return failed ?? allRead(MATRIX_ARGS.map((index) => matrixArg(args, context, index)));
}

// MVNORM.DIST(x, mean, cov)
const normalHandler: FunctionHandler = (args, context) => {
  const matrices = matricesArg(args, context);
  if (isSpreadsheetErrorValue(matrices)) return matrices;
  const [x = [], mean = [], covariance = []] = matrices;
  const points = densityPoints(x, mean, covariance);
  return isSpreadsheetErrorValue(points) ? points : densityColumn(normalDensities(points, mean.flat(), covariance));
};

// MVT.DIST(x, location, shape, df)
const studentHandler: FunctionHandler = (args, context) => {
  const matrices = matricesArg(args, context);
  if (isSpreadsheetErrorValue(matrices)) return matrices;
  const df = numberArg(args, context, 3);
  if (isSpreadsheetErrorValue(df)) return df;
  const [x = [], location = [], shape = []] = matrices;
  const points = densityPoints(x, location, shape);
  return isSpreadsheetErrorValue(points) ? points : densityColumn(studentDensities(points, location.flat(), shape, df));
};

/** The two-sample test, or with a Y of one row the one-sample test against it; Y's form and both widths
 *  are read as written, before rows with a blank are left out. */
function againstY(x: number[][], args: string[], context: FunctionContext): ReturnType<typeof hotellingTwoSample> {
  const cells = cellGrid(args, context, 1);
  if ((cells[0]?.length ?? 0) !== (cellGrid(args, context, 0)[0]?.length ?? 0)) return NA_ERROR;
  const y = observationsArg(args, context, 1);
  if (isSpreadsheetErrorValue(y)) return y;
  if (cells.length > 1) return hotellingTwoSample(x, y);
  const [mu] = y;
  return mu ? hotellingOneSample(x, mu) : NA_ERROR;
}

/** HOTELLING.TEST's test: one-sample against 0 or a row mu, paired, or two-sample. */
function hotellingTest(args: string[], context: FunctionContext): ReturnType<typeof hotellingTwoSample> {
  const paired = booleanArg(args, context, 2);
  if (isSpreadsheetErrorValue(paired)) return paired;
  if (paired && !isLeftOut(args, 1)) {
    const rows = pairedRows(cellGrid(args, context, 0), cellGrid(args, context, 1));
    return isSpreadsheetErrorValue(rows) ? rows : hotellingPaired(rows.x, rows.y);
  }
  const x = observationsArg(args, context, 0);
  if (isSpreadsheetErrorValue(x)) return x;
  if (isLeftOut(args, 1))
    return hotellingOneSample(
      x,
      (x[0] ?? []).map(() => 0),
    );
  return againstY(x, args, context);
}

// HOTELLING.TEST(X, [Y or mu], [paired])
const hotellingHandler: FunctionHandler = (args, context) => {
  const failed = firstErrorCell(cellGrid(args, context, 0)) ?? (isLeftOut(args, 1) ? undefined : firstErrorCell(cellGrid(args, context, 1)));
  if (failed) return failed;
  return hotellingTable(hotellingTest(args, context));
};

// BOXM.TEST(data, groups, [has_header]): read as MANOVA reads its arguments, errors in header rows included.
const boxMHandler: FunctionHandler = (args, context) => {
  const failed = firstErrorCell(cellGrid(args, context, 0)) ?? firstErrorCell(cellGrid(args, context, 1));
  if (failed) return failed;
  const hasHeader = booleanArg(args, context, 2);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const groups = lineArg(args, context, 1);
  if (isSpreadsheetErrorValue(groups)) return groups;
  const cells = cellGrid(args, context, 0);
  const data = hasHeader ? longData(cells.slice(1), [groups.slice(1)]) : longData(cells, [groups]);
  if (isSpreadsheetErrorValue(data)) return data;
  const { codes, count } = labelCodes(data.labels[0] ?? []);
  return chiSquareTable(boxM(groupedRows(data.numbers, codes, count)));
};

// MAUCHLY.TEST(data, [has_header]): as ANOVA.RM, an error cell in the header row is the answer too.
const mauchlyHandler: FunctionHandler = (args, context) => {
  const failed = firstErrorCell(cellGrid(args, context, 0));
  if (failed) return failed;
  const hasHeader = booleanArg(args, context, 1);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const rows = observationsArg(args, context, 0, hasHeader);
  return isSpreadsheetErrorValue(rows) ? rows : chiSquareTable(mauchly(rows));
};

[
  {
    name: "MVNORM.DIST",
    handler: normalHandler,
    minArgs: 3,
    maxArgs: 3,
    description:
      "The multivariate normal density at each row of x, as scipy's multivariate_normal.pdf(x, mean, cov): cov must be positive definite (#NUM! otherwise, as MCHOLESKY decides); spills a column, one density per point (not an Excel function)",
    examples: ["MVNORM.DIST({1,2}, {0,0}, {1,0.5;0.5,1})", "MVNORM.DIST(B2:C20, E2:F2, H2:I3)"],
  },
  {
    name: "MVT.DIST",
    handler: studentHandler,
    minArgs: 4,
    maxArgs: 4,
    description:
      "The multivariate Student t density at each row of x with df degrees of freedom, as scipy's multivariate_t.pdf(x, loc, shape, df): shape must be positive definite; spills a column, one density per point (not an Excel function)",
    examples: ["MVT.DIST({1,2}, {0,0}, {1,0.5;0.5,1}, 4)"],
  },
  {
    name: "HOTELLING.TEST",
    handler: hotellingHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "Hotelling's T² test, as pingouin's multivariate_ttest: X alone tests that its column means are 0, a one-row Y that they are Y, a Y of several rows that X and Y have the same means (pooled covariance), paired TRUE on the row differences; spills T2, F, df1, df2 and pvalue (not an Excel function)",
    examples: ["HOTELLING.TEST(B2:D40, F2:H45)", "HOTELLING.TEST(B2:D40, {37.5,70,5})"],
  },
  {
    name: "BOXM.TEST",
    handler: boxMHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      "Box's M test that every group has the same covariance matrix (MANOVA's assumption), as pingouin's box_m: data a row per observation, groups its labels; spills chisq, df and pvalue; has_header TRUE skips the first row (not an Excel function)",
    examples: ["BOXM.TEST(B2:D61, A2:A61)"],
  },
  {
    name: "MAUCHLY.TEST",
    handler: mauchlyHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Mauchly's test of sphericity (ANOVA.RM's assumption), as pingouin's sphericity: data a row per subject and a column per condition, three or more; spills W, chisq, df and pvalue; has_header TRUE skips the first row (not an Excel function)",
    examples: ["MAUCHLY.TEST(B2:E30)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
