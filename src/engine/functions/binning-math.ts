/**
 * The rules of CUT and QCUT, as pandas' `cut` and `qcut` bin a column: the edges, which bin each
 * value falls in, and how a bin is named. A value in no bin, or a blank, is #N/A (pandas' NaN).
 */

import { NA_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { percentileInclusive } from "./analysis-math";

// pandas widens the outer edge of equal-width bins by this share of the range, so the extreme value falls inside.
const WIDENING = 0.001;
// Edges are written with this many significant digits, enough to drop the noise of binary arithmetic.
const NO_BIN = -1;
// The edges of a single bin.
const PAIR = 2;

/** Which side of a bin is closed, and whether the lowest edge itself belongs to the first bin. */
export interface BinSides {
  right: boolean;
  includeLowest: boolean;
}

/** numpy's linspace: count + 1 evenly spaced edges from low to high, the last exactly high. */
export function evenlySpaced(low: number, high: number, count: number): number[] {
  const step = (high - low) / count;
  return Array.from({ length: count + 1 }, (_, index) => (index === count ? high : low + index * step));
}

/** CUT's edges for a number of bins: evenly spaced over the values, the outer edge widened as pandas widens it. */
export function equalWidthEdges(values: readonly number[], count: number, right: boolean): number[] | SpreadsheetError {
  if (values.length === 0 || count < 1 || !Number.isInteger(count)) return NUM_ERROR;
  const [low, high] = [Math.min(...values), Math.max(...values)];
  if (low === high) {
    const widening = low === 0 ? WIDENING : WIDENING * Math.abs(low);
    return evenlySpaced(low - widening, high + widening, count);
  }
  const edges = evenlySpaced(low, high, count);
  const widening = (high - low) * WIDENING;
  return edges.map((edge, index) => (right && index === 0 ? edge - widening : !right && index === count ? edge + widening : edge));
}

/**
 * Whether edges bound bins as pandas accepts them: never falling, and rising strictly unless there are
 * exactly two, since pandas keeps one bin whose edges coincide and raises on a repeat only among more.
 */
export function acceptedEdges(edges: readonly number[]): boolean {
  const lowers = edges.slice(0, -1);
  if (edges.length === PAIR) return lowers.every((lower, index) => (edges[index + 1] ?? lower) >= lower);
  return edges.length > 1 && lowers.every((lower, index) => (edges[index + 1] ?? lower) > lower);
}

/** QCUT's edges: the quantiles (as PERCENTILE.INC) at each fraction; a fraction outside 0..1, or edges acceptedEdges refuses, is #NUM!. */
export function quantileEdges(values: number[], fractions: readonly number[]): number[] | SpreadsheetError {
  if (values.length === 0 || fractions.some((fraction) => fraction < 0 || fraction > 1)) return NUM_ERROR;
  const edges = fractions.map((fraction) => Number(percentileInclusive(values, fraction)));
  return acceptedEdges(edges) ? edges : NUM_ERROR;
}

/** The fractions 0, 1/q, …, 1 of q equal-sized quantile bins. */
export const evenFractions = (count: number): number[] => Array.from({ length: count + 1 }, (_, index) => index / count);

/** The bin a value falls in, or NO_BIN. */
function binOf(value: number, edges: readonly number[], sides: BinSides): number {
  if (sides.includeLowest && value === edges[0]) return 0;
  return edges.slice(1).findIndex((upper, index) => {
    const lower = edges[index] ?? upper;
    return sides.right ? lower < value && value <= upper : lower <= value && value < upper;
  });
}

const edgeText = (edge: number): string => String(edge);

/** A bin's interval as text: `(a, b]` when right-closed, `[a, b)` when left-closed, `[a, b]` for a first bin holding its lowest edge. */
export function intervalText(edges: readonly number[], bin: number, sides: BinSides): string {
  const [lower, upper] = [edgeText(edges[bin] ?? 0), edgeText(edges[bin + 1] ?? 0)];
  if (!sides.right) return `[${lower}, ${upper})`;
  return `${sides.includeLowest && bin === 0 ? "[" : "("}${lower}, ${upper}]`;
}

/** How a bin is named: its interval, its 0-based code (pandas `labels=False`), or a given label per bin. */
export type BinLabels = { kind: "intervals" } | { kind: "codes" } | { kind: "given"; labels: readonly CellValue[] };

function binName(edges: readonly number[], bin: number, sides: BinSides, labels: BinLabels): CellValue {
  if (labels.kind === "codes") return bin;
  return labels.kind === "given" ? (labels.labels[bin] ?? NA_ERROR) : intervalText(edges, bin, sides);
}

/** What makes the values unbinnable: the first error among them, or #VALUE! for text; undefined when they are numbers and blanks. */
export function valuesProblem(cells: readonly CellValue[]): SpreadsheetError | undefined {
  const failed = cells.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell));
  return failed ?? (cells.some((cell) => cell !== "" && typeof cell !== "number") ? VALUE_ERROR : undefined);
}

/** Each cell's bin name. Edges pandas refuses, or labels not one per bin, are #VALUE!; so is text among the values. */
export function binned(cells: readonly CellValue[], edges: readonly number[], sides: BinSides, labels: BinLabels): CellValue[] | SpreadsheetError {
  if (!acceptedEdges(edges) || (labels.kind === "given" && labels.labels.length !== edges.length - 1)) return VALUE_ERROR;
  const problem = valuesProblem(cells);
  if (problem) return problem;
  return cells.map((cell) => {
    const bin = typeof cell === "number" ? binOf(cell, edges, sides) : NO_BIN;
    return bin === NO_BIN ? NA_ERROR : binName(edges, bin, sides, labels);
  });
}
