// KDE against scipy's gaussian_kde over the samples tests/tools/generate_kde_reference.py drew: each
// density within a relative 1e-12 of scipy's, or else at least as close as scipy's to the density mpmath
// computes to 40 digits; the bandwidth factor within 1e-15; the error where scipy refuses.

import assert from "node:assert/strict";
import { fitKde, type KdeBandwidth } from "../../src/engine/functions/kde-math.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isCellList, isNumberList, pandasReference } from "./pandasReference.ts";

interface KdeCase {
  shape: string;
  values: (number | null)[];
  weights: number[] | null;
  bandwidth: string | number;
  x: number[];
  factor: number | string;
  expected: (number | string)[];
  exact: number[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isKdeCase = (value: unknown): value is KdeCase =>
  isRecord(value) &&
  typeof value["shape"] === "string" &&
  isCellList(value["values"]) &&
  (value["weights"] === null || isNumberList(value["weights"])) &&
  (typeof value["bandwidth"] === "string" || typeof value["bandwidth"] === "number") &&
  isNumberList(value["x"]) &&
  (typeof value["factor"] === "number" || typeof value["factor"] === "string") &&
  isCellList(value["expected"]) &&
  isNumberList(value["exact"]);

const RELATIVE_TOLERANCE = 1e-12;
const FACTOR_TOLERANCE = 1e-15;

const LETTERS = "ABC";
const columnRange = (column: number, length: number): string => `${LETTERS[column]}1:${LETTERS[column]}${length}`;

/** What KDE answers with the values down column A, the weights down B and each x down C (cells keep every bit of x). */
function kdeAnswers(each: KdeCase): CellValue[] {
  const height = Math.max(each.values.length, each.x.length);
  const rows = Array.from({ length: height }, (_, row) => [each.values[row] ?? "", each.weights?.[row] ?? "", each.x[row] ?? ""]);
  const bandwidth = typeof each.bandwidth === "string" ? `"${each.bandwidth}"` : String(each.bandwidth);
  const weights = each.weights ? `,${columnRange(1, each.values.length)}` : "";
  const formula = `=KDE(${columnRange(0, each.values.length)},${columnRange(2, each.x.length)},${bandwidth}${weights})`;
  return spilledBeside(formula, rows).map((row) => row[0] ?? "");
}

const agrees = (actual: CellValue | undefined, expected: number | string, exact: number | undefined): boolean => {
  if (typeof expected === "string" || typeof actual !== "number") return actual === expected;
  if (Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected)) return true;
  return exact !== undefined && Math.abs(actual - exact) <= Math.abs(expected - exact);
};

const numbersOf = (cells: readonly (number | null)[]): number[] => cells.filter((cell): cell is number => cell !== null);

/** The weights of the values kept (a blank value drops its weight). */
const keptWeights = (each: KdeCase): number[] | undefined =>
  each.weights ? each.values.flatMap((value, index) => (value === null ? [] : [each.weights?.[index] ?? 0])) : undefined;

describeReference(
  "KDE against scipy's gaussian_kde",
  pandasReference("kde-reference.json", isKdeCase),
  (each) => `${each.shape}, ${each.values.length} values, ${String(each.bandwidth)}${each.weights ? ", weighted" : ""}`,
  (each) => {
    const answers = kdeAnswers(each);
    assert.equal(answers.length, each.x.length, JSON.stringify(answers));
    each.expected.forEach((expected, at) => assert.ok(agrees(answers[at], expected, each.exact[at]), `x ${each.x[at]}: ${String(answers[at])} vs ${expected}`));
    if (typeof each.factor !== "number") return;
    const bandwidth: KdeBandwidth = each.bandwidth === "silverman" ? "silverman" : typeof each.bandwidth === "number" ? each.bandwidth : "scott";
    const model = fitKde(numbersOf(each.values), bandwidth, keptWeights(each));
    assert.ok(
      !(model instanceof Error) && "factor" in model && Math.abs(model.factor - each.factor) <= FACTOR_TOLERANCE * each.factor,
      `factor ${each.factor}`,
    );
  },
);
