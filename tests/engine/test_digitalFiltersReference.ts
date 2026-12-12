// BUTTER, CHEBY1, FIRWIN, LFILTER, FILTFILT, MEDFILT, DETREND and the windows against scipy.signal over
// the cases tests/tools/generate_digital_filters_reference.py drew. Coefficients and windows agree to
// 1e-12 of their size (or of 1), filtered series to 1e-10 of the series' largest magnitude.

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { WINDOW_NAMES, windowValues, type WindowChoice } from "../../src/engine/functions/window-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, pandasReference } from "./pandasReference.ts";

const COEFFICIENT_TOLERANCE = 1e-12;
const SERIES_TOLERANCE = 1e-10;

interface FilterCase {
  function: string;
  [key: string]: unknown;
}

const isFilterCase = (value: unknown): value is FilterCase =>
  typeof value === "object" && value !== null && "function" in value && typeof value.function === "string";

const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : []);
const rowsOf = (value: unknown): number[][] => (Array.isArray(value) ? value.map(numbers) : []);
const literal = (values: readonly number[]): string => (values.length === 1 ? String(values[0]) : `{${values.join(",")}}`);
const written = (value: unknown): string =>
  typeof value === "string" ? `"${value}"` : typeof value === "boolean" ? String(value).toUpperCase() : String(value);

/** The formula's spill beside `columns` written down from A1 (each a column of its own). */
function spillBeside(formula: string, columns: readonly (readonly StoredCellValue[])[]): CellValue[][] {
  const height = Math.max(1, ...columns.map((column) => column.length));
  const rows = Array.from({ length: height }, (_, r) => columns.map((column) => column[r] ?? ""));
  return spilledBeside(formula, rows);
}

const columnLetter = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);
const rangeOf = (index: number, length: number): string => `${columnLetter(index)}1:${columnLetter(index)}${length}`;

function designFormula(each: FilterCase): string {
  const ripple = each.function === "CHEBY1" ? `${String(each["ripple"])},` : "";
  const fs = typeof each["fs"] === "number" ? `,${each["fs"]}` : "";
  return `=${each.function}(${String(each["order"])},${ripple}${literal(numbers(each["wn"]))},"${String(each["band"])}"${fs})`;
}

const firwinFormula = (each: FilterCase): string =>
  `=FIRWIN(${String(each["taps"])},${literal(numbers(each["cutoff"]))},${written(each["window"])},${written(each["pass_zero"])})`;

/** LFILTER or FILTFILT with x in column A and the filter beside it (sections in B:G, or b in B and a in C). */
function runAnswer(each: FilterCase): CellValue[][] {
  const x = numbers(each["x"]);
  const sections = rowsOf(each["sos"]);
  if (sections.length > 0) {
    const columns = Array.from({ length: 6 }, (_, j) => sections.map((row) => row[j] ?? 0));
    return spillBeside(`=${each.function}(B1:G${sections.length},${rangeOf(0, x.length)})`, [x, ...columns]);
  }
  const [b, a] = [numbers(each["b"]), numbers(each["a"])];
  return spillBeside(`=${each.function}(${rangeOf(1, b.length)},${rangeOf(2, a.length)},${rangeOf(0, x.length)})`, [x, b, a]);
}

function answerOf(each: FilterCase): CellValue[][] {
  const x = numbers(each["x"]);
  if (each.function === "BUTTER" || each.function === "CHEBY1") return spillBeside(designFormula(each), [[0]]);
  if (each.function === "FIRWIN") return spillBeside(firwinFormula(each), [[0]]);
  if (each.function === "MEDFILT") return spillBeside(`=MEDFILT(${rangeOf(0, x.length)},${String(each["kernel"])})`, [x]);
  if (each.function === "DETREND") return spillBeside(`=DETREND(${rangeOf(0, x.length)},"${String(each["type"])}")`, [x]);
  return runAnswer(each);
}

const expectedOf = (each: FilterCase): number[][] => {
  if (each.function === "BUTTER" || each.function === "CHEBY1") return rowsOf(each["sos"]);
  if (each.function === "FIRWIN") return numbers(each["taps_out"]).map((value) => [value]);
  return numbers(each["y"]).map((value) => [value]);
};

/** Each answer within `tolerance` of the expected value, the tolerance scaled by `scale`. */
function assertClose(answer: readonly (readonly CellValue[])[], expected: readonly (readonly number[])[], tolerance: (value: number) => number): void {
  assert.deepEqual(
    answer.map((row) => row.length),
    expected.map((row) => row.length),
    JSON.stringify(answer),
  );
  expected.forEach((row, r) =>
    row.forEach((value, c) => {
      const actual = answer[r]?.[c];
      assert.ok(typeof actual === "number" && Math.abs(actual - value) <= tolerance(value), `row ${r}, column ${c}: ${String(actual)} vs ${value}`);
    }),
  );
}

const isSeries = (each: FilterCase): boolean => ["LFILTER", "FILTFILT", "MEDFILT", "DETREND"].includes(each.function);

/** A fixture's window: a name, or a number for Kaiser's β. */
const windowChoiceOf = (value: unknown): WindowChoice | null =>
  typeof value === "number" ? { kaiser: value } : (WINDOW_NAMES.find((name) => name === value) ?? null);

function checkWindow(each: FilterCase): void {
  const choice = windowChoiceOf(each["window"]);
  const values = choice === null ? null : windowValues(choice, Number(each["length"]), each["symmetric"] === true);
  const expected = numbers(each["values"]);
  assert.ok(values !== null && values.length === expected.length, JSON.stringify(values));
  expected.forEach((value, i) => assert.ok(Math.abs((values[i] ?? Number.NaN) - value) <= COEFFICIENT_TOLERANCE, `point ${i}: ${values[i]} vs ${value}`));
}

const nameOf = (each: FilterCase): string => {
  const { function: name, ...rest } = each;
  const brief = Object.entries(rest)
    .filter(([key]) => !["x", "y", "sos", "taps_out", "values"].includes(key))
    .map(([key, value]) => `${key} ${JSON.stringify(value)}`);
  return `${name} ${brief.join(", ")}`;
};

describeReference("Digital filters against scipy.signal", pandasReference("digital-filters-reference.json", isFilterCase), nameOf, (each) => {
  if (each.function === "WINDOW") return checkWindow(each);
  const answer = answerOf(each);
  if (typeof each["error"] === "string") return assert.deepEqual(answer, [[each["error"]]]);
  const expected = expectedOf(each);
  const largest = Math.max(1, ...expected.flat().map(Math.abs));
  assertClose(answer, expected, isSeries(each) ? () => SERIES_TOLERANCE * largest : (value) => COEFFICIENT_TOLERANCE * Math.max(1, Math.abs(value)));
});
