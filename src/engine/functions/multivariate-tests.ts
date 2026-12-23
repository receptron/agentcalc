/**
 * MVNORM.DIST, MVT.DIST, HOTELLING.TEST, BOXM.TEST and MAUCHLY.TEST: not Excel or Google Sheets
 * functions; scipy's multivariate_normal and multivariate_t (pdf, and cdf with cumulative TRUE), and pingouin's
 * multivariate_ttest, box_m and sphericity. The rules live in multivariate-density-math.ts,
 * multivariate-cdf-math.ts and multivariate-tests-math.ts;
 * the answers are laid out in multivariate-layout-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { firstErrorCell } from "./completeRows";
import { labelCodes, longData } from "./long-data-math";
import type { Matrix } from "./matrix-math";
import { densityPoints, densityColumn, groupedRows, hotellingTable, chiSquareTable, pairedRows } from "./multivariate-layout-math";
import { normalCdfs, studentCdfs } from "./multivariate-cdf-math";
import { normalDensities, studentDensities } from "./multivariate-density-math";
import { boxM, hotellingOneSample, hotellingPaired, hotellingTwoSample, mauchly } from "./multivariate-tests-math";
import { blockFirstError } from "./cellBlock";
import { laidOutRows, oversizedLineOf } from "./oversizedBlock";
import { allRead, booleanArg, cellGrid, cellGridUnlessOversized, isLeftOut, numberArg, type Read } from "./table-args";

// Each argument is read once and its cells reused, so that a volatile expression cannot answer one way when
// its form is checked and another when its numbers are read.

/** The numbers of a data argument's cells, a row per observation; a row with a blank left out. */
function observationsOf(cells: CellArray, hasHeader = false): Read<number[][]> {
  const data = longData(hasHeader ? cells.slice(1) : cells, []);
  return isSpreadsheetErrorValue(data) ? data : data.numbers;
}

/** One column or one row of cells, in order, as MANOVA reads its groups; #VALUE! for a block of both. */
const lineOf = (grid: CellArray): Read<CellValue[]> => (grid.length === 1 || grid.every((row) => row.length === 1) ? grid.flat() : VALUE_ERROR);

const MATRIX_ARGS = [0, 1, 2];

/** A matrix argument read once: its first error cell, and its cells unless it is a range reaching past the
 *  sheet, which is read from its stored cells (a blank there makes it #VALUE!) rather than laid out. */
interface MatrixCells {
  error: SpreadsheetError | undefined;
  cells: CellArray | undefined;
}

function matrixCellsOf(args: string[], context: FunctionContext, index: number): MatrixCells {
  const arg = requiredArg(context, args, index);
  const sparse = isSoleReference(arg) ? context.getSparseRangeValues?.(arg) : null;
  if (sparse) return { error: sparse.values.find(isSpreadsheetErrorValue), cells: undefined };
  const cells = cellGrid(args, context, index);
  return { error: firstErrorCell(cells), cells };
}

/** The cells as numbers, #VALUE! for anything else, as MMULT reads a matrix. */
function numericMatrix(cells: CellArray | undefined): Read<Matrix> {
  const numbers = (cells ?? []).map((row) => row.filter((cell): cell is number => typeof cell === "number"));
  const whole = cells !== undefined && numbers.every((row, at) => row.length === (cells[at]?.length ?? 0));
  return whole ? numbers : VALUE_ERROR;
}

/** The first three arguments read once: points, centre and covariance (or shape). An error cell in any of them
 *  is the answer, and no argument after it is evaluated. */
function scannedMatrices(args: string[], context: FunctionContext): Read<MatrixCells[]> {
  const reads = MATRIX_ARGS.reduce<MatrixCells[]>(
    (done, index) => (done.some((read) => read.error) ? done : [...done, matrixCellsOf(args, context, index)]),
    [],
  );
  return reads.find((read) => read.error)?.error ?? reads;
}

/** The scanned arguments as numbers, read only once every argument's error cells have had their turn. */
const matricesOf = (reads: readonly MatrixCells[]): Read<Matrix[]> => allRead(reads.map((read) => numericMatrix(read.cells)));

// MVNORM.DIST(x, mean, cov, [cumulative])
const normalHandler: FunctionHandler = (args, context) => {
  const reads = scannedMatrices(args, context);
  if (isSpreadsheetErrorValue(reads)) return reads;
  const cumulative = booleanArg(args, context, 3);
  if (isSpreadsheetErrorValue(cumulative)) return cumulative;
  const matrices = matricesOf(reads);
  if (isSpreadsheetErrorValue(matrices)) return matrices;
  const [x = [], mean = [], covariance = []] = matrices;
  const points = densityPoints(x, mean, covariance);
  if (isSpreadsheetErrorValue(points)) return points;
  return densityColumn((cumulative ? normalCdfs : normalDensities)(points, mean.flat(), covariance));
};

// MVT.DIST(x, location, shape, df, [cumulative])
const studentHandler: FunctionHandler = (args, context) => {
  const reads = scannedMatrices(args, context);
  if (isSpreadsheetErrorValue(reads)) return reads;
  const df = numberArg(args, context, 3);
  if (isSpreadsheetErrorValue(df)) return df;
  const cumulative = booleanArg(args, context, 4);
  if (isSpreadsheetErrorValue(cumulative)) return cumulative;
  const matrices = matricesOf(reads);
  if (isSpreadsheetErrorValue(matrices)) return matrices;
  const [x = [], location = [], shape = []] = matrices;
  const points = densityPoints(x, location, shape);
  if (isSpreadsheetErrorValue(points)) return points;
  return densityColumn((cumulative ? studentCdfs : studentDensities)(points, location.flat(), shape, df));
};

/** The two-sample test, or with a Y of one row the one-sample test against it; Y's form and both widths
 *  are read as written, before rows with a blank are left out. */
function againstY(x: number[][], xCells: CellArray, yCells: CellArray): ReturnType<typeof hotellingTwoSample> {
  if ((yCells[0]?.length ?? 0) !== (xCells[0]?.length ?? 0)) return NA_ERROR;
  const y = observationsOf(yCells);
  if (isSpreadsheetErrorValue(y)) return y;
  if (yCells.length > 1) return hotellingTwoSample(x, y);
  const [mu] = y;
  return mu ? hotellingOneSample(x, mu) : NA_ERROR;
}

/** HOTELLING.TEST's test: one-sample against 0 or a row mu, paired, or two-sample. */
function hotellingTest(xCells: CellArray, yCells: CellArray | undefined, paired: boolean): ReturnType<typeof hotellingTwoSample> {
  if (paired && yCells) {
    const rows = pairedRows(xCells, yCells);
    return isSpreadsheetErrorValue(rows) ? rows : hotellingPaired(rows.x, rows.y);
  }
  const x = observationsOf(xCells);
  if (isSpreadsheetErrorValue(x)) return x;
  return yCells
    ? againstY(x, xCells, yCells)
    : hotellingOneSample(
        x,
        (x[0] ?? []).map(() => 0),
      );
}

// HOTELLING.TEST(X, [Y or mu], [paired])
const hotellingHandler: FunctionHandler = (args, context) => {
  const xBlock = cellGridUnlessOversized(args, context, 0);
  const xFailed = blockFirstError(xBlock);
  if (xFailed) return xFailed;
  const yBlock = isLeftOut(args, 1) ? undefined : cellGridUnlessOversized(args, context, 1);
  const yFailed = yBlock ? blockFirstError(yBlock) : undefined;
  if (yFailed) return yFailed;
  const paired = booleanArg(args, context, 2);
  if (isSpreadsheetErrorValue(paired)) return hotellingTable(paired);
  const [xCells, yCells] = [laidOutRows(xBlock), yBlock && laidOutRows(yBlock)];
  if (isSpreadsheetErrorValue(xCells)) return xCells;
  if (isSpreadsheetErrorValue(yCells)) return yCells;
  return hotellingTable(hotellingTest(xCells, yCells, paired));
};

// BOXM.TEST(data, groups, [has_header]): read as MANOVA reads its arguments, errors in header rows included.
const boxMHandler: FunctionHandler = (args, context) => {
  const dataBlock = cellGridUnlessOversized(args, context, 0);
  const dataFailed = blockFirstError(dataBlock);
  if (dataFailed) return dataFailed;
  const groupBlock = cellGridUnlessOversized(args, context, 1);
  const groupsFailed = blockFirstError(groupBlock);
  if (groupsFailed) return groupsFailed;
  const hasHeader = booleanArg(args, context, 2);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const groups = oversizedLineOf(groupBlock, lineOf);
  if (isSpreadsheetErrorValue(groups)) return groups;
  const cells = laidOutRows(dataBlock);
  if (isSpreadsheetErrorValue(cells)) return cells;
  const data = hasHeader ? longData(cells.slice(1), [groups.slice(1)]) : longData(cells, [groups]);
  if (isSpreadsheetErrorValue(data)) return data;
  const { codes, count } = labelCodes(data.labels[0] ?? []);
  return chiSquareTable(boxM(groupedRows(data.numbers, codes, count)));
};

// MAUCHLY.TEST(data, [has_header]): as ANOVA.RM, an error cell in the header row is the answer too.
const mauchlyHandler: FunctionHandler = (args, context) => {
  const block = cellGridUnlessOversized(args, context, 0);
  const failed = blockFirstError(block);
  if (failed) return failed;
  const hasHeader = booleanArg(args, context, 1);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const cells = laidOutRows(block);
  const rows = isSpreadsheetErrorValue(cells) ? cells : observationsOf(cells, hasHeader);
  return isSpreadsheetErrorValue(rows) ? rows : chiSquareTable(mauchly(rows));
};

[
  {
    name: "MVNORM.DIST",
    handler: normalHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      "The multivariate normal density at each row of x, as scipy's multivariate_normal.pdf(x, mean, cov), or with cumulative TRUE P(X ≤ x), as multivariate_normal.cdf: cov must be positive definite (#NUM! otherwise, as MCHOLESKY decides); spills a column, one value per point (not an Excel function)",
    examples: ["MVNORM.DIST({1,2}, {0,0}, {1,0.5;0.5,1})", "MVNORM.DIST(B2:C20, E2:F2, H2:I3)", "MVNORM.DIST({1,2,0}, {0,0,0}, H2:J4, TRUE)"],
  },
  {
    name: "MVT.DIST",
    handler: studentHandler,
    minArgs: 4,
    maxArgs: 5,
    description:
      "The multivariate Student t density at each row of x with df degrees of freedom, as scipy's multivariate_t.pdf(x, loc, shape, df), or with cumulative TRUE P(X ≤ x), as multivariate_t.cdf: shape must be positive definite; spills a column, one value per point (not an Excel function)",
    examples: ["MVT.DIST({1,2}, {0,0}, {1,0.5;0.5,1}, 4)", "MVT.DIST({1,2}, {0,0}, {1,0.5;0.5,1}, 4, TRUE)"],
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
