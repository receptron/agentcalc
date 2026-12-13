// ROLLING, EXPANDING, EWM, FILLNA, INTERPOLATE, ZSCORE and RESAMPLE with by, against pandas' groupby itself,
// over the grouped columns tests/tools/generate_series_by_groups_reference.py drew: every answer at a relative
// error of 1e-9, an error exactly where pandas writes NaN ("#N/A", or "#DIV/0!" for ZSCORE), and RESAMPLE's
// rows (key cells, period label, answer) in pandas' order.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { closeToPandas, describeReference, isCellList, isCellTable, pandasReference, tableAnswer } from "./pandasReference.ts";

type Cells = (number | string | null)[];

interface ByCase {
  formula: string;
  args: string[];
  keys: Cells[];
  values: Cells;
  dates?: number[];
  expected: Cells | Cells[];
}

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");

const isByCase = (value: unknown): value is ByCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  typeof value.formula === "string" &&
  "args" in value &&
  isStringList(value.args) &&
  "keys" in value &&
  isCellTable(value.keys) &&
  "values" in value &&
  isCellList(value.values) &&
  (!("dates" in value) || isCellList(value.dates)) &&
  "expected" in value &&
  (isCellList(value.expected) || isCellTable(value.expected));

/** Where each function takes by, counted from 0. */
const BY_AT: Readonly<Record<string, number>> = { ROLLING: 6, EXPANDING: 3, EWM: 6, FILLNA: 2, INTERPOLATE: 1, ZSCORE: 1, RESAMPLE: 4 };

const LETTER_A = "A".charCodeAt(0);
const columnLetter = (index: number): string => String.fromCharCode(LETTER_A + index);

/** The table: the key columns from A, then the values, then the dates when the case has them. */
const tableOf = (each: ByCase): Cells[] => each.keys.map((key, row) => [...key, each.values[row] ?? null, ...(each.dates ? [each.dates[row] ?? null] : [])]);

/** The formula: values (or dates, values for RESAMPLE), the case's arguments padded to by's place, then by. */
function formulaOf(each: ByCase): string {
  const [width, height] = [each.keys[0]?.length ?? 1, each.keys.length];
  const column = (at: number): string => `${columnLetter(at)}1:${columnLetter(at)}${height}`;
  const [keys, values, dates] = [`A1:${columnLetter(width - 1)}${height}`, column(width), column(width + 1)];
  const leading = each.formula === "RESAMPLE" ? [dates, values] : [values];
  const given = [...leading, ...each.args.map((arg) => (arg === "DATES" ? dates : arg))];
  const padded = Array.from({ length: BY_AT[each.formula] ?? given.length }, (_, at) => given[at] ?? "");
  return `=${each.formula}(${[...padded, keys].join(",")})`;
}

const agrees = (actual: CellValue | undefined, expected: number | string | null): boolean => {
  if (typeof expected === "number" && typeof actual === "number") return closeToPandas(actual, expected);
  return actual === (expected ?? "");
};

describeReference(
  "The window, fill and z-score functions and RESAMPLE by group, against pandas' groupby",
  pandasReference("series-by-groups-reference.json", isByCase),
  (each) => `${formulaOf(each)} over ${JSON.stringify(tableOf(each))}`,
  (each) => {
    const answer = tableAnswer(() => formulaOf(each), tableOf(each));
    const expected: Cells[] = isCellTable(each.expected) ? each.expected : each.expected.map((cell) => [cell]);
    assert.equal(answer.length, expected.length, JSON.stringify(answer));
    expected.forEach((row, at) =>
      row.forEach((cell, column) =>
        assert.ok(agrees(answer[at]?.[column], cell), `row ${at} column ${column}: ${String(answer[at]?.[column])} vs ${String(cell)}`),
      ),
    );
  },
);
