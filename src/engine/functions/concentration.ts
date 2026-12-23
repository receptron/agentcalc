/**
 * GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS and RLE: not Excel functions; concentration and inequality as R's ineq
 * and PySAL's inequality measure them, ABC classes, and run lengths as R's rle. Numbers are a series read as the
 * time series functions read theirs; the rules live in concentration-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { toScalarNumber } from "../numericCoercion";
import type { SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
import { blockFirstError } from "./cellBlock";
import { alikeReferenceOf } from "./chosenArgument";
import { DIV_ZERO_ERROR, finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import {
  abcClasses,
  concentrationFailure,
  DEFAULT_ABC_CUTS,
  gini,
  herfindahl,
  isMeasurable,
  lorenzCurve,
  runLengths,
  sparseSeriesFailure,
  theil,
  type TheilKind,
} from "./concentration-math";
import { cellGrid, isGridReference, isLeftOut, numbersArg, optionalNumberArg, type Read } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";

const SECOND_AT = 1;
const LAST_CLASS_COUNT = 26;

/** A series and its second argument, read in order, then the series refused when a value is negative or infinite or all are 0. */
function measuredWith<T>(args: string[], context: FunctionContext, readSecond: (count: number) => Read<T>): Read<[Series, T]> {
  const series = numberSeries(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const second = readSecond(series.values.length);
  if (isSpreadsheetErrorValue(second)) return second;
  return concentrationFailure(series.values) ?? [series, second];
}

/** Weights paired with `count` values, each 1 when left out; none negative or infinite. */
function weightsArg(args: string[], context: FunctionContext, count: number): Read<number[]> {
  if (isLeftOut(args, SECOND_AT)) return Array.from({ length: count }, () => 1);
  const weights = numberSeries(args, context, SECOND_AT);
  if (isSpreadsheetErrorValue(weights)) return weights;
  if (weights.values.length !== count) return VALUE_ERROR;
  return weights.values.every(isMeasurable) ? weights.values : NUM_ERROR;
}

// GINI(values, [weights])
const giniHandler: FunctionHandler = (args, context) => {
  const read = measuredWith(args, context, (count) => weightsArg(args, context, count));
  if (isSpreadsheetErrorValue(read)) return read;
  const [{ values }, weights] = read;
  return weights.some((weight, at) => weight > 0 && (values[at] ?? 0) > 0) ? gini(values, weights) : DIV_ZERO_ERROR;
};

// LORENZ(values)
const lorenzHandler: FunctionHandler = (args, context) => {
  const read = measuredWith(args, context, () => null);
  return isSpreadsheetErrorValue(read) ? read : lorenzCurve(read[0].values);
};

// HHI(shares)
const hhiHandler: FunctionHandler = (args, context) => {
  const series = numberSeries(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  return series.values.every(isMeasurable) ? finiteOrNum(herfindahl(series.values)) : NUM_ERROR;
};

/** THEIL.INDEX's parameter: 0 (T) or 1 (L). */
function theilKindArg(written: string[], context: FunctionContext): Read<TheilKind> {
  const args = inPlace(written, context, SECOND_AT);
  if ((sparseReference(args, context, SECOND_AT)?.size ?? 1) > 1) return VALUE_ERROR;
  const parameter = optionalNumberArg(args, context, SECOND_AT, 0);
  if (isSpreadsheetErrorValue(parameter)) return parameter;
  return parameter === 0 || parameter === 1 ? parameter : NUM_ERROR;
}

// THEIL.INDEX(values, [parameter])
const theilHandler: FunctionHandler = (args, context) => {
  const read = measuredWith(args, context, () => theilKindArg(args, context));
  return isSpreadsheetErrorValue(read) ? read : theil(read[0].values, read[1]);
};

/** The first error among a sparse block's kept cells read as numbers, a blank cell skipped and a formula's empty text
 *  read as text. */
function firstCoercedError(sparse: SparseGrid, context: FunctionContext): SpreadsheetError | undefined {
  const isBlank = (cell: CellValue, at: number): boolean => cell === "" && !sparse.emptyText?.has(sparse.places[at] ?? -1);
  return sparse.values.map((cell, at) => (isBlank(cell, at) ? 0 : toScalarNumber(cell, context))).find(isSpreadsheetErrorValue);
}

/** ABC.CLASS's cuts: shares rising strictly within (0, 1], at most one class short of Z. */
function cutsArg(written: string[], context: FunctionContext): Read<readonly number[]> {
  if (isLeftOut(written, SECOND_AT)) return DEFAULT_ABC_CUTS;
  const args = inPlace(written, context, SECOND_AT);
  const sparse = sparseReference(args, context, SECOND_AT);
  if (sparse !== undefined && sparse.size >= LAST_CLASS_COUNT) return firstCoercedError(sparse, context) ?? NUM_ERROR;
  const cuts = numbersArg(args, context, SECOND_AT);
  if (isSpreadsheetErrorValue(cuts)) return cuts;
  const rising = cuts.every((cut, at) => cut > (cuts[at - 1] ?? 0) && cut <= 1);
  return rising && cuts.length < LAST_CLASS_COUNT ? cuts : NUM_ERROR;
}

// ABC.CLASS(values, [cuts])
const abcHandler: FunctionHandler = (args, context) => {
  const read = measuredWith(args, context, () => cutsArg(args, context));
  if (isSpreadsheetErrorValue(read)) return read;
  const [series, cuts] = read;
  return alongSeries(series, abcClasses(series.values, cuts));
};

/** A reference read as its stored cells, as the sheet keeps one reaching past the cells written, so its blank places
 *  are never laid out. */
function sparseReference(args: string[], context: FunctionContext, at: number): SparseGrid | undefined {
  if (isLeftOut(args, at)) return undefined;
  const arg = requiredArg(context, args, at).trim();
  return (isGridReference(arg) ? context.getSparseRangeValues?.(arg) : null) ?? undefined;
}

const isSeriesShape = ({ size, columns }: SparseGrid): boolean => columns === 1 || size === columns;

/** A series of numbers. A stored-cell reference answers without being laid out: no row or column is #VALUE!, as
 *  seriesArg answers it, and so is one with a blank place, after its first error. */
function numberSeries(args: string[], context: FunctionContext, at: number): Read<Series> {
  const written = inPlace(args, context, at);
  const sparse = sparseReference(written, context, at);
  if (sparse === undefined) return seriesArg(written, context, at);
  if (!isSeriesShape(sparse)) return VALUE_ERROR;
  return sparseSeriesFailure(sparse) ?? seriesArg(written, context, at);
}

/** The arguments with the one at `at` written as the reference it names (a TAKE or DROP slice read as that range, its
 *  blanks blank); as written when it names none or would answer differently if evaluated again. */
function inPlace(args: string[], context: FunctionContext, at: number): string[] {
  if (isLeftOut(args, at)) return args;
  const written = requiredArg(context, args, at).trim();
  return args.with(at, alikeReferenceOf(context)(written) ?? written);
}

/** A sparse block in reading order as pieces of one stored cell or a run of blank places. */
function sparsePieces({ size, places, values }: SparseGrid): [CellValue, number][] {
  const pieces: [CellValue, number][] = [];
  const end = places.reduce((next, place, at) => {
    if (place > next) pieces.push(["", place - next]);
    pieces.push([values[at] ?? "", 1]);
    return place + 1;
  }, 0);
  if (end < size) pieces.push(["", size - end]);
  return pieces;
}

// RLE(values)
const rleHandler: FunctionHandler = (args, context) => {
  const written = inPlace(args, context, 0);
  const sparse = sparseReference(written, context, 0);
  if (sparse !== undefined) return blockFirstError(sparse) ?? runLengths(sparsePieces(sparse));
  const cells = cellGrid(written, context, 0).flat();
  const error = cells.find(isSpreadsheetErrorValue);
  return error ?? runLengths(cells.map((cell) => [cell, 1]));
};

[
  {
    name: "GINI",
    spills: false,
    handler: giniHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "The Gini coefficient of values at or above 0, twice the area between the diagonal and the Lorenz curve, as R ineq's Gini (uncorrected); with weights, each value counted by its weight, as reldist's gini (not an Excel function)",
    examples: ["GINI(B2:B100)", "GINI(B2:B100, C2:C100)"],
  },
  {
    name: "LORENZ",
    spills: true,
    handler: lorenzHandler,
    minArgs: 1,
    maxArgs: 1,
    description:
      "The Lorenz curve of values at or above 0, as R ineq's Lc: from (0, 0), per value smallest first the cumulative share of the count and of the total; spills (not an Excel function)",
    examples: ["LORENZ(B2:B100)"],
  },
  {
    name: "HHI",
    spills: false,
    handler: hhiHandler,
    minArgs: 1,
    maxArgs: 1,
    description:
      "The Herfindahl-Hirschman index, the sum of the squared market shares in the unit given (percent gives 0 to 10,000, as the DOJ writes it) (not an Excel function)",
    examples: ["HHI(B2:B20)", "HHI({30,30,20,20})"],
  },
  {
    name: "THEIL.INDEX",
    spills: false,
    handler: theilHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Theil's index of values at or above 0: parameter 0 (the default) Theil's T, the mean of (x/μ)·ln(x/μ), a zero adding its limit 0 (PySAL puts the smallest normal double in its place); 1 the mean log deviation ln(μ/x), as R ineq's Theil with a parameter (not an Excel function)",
    examples: ["THEIL.INDEX(B2:B100)", "THEIL.INDEX(B2:B100, 1)"],
  },
  {
    name: "ABC.CLASS",
    spills: true,
    handler: abcHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      'Each value\'s ABC class: largest first, "A" while the cumulative share up to and including it is at most the first cut (a share within 1e-10 of a cut counts as on it), "B" the second, and so on (cuts 0.8 and 0.95 by default); spills (not an Excel function)',
    examples: ["ABC.CLASS(B2:B500)", "ABC.CLASS(B2:B500, {0.7, 0.9})"],
  },
  {
    name: "RLE",
    spills: true,
    handler: rleHandler,
    minArgs: 1,
    maxArgs: 1,
    description:
      "The runs of equal consecutive values, as R's rle: each run's value and length, in order; text compared without regard to case, as UNIQUE compares it; spills (not an Excel function)",
    examples: ["RLE(B2:B100)", "RLE(B2:B100 > 0)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
