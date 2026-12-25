/**
 * KDE: not an Excel function; scipy's `gaussian_kde(data, bw_method=…, weights=…)(x)` over the numbers of
 * a range or array, read as AVERAGE reads them (paired with their weights by position when weights are
 * given). An array of x answers each. The rule lives in kde-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { KDE_BANDWIDTHS, fitKde, kdeDensity, type KdeBandwidth } from "./kde-math";
import { collectNumbersOrError } from "./statistical";
import { cellGrid, isLeftOut, numberArg, type Read } from "./table-args";
import { isLaidOut, oversizedCells, sizeOf, storedOf, valuesOf, type PairSide } from "./pairSides";
import { keptPairs } from "../sparseProducts";

const X_AT = 1;
const BANDWIDTH_AT = 2;
const WEIGHTS_AT = 3;

/** The bandwidth: left out, "scott"; a word, scipy's rule of that name; a number, the factor itself. */
function bandwidthArg(args: string[], context: FunctionContext): Read<KdeBandwidth> {
  if (isLeftOut(args, BANDWIDTH_AT)) return "scott";
  const value = context.evaluateFormula(requiredArg(context, args, BANDWIDTH_AT));
  if (isSpreadsheetErrorValue(value) || typeof value === "number") return value;
  const rule = typeof value === "string" ? KDE_BANDWIDTHS.find((name) => name === value.toLowerCase()) : undefined;
  return rule ?? VALUE_ERROR;
}

interface Sample {
  values: number[];
  weights?: number[];
}

const firstError = (cells: readonly CellValue[]): SpreadsheetError | undefined => cells.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell));

/** A KDE side: a range laid out, or the stored cells of a reference too large to lay out. */
const sideAt = (args: string[], context: FunctionContext, index: number): PairSide =>
  oversizedCells(requiredArg(context, args, index), context) ?? cellGrid(args, context, index).flat();

/** Values paired with weights by position: a pair whose value is not a number is left out; its weight must then be a number. */
function weightedSample(args: string[], context: FunctionContext): Read<Sample> {
  const [values, weightSide] = [sideAt(args, context, 0), sideAt(args, context, WEIGHTS_AT)];
  const failed = firstError(valuesOf(values)) ?? firstError(valuesOf(weightSide));
  if (failed) return failed;
  if (sizeOf(values) !== sizeOf(weightSide)) return VALUE_ERROR;
  // Only a place holding a number in the values keeps a pair, so a stored side is read at the values' kept places.
  const [cells, weightCells] = isLaidOut(values) && isLaidOut(weightSide) ? [values, weightSide] : keptPairs(storedOf(values), storedOf(weightSide));
  const kept = cells.flatMap((cell, index): [number, CellValue][] => (typeof cell === "number" ? [[cell, weightCells[index] ?? ""]] : []));
  const weights = kept.map(([, weight]) => weight).filter((weight): weight is number => typeof weight === "number");
  return weights.length === kept.length ? { values: kept.map(([value]) => value), weights } : VALUE_ERROR;
}

function sampleArg(args: string[], context: FunctionContext): Read<Sample> {
  if (!isLeftOut(args, WEIGHTS_AT)) return weightedSample(args, context);
  const values = collectNumbersOrError([requiredArg(context, args, 0)], context);
  return isSpreadsheetErrorValue(values) ? values : { values };
}

// KDE(data, x, [bw_method], [weights]): data (and weights), then x, then the bandwidth; the first error is the answer.
const kdeHandler: FunctionHandler = (args, context) => {
  const sample = sampleArg(args, context);
  if (isSpreadsheetErrorValue(sample)) return sample;
  const x = numberArg(args, context, X_AT);
  if (isSpreadsheetErrorValue(x)) return x;
  const bandwidth = bandwidthArg(args, context);
  if (isSpreadsheetErrorValue(bandwidth)) return bandwidth;
  const model = fitKde(sample.values, bandwidth, sample.weights);
  return isSpreadsheetErrorValue(model) ? model : kdeDensity(model, x);
};

functionRegistry.register({
  name: "KDE",
  handler: kdeHandler,
  minArgs: 2,
  maxArgs: 4,
  category: "Statistical",
  description:
    'The Gaussian kernel density estimate of data at x, as scipy\'s gaussian_kde: bw_method "scott" (the default), "silverman" or a number (the bandwidth factor); weights, paired with data by position, as scipy\'s weights; an array of x answers each (not an Excel function)',
  examples: ["KDE(B2:B100, 5)", 'KDE(B2:B100, D2:D50, "silverman")', "KDE(B2:B100, 5, 0.5, C2:C100)"],
});
