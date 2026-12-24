/**
 * IV2SLS and PANELOLS: not Excel or Google Sheets functions; linearmodels' two-stage least squares and
 * panel within (fixed-effects) estimator, each spilling a summary laid out as OLS's. The arguments are
 * read here; the rules live in iv2sls-math.ts, panel-ols-math.ts and panel-within-math.ts.
 */

import { isRangeNumber } from "../numericCoercion";
import { functionRegistry, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
import { transpose } from "./array-functions-math";
import { blockHeight, isSparse, type CellBlock } from "./cellBlock";
import { firstErrorCell } from "./completeRows";
import { clusterGroups } from "./covariance-spec-math";
import type { PanelCovariance } from "./full-rank-fit-math";
import { ivSummary } from "./iv2sls-math";
import { panelSummary } from "./panel-ols-math";
import { booleanArg, cellGridUnlessOversized, isLeftOut, type Read } from "./table-args";
import { firstErrorPast } from "./oversizedBlock";
import { wordArg } from "./wordArg";

type CovWord = "unadjusted" | "robust" | "clustered";
const COV_TYPES: readonly CovWord[] = ["unadjusted", "robust", "clustered"];

/** A table's columns as numbers and their names (the header row's, or prefix1, prefix2, …): an error
 *  cell is that error, any other cell that is not a number #VALUE!. */
export interface Columns {
  columns: number[][];
  names: CellValue[];
}

function numberColumns(grid: CellValue[][], hasHeader: boolean, prefix: string): Read<Columns> {
  const body = hasHeader ? grid.slice(1) : grid;
  const failed = firstErrorCell(body);
  if (failed) return failed;
  if (!body.flat().every(isRangeNumber)) return VALUE_ERROR;
  const width = grid[0]?.length ?? 0;
  const names = Array.from({ length: width }, (_, col): CellValue => (hasHeader ? (grid[0]?.[col] ?? "") : `${prefix}${col + 1}`));
  return { columns: names.map((_, col) => body.map((row) => toNumber(row[col] ?? 0))), names };
}

/** Where y lies: its observations' count, whether a header comes first, and whether y is a row (every
 *  other range then laid out in rows too, as OLS reads them). */
export interface Shape {
  height: number;
  hasHeader: boolean;
  isRow: boolean;
}

/** The range at `at`, in columns: transposed when y is a row; a reference too large to lay out kept as its stored cells. */
function orientedBlock(args: string[], context: FunctionContext, at: number, isRow: boolean): CellBlock {
  const block = cellGridUnlessOversized(args, context, at);
  return isRow && !isSparse(block) ? transpose(block) : block;
}

/** A block too large to lay out's height in y's orientation: its width when y is a row. */
const orientedHeight = (block: SparseGrid, shape: Shape): number => (shape.isRow ? block.columns : blockHeight(block));

/** Columns too large to lay out, as tall as y (#N/A otherwise): their first error cell below the header, else `capped`. */
const oversizedColumns = (block: SparseGrid, shape: Shape, capped: SpreadsheetError): SpreadsheetError =>
  orientedHeight(block, shape) === shape.height ? (firstErrorPast(block, shape.hasHeader ? 1 : 0, shape.isRow) ?? capped) : NA_ERROR;

/** A label column (entities, periods, groups) as group indexes: not one column is #VALUE!. */
function labelColumn(grid: CellValue[][], hasHeader: boolean): Read<{ groups: number[]; count: number }> {
  if (grid.some((row) => row.length !== 1)) return VALUE_ERROR;
  return clusterGroups((hasHeader ? grid.slice(1) : grid).map((row) => row[0] ?? ""));
}

/** The argument at `at` as columns of the same height as y (#N/A otherwise); left out, none. A block too large to lay out
 *  answers `capped` after those checks: #NUM!, the layout cap, unless the caller needs one column, which it never is. */
export function columnsAt(args: string[], context: FunctionContext, at: number, shape: Shape, prefix: string, capped = NUM_ERROR): Read<Columns> {
  if (isLeftOut(args, at)) return { columns: [], names: [] };
  const grid = orientedBlock(args, context, at, shape.isRow);
  if (isSparse(grid)) return oversizedColumns(grid, shape, capped);
  if (grid.length !== shape.height) return NA_ERROR;
  return numberColumns(grid, shape.hasHeader, prefix);
}

/** The label column at `at`, as tall as y (#N/A otherwise). */
export function labelsAt(args: string[], context: FunctionContext, at: number, shape: Shape): Read<{ groups: number[]; count: number }> {
  const grid = orientedBlock(args, context, at, shape.isRow);
  if (isSparse(grid)) return orientedHeight(grid, shape) === shape.height ? VALUE_ERROR : NA_ERROR;
  return grid.length === shape.height ? labelColumn(grid, shape.hasHeader) : NA_ERROR;
}

/** known_y: one column or one row, its name the header's or "". */
export function yAt(args: string[], context: FunctionContext, hasHeader: boolean): Read<{ ys: number[]; yName: CellValue; shape: Shape }> {
  const raw = cellGridUnlessOversized(args, context, 0);
  if (isSparse(raw)) return VALUE_ERROR;
  const isRow = raw.length === 1 && (raw[0]?.length ?? 0) > 1;
  const grid = isRow ? transpose(raw) : raw;
  if (grid.some((row) => row.length !== 1)) return VALUE_ERROR;
  const read = numberColumns(grid, hasHeader, "");
  if (isSpreadsheetErrorValue(read)) return read;
  return { ys: read.columns[0] ?? [], yName: hasHeader ? (grid[0]?.[0] ?? "") : "", shape: { height: grid.length, hasHeader, isRow } };
}

/** cov_type at `at` and its groups at `at + 1`: clustered without groups is `fallback` (#VALUE! when
 *  there is none), groups after another type #VALUE!, one cluster #DIV/0!. */
function covarianceAt(
  args: string[],
  context: FunctionContext,
  at: number,
  shape: Shape,
  fallback: Read<{ groups: number[]; count: number }>,
): Read<PanelCovariance> {
  const word: Read<CovWord> = wordArg(args, context, at, COV_TYPES, "unadjusted");
  if (isSpreadsheetErrorValue(word)) return word;
  const given = !isLeftOut(args, at + 1);
  if (word !== "clustered") return given ? VALUE_ERROR : { kind: word };
  const read = given ? labelsAt(args, context, at + 1, shape) : fallback;
  if (isSpreadsheetErrorValue(read)) return read;
  return read.count < 2 ? DIV_ZERO_ERROR : { kind: "clustered", ...read };
}

interface Labels {
  groups: number[];
  count: number;
}

/** IV2SLS's columns: exog (the constant first with const), endog and the excluded instruments, each at
 *  least one column but exog. */
function ivColumns(
  args: string[],
  context: FunctionContext,
  shape: Shape,
  withConstant: boolean,
): Read<{ exog: Columns; endog: Columns; instruments: Columns }> {
  const exog = columnsAt(args, context, 1, shape, "x");
  if (isSpreadsheetErrorValue(exog)) return exog;
  const endog = columnsAt(args, context, 2, shape, "endog");
  if (isSpreadsheetErrorValue(endog)) return endog;
  const instruments = columnsAt(args, context, 3, shape, "z");
  if (isSpreadsheetErrorValue(instruments)) return instruments;
  if (endog.columns.length === 0 || instruments.columns.length === 0) return VALUE_ERROR;
  const ones = Array.from({ length: shape.height - (shape.hasHeader ? 1 : 0) }, () => 1);
  const withOnes = withConstant ? { columns: [ones, ...exog.columns], names: ["const", ...exog.names] } : exog;
  return { exog: withOnes, endog, instruments };
}

// IV2SLS(known_y, [exog], endog, instruments, [const], [has_header], [cov_type], [groups])
const ivHandler: FunctionHandler = (args, context) => {
  const [withConstant, hasHeader] = [booleanArg(args, context, 4, true), booleanArg(args, context, 5, false)];
  if (isSpreadsheetErrorValue(withConstant)) return withConstant;
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const y = yAt(args, context, hasHeader);
  if (isSpreadsheetErrorValue(y)) return y;
  const shape = y.shape;
  const read = ivColumns(args, context, shape, withConstant);
  if (isSpreadsheetErrorValue(read)) return read;
  const type = covarianceAt(args, context, 6, shape, VALUE_ERROR);
  if (isSpreadsheetErrorValue(type)) return type;
  const names = [...read.exog.names, ...read.endog.names];
  const data = { ys: y.ys, exog: read.exog.columns, endog: read.endog.columns, instruments: read.instruments.columns, withConstant, yName: y.yName, names };
  return ivSummary(data, type);
};

/** PANELOLS's flags: entity_effects (TRUE), time_effects (FALSE) and has_header (FALSE). */
function panelFlags(args: string[], context: FunctionContext): Read<{ entityEffects: boolean; timeEffects: boolean; hasHeader: boolean }> {
  const [entityEffects, timeEffects, hasHeader] = [
    booleanArg(args, context, 4, true),
    booleanArg(args, context, 5, false),
    booleanArg(args, context, 6, false),
  ];
  if (isSpreadsheetErrorValue(entityEffects)) return entityEffects;
  if (isSpreadsheetErrorValue(timeEffects)) return timeEffects;
  return isSpreadsheetErrorValue(hasHeader) ? hasHeader : { entityEffects, timeEffects, hasHeader };
}

/** The entity column and, when given, the period column; time effects without periods are #VALUE!. */
function panelLabels(args: string[], context: FunctionContext, shape: Shape, timeEffects: boolean): Read<{ entities: Labels; times: Labels | null }> {
  const entities = labelsAt(args, context, 2, shape);
  if (isSpreadsheetErrorValue(entities)) return entities;
  if (isLeftOut(args, 3)) return timeEffects ? VALUE_ERROR : { entities, times: null };
  const times = labelsAt(args, context, 3, shape);
  return isSpreadsheetErrorValue(times) ? times : { entities, times };
}

// PANELOLS(known_y, known_x, entity, [time], [entity_effects], [time_effects], [has_header], [cov_type], [groups])
const panelHandler: FunctionHandler = (args, context) => {
  const flags = panelFlags(args, context);
  if (isSpreadsheetErrorValue(flags)) return flags;
  const y = yAt(args, context, flags.hasHeader);
  if (isSpreadsheetErrorValue(y)) return y;
  const shape = y.shape;
  const x = columnsAt(args, context, 1, shape, "x");
  if (isSpreadsheetErrorValue(x)) return x;
  if (x.columns.length === 0) return VALUE_ERROR;
  const labels = panelLabels(args, context, shape, flags.timeEffects);
  if (isSpreadsheetErrorValue(labels)) return labels;
  const type = covarianceAt(args, context, 7, shape, labels.entities);
  if (isSpreadsheetErrorValue(type)) return type;
  const effects = {
    entities: labels.entities.groups,
    entityCount: labels.entities.count,
    times: labels.times?.groups ?? null,
    timeCount: labels.times?.count ?? 0,
    ...flags,
  };
  return panelSummary({ ys: y.ys, columns: x.columns, yName: y.yName, names: x.names, effects }, type);
};

[
  {
    name: "IV2SLS",
    handler: ivHandler,
    minArgs: 4,
    maxArgs: 8,
    description:
      'Two-stage least squares as linearmodels\' IV2SLS(y, exog, endog, instruments).fit(): each coefficient (the constant first with const, then exog, then the endogenous columns) with its standard error, z, p and 95% interval, then R², adjusted R², the Wald χ² of every coefficient but the constant and its p, the observations, residual and model degrees of freedom; cov_type "unadjusted" (default), "robust" or "clustered" with a group column; fewer instruments than endogenous columns is #VALUE!; spills (not an Excel function)',
    examples: ["IV2SLS(B2:B500, C2:C500, D2:D500, E2:F500)", 'IV2SLS(B2:B500, , D2:D500, E2:F500, TRUE, FALSE, "robust")'],
  },
  {
    name: "PANELOLS",
    handler: panelHandler,
    minArgs: 3,
    maxArgs: 9,
    description:
      'Panel fixed effects (the within estimator) as linearmodels\' PanelOLS(y, X, entity_effects, time_effects).fit(): each coefficient with its standard error, t, p and 95% interval, then R², the F statistic and its p, the observations, entities, time periods and residual degrees of freedom; entity_effects TRUE and time_effects FALSE by default, no constant; cov_type "unadjusted" (default), "robust" or "clustered" (by entity, or by a group column); a regressor the effects absorb is #NUM!; spills (not an Excel function)',
    examples: [
      "PANELOLS(B2:B5000, C2:D5000, A2:A5000, G2:G5000, TRUE, TRUE)",
      'PANELOLS(B2:B5000, C2:D5000, A2:A5000, G2:G5000, TRUE, FALSE, FALSE, "clustered")',
    ],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
