// The fixtures the scipy and statsmodels generator scripts write under tests/engine/fixtures:
// "cases" of one answer each and "tables" a formula spills, each value written as text.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import type { CellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-9;
const ABSOLUTE_FLOOR = 1e-300;

export const isClose = (actual: unknown, expected: number, tolerance = RELATIVE_TOLERANCE, floor = ABSOLUTE_FLOOR): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + floor;

/** A fixture value: a number written in full, an error's text, TRUE / FALSE, or "" for a blank. */
const matches = (actual: CellValue | undefined, expected: string): boolean => {
  if (expected === "" || expected.startsWith("#")) return actual === expected;
  if (expected === "TRUE" || expected === "FALSE") return actual === (expected === "TRUE");
  return Number.isNaN(Number(expected)) ? actual === expected : isClose(actual, Number(expected));
};

export interface ReferenceCase {
  formula: string;
  columns: number[][];
  value: string;
}

export interface TableCase {
  formula: string;
  columns: number[][];
  values: string[][];
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isGrid =
  (isCell: (cell: unknown) => boolean) =>
  (value: unknown): boolean =>
    Array.isArray(value) && value.every((column) => Array.isArray(column) && column.every(isCell));
const isNumberGrid = isGrid((cell) => typeof cell === "number");
export const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "value") === "string" &&
  isNumberGrid(Reflect.get(value, "columns"));
const isTableCase = (value: unknown): value is TableCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  isNumberGrid(Reflect.get(value, "columns")) &&
  isGrid((cell) => typeof cell === "string")(Reflect.get(value, "values"));

/** The fixture's "tables", which referenceCases (reading "cases") does not see. */
export function referenceTables(fixture: string): TableCase[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${fixture}`, import.meta.url), "utf8"));
  const tables: unknown = isObject(parsed) ? Reflect.get(parsed, "tables") : undefined;
  assert.ok(Array.isArray(tables) && tables.length > 0 && tables.every(isTableCase));
  return tables.filter(isTableCase);
}

/** The columns as rows, a shorter column padded with blanks. */
export const rowsOf = (columns: readonly (readonly (number | string)[])[]): (number | string)[][] =>
  Array.from({ length: Math.max(...columns.map((column) => column.length)) }, (_, row) => columns.map((column) => column[row] ?? ""));

/** Every case of the fixture answers its value. */
export function expectReferenceCases(fixture: string): ReferenceCase[] {
  const cases = referenceCases(fixture, isReferenceCase);
  cases.forEach(({ formula, columns, value }) => {
    const [answer] = valuesOf([formula], columns);
    assert.ok(matches(answer, value), `${formula} ${JSON.stringify(columns)}: ${String(answer)} vs ${value}`);
  });
  return cases;
}

/** Every table of the fixture spills its values, written beside its columns. */
export function expectReferenceTables(fixture: string): void {
  referenceTables(fixture).forEach(({ formula, columns, values }) => {
    const answer = spilledBeside(formula, rowsOf(columns));
    values.forEach((row, r) =>
      row.forEach((value, c) => assert.ok(matches(answer[r]?.[c], value), `${formula} [${r},${c}]: ${String(answer[r]?.[c])} vs ${value}`)),
    );
  });
}

/** The fixture's tables include a formula containing each of `formulaParts` and a cell holding each of `cells`. */
export function expectTablesCover(fixture: string, formulaParts: readonly string[], cells: readonly string[]): void {
  const tables = referenceTables(fixture);
  formulaParts.forEach((part) =>
    assert.ok(
      tables.some(({ formula }) => formula.includes(part)),
      part,
    ),
  );
  const values = new Set(tables.flatMap(({ values: rows }) => rows.flat()));
  cells.forEach((value) => assert.ok(values.has(value), value));
}
