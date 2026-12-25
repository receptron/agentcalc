/**
 * MIXEDLM and MIXEDLM.RANDOM: not Excel or Google Sheets functions; statsmodels' Gaussian linear mixed
 * model (`MixedLM(y, add_constant(X), groups, exog_re=Z).fit(reml=True)`), a random intercept per group and
 * optionally random slopes on the random_x columns. The data are read here and in long-data-math.ts; the
 * likelihood, fit and tables live in the mixedlm-*-math.ts files.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";
import { sortedLabels } from "./classification-metrics-math";
import { longData } from "./long-data-math";
import type { Label } from "./metric-pairs-math";
import { fitMixed, type MixedFit } from "./mixedlm-fit-math";
import type { MixedDesign } from "./mixedlm-likelihood-math";
import { mixedTable, randomEffectsTable, type MixedNames } from "./mixedlm-table-math";
import { booleanArg, cellGridUnlessOversized, isLeftOut } from "./table-args";
import { blockFirstError, blockHeight, isSparse, type CellBlock } from "./cellBlock";

type Read<T> = T | SpreadsheetError;

const RANDOM_AT = 3;
const REML_AT = 4;
const HEADER_AT = 5;

interface Model {
  design: MixedDesign;
  fit: MixedFit;
  names: MixedNames;
  labels: Label[];
}

/** The groups in SORT's order, each with its row indexes. */
function groupMembers(labels: readonly Label[]): { order: Label[]; members: number[][] } {
  const order = sortedLabels(labels);
  const at = new Map(order.map((label, index) => [cellIdentity(label), index]));
  const members = order.map((): number[] => []);
  labels.forEach((label, row) => members[at.get(cellIdentity(label)) ?? 0]?.push(row));
  return { order, members };
}

/** The tables of known_y (a column), known_x, groups (a column) and random_x, and has_header: the first
 *  error cell in argument order (header rows included), then has_header's error, then the heights equal
 *  (#N/A else) and y and groups single columns (#VALUE! else). */
function readGrids(args: string[], context: FunctionContext): Read<{ grids: CellBlock[]; hasHeader: boolean }> {
  const grids = [0, 1, 2].map((index) => cellGridUnlessOversized(args, context, index));
  const all = isLeftOut(args, RANDOM_AT) ? grids : [...grids, cellGridUnlessOversized(args, context, RANDOM_AT)];
  const failed = all.map(blockFirstError).find((error) => error !== undefined);
  if (failed) return failed;
  const hasHeader = booleanArg(args, context, HEADER_AT);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  if ([all[0], all[2]].some((grid) => grid !== undefined && !isOneColumn(grid))) return VALUE_ERROR;
  return all.every((grid) => blockHeight(grid) === blockHeight(all[0] ?? [])) ? { grids: all, hasHeader } : NA_ERROR;
}

/** Whether every row of the block is one cell wide; a block too large to lay out never is. */
const isOneColumn = (grid: CellBlock): boolean => !isSparse(grid) && grid.every((row) => row.length === 1);

const isLaidOut = (grids: readonly CellBlock[]): grids is CellValue[][][] => !grids.some(isSparse);

const namesFrom = (header: readonly CellValue[] | undefined, count: number, prefix: string, hasHeader: boolean): CellValue[] =>
  Array.from({ length: count }, (_, index) => (hasHeader ? (header?.[index] ?? "") : `${prefix}${index + 1}`));

/** The design over the complete rows, the groups in sorted order. */
function designOf(grids: CellValue[][][], reml: boolean): Read<{ design: MixedDesign; labels: Label[] }> {
  const [yGrid = [], xGrid = [], groupGrid = [], zGrid = []] = grids;
  const width = xGrid[0]?.length ?? 0;
  const data = longData(
    yGrid.map((row, i) => row.concat(xGrid[i] ?? [], zGrid[i] ?? [])),
    [groupGrid.map((row) => row[0] ?? "")],
  );
  if (isSpreadsheetErrorValue(data)) return data;
  const { order, members } = groupMembers(data.labels[0] ?? []);
  const design: MixedDesign = {
    ys: data.numbers.map((row) => row[0] ?? 0),
    xs: data.numbers.map((row) => [1].concat(row.slice(1, 1 + width))),
    zs: data.numbers.map((row) => [1].concat(row.slice(1 + width))),
    groups: members,
    reml,
  };
  return { design, labels: order };
}

/** The fixed and random effects' names: the x and random_x headers, or x1… and z1…. */
const namesOf = (grids: readonly CellValue[][][], hasHeader: boolean): MixedNames => ({
  fixed: ["const", ...namesFrom(grids[1]?.[0], grids[1]?.[0]?.length ?? 0, "x", hasHeader)],
  random: ["Group", ...namesFrom(grids[3]?.[0], grids[3]?.[0]?.length ?? 0, "z", hasHeader).map(String)],
});

/** The model of the arguments: read, coded and fitted. */
function model(args: string[], context: FunctionContext): Read<Model> {
  const readArguments = readGrids(args, context);
  if (isSpreadsheetErrorValue(readArguments)) return readArguments;
  const { grids, hasHeader } = readArguments;
  const reml = booleanArg(args, context, REML_AT, true);
  if (isSpreadsheetErrorValue(reml)) return reml;
  if (!isLaidOut(grids)) return NUM_ERROR;
  const read = designOf(
    grids.map((grid) => (hasHeader ? grid.slice(1) : grid)),
    reml,
  );
  if (isSpreadsheetErrorValue(read)) return read;
  const fit = fitMixed(read.design);
  if (isSpreadsheetErrorValue(fit)) return fit;
  return { ...read, fit, names: namesOf(grids, hasHeader) };
}

// MIXEDLM(known_y, known_x, groups, [random_x], [reml], [has_header])
const mixedHandler: FunctionHandler = (args, context) => {
  const read = model(args, context);
  return isSpreadsheetErrorValue(read) ? read : mixedTable(read.design, read.fit, read.names);
};

// MIXEDLM.RANDOM(known_y, known_x, groups, [random_x], [reml], [has_header])
const randomHandler: FunctionHandler = (args, context) => {
  const read = model(args, context);
  return isSpreadsheetErrorValue(read) ? read : randomEffectsTable(read.fit, read.labels, read.names);
};

const MIXED_FUNCTIONS = [
  {
    name: "MIXEDLM",
    handler: mixedHandler,
    description:
      "Linear mixed-effects model as statsmodels' MixedLM: y on a constant and the x columns, with a random intercept per group and random slopes on the random_x columns, fitted by REML (reml FALSE for maximum likelihood); spills the fixed effects with Std.Err., z, P>|z| and the 95% interval, then the random-effects variances and covariances with their Std.Err., the scale (residual variance), the (restricted) log-likelihood, the observations and the groups. A variance at the boundary is answered as 0, as statsmodels reports it with a warning; a single group is #DIV/0!, a fit that does not converge #NUM! (not an Excel function)",
    examples: ["MIXEDLM(C2:C61, D2:D61, A2:A61)", "MIXEDLM(C1:C61, D1:E61, A1:A61, D1:D61, TRUE, TRUE)"],
  },
  {
    name: "MIXEDLM.RANDOM",
    handler: randomHandler,
    description:
      "The predicted random effects (BLUPs) of MIXEDLM's model, as statsmodels' random_effects: a header of the effects (Group for the intercept, then the random_x columns), then a row per group in sorted order with its label and predicted effects (not an Excel function)",
    examples: ["MIXEDLM.RANDOM(C2:C61, D2:D61, A2:A61)", "MIXEDLM.RANDOM(C2:C61, D2:D61, A2:A61, D2:D61)"],
  },
];

MIXED_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", minArgs: 3, maxArgs: 6, spills: true }));
