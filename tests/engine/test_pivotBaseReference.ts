// A pivot value field shown against a base field (Running Total In, Difference From, % Difference From) against
// pandas (tests/tools/generate_pivot_base_reference.py): each case's pivot drawn over its source, every cell found
// by its row and column keys and compared. The sources hold no blank key, so a row's keys are its leading non-blank cells.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { calculatedP } from "./pivotWorkbook.ts";
import { closeToPandas, describeReference, pandasReference } from "./pandasReference.ts";
import { isRecord } from "../../src/engine/guards.ts";

type Key = string | number;

interface ExpectedCell {
  row: Key[];
  column: Key[];
  value: number | null;
}

interface BaseCase {
  data: (string | number)[][];
  pivot: { rows: unknown[]; columns: unknown[]; values: unknown[] };
  expected: ExpectedCell[];
}

const isKeys = (value: unknown): value is Key[] => Array.isArray(value) && value.every((key) => typeof key === "string" || typeof key === "number");

const isExpectedCell = (value: unknown): value is ExpectedCell =>
  isRecord(value) && isKeys(value["row"]) && isKeys(value["column"]) && (value["value"] === null || typeof value["value"] === "number");

const isBaseCase = (value: unknown): value is BaseCase =>
  isRecord(value) &&
  Array.isArray(value["data"]) &&
  isRecord(value["pivot"]) &&
  Array.isArray(value["pivot"]["rows"]) &&
  Array.isArray(value["pivot"]["columns"]) &&
  Array.isArray(value["expected"]) &&
  value["expected"].every(isExpectedCell);

const reference = pandasReference("pivot-base-reference.json", isBaseCase);

/** A node's keys: the leading non-blank cells, none for the last entry (the grand total). */
const keysOf = (cells: readonly CellValue[], isLast: boolean): string =>
  JSON.stringify(isLast ? [] : cells.slice(0, cells.indexOf("") < 0 ? cells.length : cells.indexOf("")));

/** Every body cell of the drawn table by its row and column keys. */
function drawnCells(drawn: readonly (readonly CellValue[])[], rowFields: number, columnFields: number): Map<string, CellValue> {
  const firstBody = columnFields === 0 ? 1 : columnFields + 2;
  const keyRow = drawn[1] ?? [];
  const width = drawn[0]?.length ?? 0;
  const columnKey = (col: number): string => (columnFields === 0 ? "[]" : keysOf([keyRow[col] ?? ""], col === width - 1));
  const body = drawn.slice(firstBody);
  const cells = new Map<string, CellValue>();
  body.forEach((line, r) => {
    const rowKey = keysOf(line.slice(0, rowFields), r === body.length - 1);
    line.slice(rowFields).forEach((cell, offset) => cells.set(`${rowKey}|${columnKey(rowFields + offset)}`, cell));
  });
  return cells;
}

const agrees = (actual: CellValue | undefined, expected: number | null): boolean =>
  expected === null ? actual === "" : typeof actual === "number" && closeToPandas(actual, expected);

describeReference(
  "pivot Running Total In and Difference From against pandas",
  reference,
  (each) => JSON.stringify(each.pivot),
  (each) => {
    const drawn = calculatedP({ data: each.data, pivots: [{ source: `Data!A1:D${each.data.length}`, at: "A1", ...each.pivot }] });
    const cells = drawnCells(drawn, each.pivot.rows.length, each.pivot.columns.length);
    assert.equal(cells.size, each.expected.length, JSON.stringify(drawn));
    each.expected.forEach((cell) => {
      const key = `${JSON.stringify(cell.row)}|${JSON.stringify(cell.column)}`;
      assert.ok(agrees(cells.get(key), cell.value), `${key}: ${String(cells.get(key))} vs ${String(cell.value)} in ${JSON.stringify(drawn)}`);
    });
  },
);
