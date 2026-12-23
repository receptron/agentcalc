/**
 * ANOVA.RM and MANOVA: not Excel or Google Sheets functions; statsmodels' repeated-measures analysis of
 * variance (`AnovaRM(data, depvar, subject, within).fit()`, balanced designs) and one-way multivariate
 * analysis of variance (`MANOVA.from_formula("y1 + … ~ C(g)").mv_test()`), over data in long format. The
 * data are read in long-data-math.ts; the rules live in anova-rm-math.ts and manova-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { repeatedMeasuresTable } from "./anova-rm-math";
import { blockFirstError, type CellBlock } from "./cellBlock";
import { labelCodes, longData } from "./long-data-math";
import { manovaTable } from "./manova-math";
import { laidOutRows, oversizedLineOf } from "./oversizedBlock";
import { booleanArg, cellGridUnlessOversized, isLeftOut } from "./table-args";

type Read<T> = T | SpreadsheetError;

const RM_HEADER_AT = 4;
const MANOVA_HEADER_AT = 2;
const DEFAULT_NAMES = ["within1", "within2"];

/** A grid's cells as one column or one row, in order; #VALUE! for a block of both. */
const lineOf = (grid: CellValue[][]): Read<CellValue[]> => (grid.length === 1 || grid.every((row) => row.length === 1) ? grid.flat() : VALUE_ERROR);

/** The grids as lines, or the first that is not one. */
function linesOf(grids: readonly CellBlock[]): Read<CellValue[][]> {
  const lines = grids.map((grid) => oversizedLineOf(grid, lineOf));
  return lines.find(isSpreadsheetErrorValue) ?? lines.filter((line): line is CellValue[] => !isSpreadsheetErrorValue(line));
}

/** The data arguments at `indexes`, each read once. */
const gridsAt = (args: string[], context: FunctionContext, indexes: readonly number[]): CellBlock[] =>
  indexes.map((index) => cellGridUnlessOversized(args, context, index));

/** The first error cell of the data grids, header rows included, in argument order: it comes before an error in
 *  has_header or a range of the wrong shape. */
const firstDataError = (grids: readonly CellBlock[]): SpreadsheetError | undefined => grids.map(blockFirstError).find((error) => error !== undefined);

/** The effect names: the within lines' first cells under a header, else within1 and within2. */
const effectNames = (withinLines: readonly CellValue[][], hasHeader: boolean): string[] =>
  withinLines.map((line, index) => (hasHeader ? String(line[0] ?? "") : (DEFAULT_NAMES[index] ?? "")));

// ANOVA.RM(values, subjects, within1, [within2], [has_header])
const repeatedMeasuresHandler: FunctionHandler = (args, context) => {
  const grids = gridsAt(args, context, isLeftOut(args, 3) ? [0, 1, 2] : [0, 1, 2, 3]);
  const failed = firstDataError(grids);
  if (failed) return failed;
  const hasHeader = booleanArg(args, context, RM_HEADER_AT);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const lines = linesOf(grids);
  if (isSpreadsheetErrorValue(lines)) return lines;
  const names = effectNames(lines.slice(2), hasHeader);
  const [values = [], ...labelLists] = lines.map((line) => (hasHeader ? line.slice(1) : line));
  const data = longData(
    values.map((value) => [value]),
    labelLists,
  );
  if (isSpreadsheetErrorValue(data)) return data;
  const [subjects = [], ...within] = data.labels;
  return repeatedMeasuresTable({ values: data.numbers.map((row) => row[0] ?? 0), subjects, within }, names);
};

// MANOVA(responses, groups, [has_header])
const manovaHandler: FunctionHandler = (args, context) => {
  const [responseBlock = [], groupGrid = []] = gridsAt(args, context, [0, 1]);
  const failed = firstDataError([responseBlock, groupGrid]);
  if (failed) return failed;
  const hasHeader = booleanArg(args, context, MANOVA_HEADER_AT);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const groups = oversizedLineOf(groupGrid, lineOf);
  if (isSpreadsheetErrorValue(groups)) return groups;
  const responses = laidOutRows(responseBlock);
  if (isSpreadsheetErrorValue(responses)) return responses;
  const data = hasHeader ? longData(responses.slice(1), [groups.slice(1)]) : longData(responses, [groups]);
  if (isSpreadsheetErrorValue(data)) return data;
  const { codes, count } = labelCodes(data.labels[0] ?? []);
  return manovaTable(data.numbers, codes, count);
};

const REPEATED_MEASURES_FUNCTIONS = [
  {
    name: "ANOVA.RM",
    handler: repeatedMeasuresHandler,
    minArgs: 3,
    maxArgs: 5,
    description:
      "Repeated-measures (within-subject) analysis of variance as statsmodels' AnovaRM: data in long format, a value, its subject and its level of one or two within factors per row; spills F Value, Num DF, Den DF and Pr > F per effect, each tested against its interaction with the subject. A subject missing a cell or observed twice in one is #N/A (balanced designs only); with has_header the within columns' headers name the effects (not an Excel function)",
    examples: ["ANOVA.RM(D2:D31, A2:A31, B2:B31)", "ANOVA.RM(D1:D41, A1:A41, B1:B41, C1:C41, TRUE)"],
  },
  {
    name: "MANOVA",
    handler: manovaHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      "One-way multivariate analysis of variance as statsmodels' MANOVA mv_test: a column per response, a group label per row; spills Wilks' lambda, Pillai's trace, the Hotelling-Lawley trace and Roy's greatest root with Value, Num DF, Den DF, F Value and Pr > F. A singular error matrix (collinear responses, or fewer error degrees of freedom than responses) is #NUM! (not an Excel function)",
    examples: ["MANOVA(B2:D40, A2:A40)", "MANOVA(B1:C30, A1:A30, TRUE)"],
  },
];

REPEATED_MEASURES_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
