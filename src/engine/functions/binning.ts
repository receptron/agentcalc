/**
 * CUT and QCUT: not Excel functions; they bin a row or column of numbers as pandas' `cut` and `qcut`
 * do, a bin name per point. The rules live in binning-math.ts.
 */

import { answersTable, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { NA_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { isSoleRangeReference } from "../spillCandidate";
import type { CellValue } from "../types";
import { binned, equalWidthEdges, evenFractions, quantileEdges, valuesProblem, type BinLabels, type BinSides } from "./binning-math";
import { asSeries, cellLineArg } from "./series-fill";
import { booleanArg, isLeftOut, numberArg, tableArg, type Read } from "./table-args";
import { alongSeries } from "./time-series";
import { notALineReference } from "./lineReference";

const BINS_AT = 1;
const LABELS_AT = 2;
const RIGHT_AT = 3;

export const isListArgument = (arg: string): boolean => answersTable(arg) || isSoleRangeReference(arg);

/** A list argument's cells: one row or one column, else #VALUE!. */
function lineCells(args: string[], context: FunctionContext, index: number): Read<CellValue[]> {
  const notALine = notALineReference(requiredArg(context, args, index), context);
  if (notALine) return notALine;
  const table = tableArg(args, context, index);
  return table.length === 1 || table.every((row) => row.length === 1) ? table.flat() : VALUE_ERROR;
}

/** A row or column of numbers given as edges or fractions; anything else in it is #VALUE!. */
export function numberList(args: string[], context: FunctionContext, index: number): Read<number[]> {
  const cells = lineCells(args, context, index);
  if (isSpreadsheetErrorValue(cells)) return cells;
  const failed = cells.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell));
  if (failed) return failed;
  return cells.every((cell) => typeof cell === "number") ? cells.filter((cell): cell is number => typeof cell === "number") : VALUE_ERROR;
}

/** The labels argument: left out, the intervals; FALSE, the 0-based codes; a row or column, one label per bin; anything else #VALUE!, as pandas refuses a single label. */
function labelsArg(args: string[], context: FunctionContext): Read<BinLabels> {
  if (isLeftOut(args, LABELS_AT)) return { kind: "intervals" };
  const arg = requiredArg(context, args, LABELS_AT).trim();
  if (isListArgument(arg)) {
    const labels = lineCells(args, context, LABELS_AT);
    return isSpreadsheetErrorValue(labels) ? labels : { kind: "given", labels };
  }
  const value = context.evaluateFormula(arg);
  if (isSpreadsheetErrorValue(value)) return value;
  return value === false ? { kind: "codes" } : VALUE_ERROR;
}

const numbersOf = (cells: readonly CellValue[]): number[] => cells.filter((cell): cell is number => typeof cell === "number");

/** CUT's edges: the listed ones, or a number of equal-width bins over the values. */
function cutEdges(args: string[], context: FunctionContext, cells: readonly CellValue[], right: boolean): Read<number[]> {
  if (isListArgument(requiredArg(context, args, BINS_AT).trim())) return numberList(args, context, BINS_AT);
  const count = numberArg(args, context, BINS_AT);
  return isSpreadsheetErrorValue(count) ? count : equalWidthEdges(numbersOf(cells), count, right);
}

/** QCUT's edges: the quantiles at k/q for a number q, or at the listed fractions. */
function qcutEdges(args: string[], context: FunctionContext, cells: readonly CellValue[]): Read<number[]> {
  const listed = isListArgument(requiredArg(context, args, BINS_AT).trim());
  const fractions = listed ? numberList(args, context, BINS_AT) : numberArg(args, context, BINS_AT);
  if (isSpreadsheetErrorValue(fractions)) return fractions;
  if (Array.isArray(fractions)) return quantileEdges(numbersOf(cells), fractions);
  return fractions >= 1 && Number.isInteger(fractions) ? quantileEdges(numbersOf(cells), evenFractions(fractions)) : NUM_ERROR;
}

const binningHandler =
  (edgesOf: (args: string[], context: FunctionContext, cells: readonly CellValue[], right: boolean) => Read<number[]>, quantile: boolean): FunctionHandler =>
  (args, context) => {
    const line = cellLineArg(args, context, 0);
    if (isSpreadsheetErrorValue(line)) return line;
    const problem = valuesProblem(line.cells);
    if (problem) return problem;
    if (line.cells.every((cell) => cell === ""))
      return alongSeries(
        asSeries(line),
        line.cells.map(() => NA_ERROR),
      );
    const right = quantile ? true : booleanArg(args, context, RIGHT_AT, true);
    const labels = labelsArg(args, context);
    if (isSpreadsheetErrorValue(right)) return right;
    if (isSpreadsheetErrorValue(labels)) return labels;
    const edges = edgesOf(args, context, line.cells, right);
    if (isSpreadsheetErrorValue(edges)) return edges;
    const sides: BinSides = { right, includeLowest: quantile };
    const names = binned(line.cells, edges, sides, labels);
    return isSpreadsheetErrorValue(names) ? names : alongSeries(asSeries(line), names);
  };

[
  {
    name: "CUT",
    handler: binningHandler(cutEdges, false),
    minArgs: 2,
    maxArgs: 4,
    description:
      "The bin of each value, as pandas' cut: bins is a number of equal-width bins or a row/column of rising edges; labels left out gives the interval, FALSE the 0-based code, or one label per bin; right-closed unless right is FALSE; spills (not an Excel function)",
    examples: ["CUT(B2:B100, 5)", 'CUT(B2:B100, {0,18,65,120}, {"child","adult","senior"})'],
  },
  {
    name: "QCUT",
    handler: binningHandler((args, context, cells) => qcutEdges(args, context, cells), true),
    minArgs: 2,
    maxArgs: 3,
    description:
      "The quantile bin of each value, as pandas' qcut: q equal-sized bins (4 for quartiles) or a row/column of fractions; labels as for CUT; spills (not an Excel function)",
    examples: ["QCUT(B2:B100, 4)", "QCUT(B2:B100, 10, FALSE)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
