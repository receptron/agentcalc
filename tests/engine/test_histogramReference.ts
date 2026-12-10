// HISTOGRAM against numpy's histogram, and the pairwise sums under it against numpy's sum, mean and
// std, over the columns tests/tools/generate_histogram_reference.py drew: every edge, count and density
// equal to numpy's to the last bit, and the error where numpy refuses.

import assert from "node:assert/strict";
import { numpyMean, numpyStd, numpySum } from "../../src/engine/functions/numpy-sum.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isCellList, isNumberList, pandasReference } from "./pandasReference.ts";

type Bins = string | number | number[];

interface Histogram {
  bins: Bins;
  expected: string | { edges: number[]; answers: (number | string)[] };
}

interface HistogramCase {
  function: "HISTOGRAM";
  shape: string;
  values: (number | string | null)[];
  density: boolean;
  histograms: Histogram[];
}

interface SumCase {
  function: "SUM";
  values: number[];
  sum: number;
  mean: number;
  std: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isBins = (value: unknown): value is Bins => typeof value === "string" || typeof value === "number" || isNumberList(value);

const isExpected = (value: unknown): value is Histogram["expected"] =>
  typeof value === "string" || (isRecord(value) && isNumberList(value["edges"]) && isCellList(value["answers"]));

const isHistogram = (value: unknown): value is Histogram => isRecord(value) && isBins(value["bins"]) && isExpected(value["expected"]);

const isHistogramCase = (value: unknown): value is HistogramCase =>
  isRecord(value) &&
  value["function"] === "HISTOGRAM" &&
  typeof value["shape"] === "string" &&
  isCellList(value["values"]) &&
  typeof value["density"] === "boolean" &&
  Array.isArray(value["histograms"]) &&
  value["histograms"].every(isHistogram);

const isSumCase = (value: unknown): value is SumCase =>
  isRecord(value) && value["function"] === "SUM" && isNumberList(value["values"]) && ["sum", "mean", "std"].every((key) => typeof value[key] === "number");

const FIXTURE = "histogram-reference.json";

/** The bins argument: a rule in quotes, a count, or the edges' range in column B (cells keep every bit; a literal keeps 15 digits). */
const binsArgument = (bins: Bins): string => {
  if (typeof bins === "string") return `"${bins}"`;
  return typeof bins === "number" ? String(bins) : `B1:B${bins.length}`;
};

/** What HISTOGRAM spills over the values in column A, given edges in column B. */
function histogramAnswer(each: HistogramCase, histogram: Histogram): CellValue[][] {
  const edges = Array.isArray(histogram.bins) ? histogram.bins : [];
  const height = Math.max(each.values.length, edges.length);
  const rows = Array.from({ length: height }, (_, row) => [each.values[row] ?? "", edges[row] ?? ""]);
  const formula = `=HISTOGRAM(A1:A${each.values.length},${binsArgument(histogram.bins)},${each.density ? "TRUE" : "FALSE"})`;
  return spilledBeside(formula, rows);
}

/** numpy's answer laid out as HISTOGRAM lays it out. */
function expectedTable(expected: Histogram["expected"], density: boolean): CellValue[][] {
  if (typeof expected === "string") return [[expected]];
  const rows = expected.answers.map((answer, bin) => [expected.edges[bin] ?? 0, expected.edges[bin + 1] ?? 0, answer]);
  return [["left", "right", density ? "density" : "count"], ...rows];
}

describeReference(
  "HISTOGRAM against numpy's histogram",
  pandasReference(FIXTURE, isHistogramCase),
  (each) => `${each.shape}, ${each.values.length} cells${each.density ? ", density" : ""}`,
  (each) =>
    each.histograms.forEach((histogram) =>
      assert.deepEqual(histogramAnswer(each, histogram), expectedTable(histogram.expected, each.density), `bins ${JSON.stringify(histogram.bins)}`),
    ),
);

describeReference(
  "numpy's pairwise sum, mean and std",
  pandasReference(FIXTURE, isSumCase),
  (each) => `${each.values.length} values`,
  (each) => assert.deepEqual([numpySum(each.values), numpyMean(each.values), numpyStd(each.values)], [each.sum, each.mean, each.std]),
);
