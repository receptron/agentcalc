// Sheet helpers the latent-variable tests share: a formula on its own sheet over data on sheet S, its spill
// read back and compared, and scikit-learn's two-block fixtures (PLS and CCA) checked part by part.

import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { field, isMatrix, isNumbers } from "./fixtureGuards.ts";
import { isObject } from "./referenceTableCase.ts";
import { isNear } from "./tableNumbers.ts";
import type { Random } from "./seededRandom.ts";

export type Cells = (number | string)[][];
type SheetRows = readonly (readonly StoredCellValue[])[];

export const isCells = (value: unknown): value is Cells =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number" || typeof cell === "string"));

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const letter = (index: number): string => COLUMN_LETTERS.charAt(index);
/** The range on sheet S of `width` columns from column `from`, `height` rows from row 1. */
export const rangeAt = (from: number, width: number, height: number): string => `S!${letter(from)}1:${letter(from + width - 1)}${height}`;

/** The `height` × `width` block a formula on its own sheet spills from A1, with the data on sheet S. */
export function spilledBlock(formula: string, rows: SheetRows, height: number, width: number): CellValue[][] {
  const sheets = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data: rows.map((row) => row.map((v) => ({ v }))) },
    { name: "F", data: [[{ v: formula }]] },
  ]);
  const answer = sheets[1]?.data ?? [];
  return Array.from({ length: height }, (_, row) => Array.from({ length: width }, (_cell, col) => answer[row]?.[col] ?? ""));
}

/** The `height` × `width` block, after checking the spill ends there: the row below and the column beside it blank. */
export function exactSpill(formula: string, rows: SheetRows, height: number, width: number): CellValue[][] {
  const wider = spilledBlock(formula, rows, height + 1, width + 1);
  assert.ok(
    wider.every((row, index) => row[width] === "" && (index < height || row.every((cell) => cell === ""))),
    `${formula} spills ${height} × ${width}`,
  );
  return wider.slice(0, height).map((row) => row.slice(0, width));
}

export const firstCell = (formula: string, rows: SheetRows): CellValue => spilledBlock(formula, rows, 1, 1)[0]?.[0] ?? "";

/** As many rows as expected, and every expected number matched, by `matches`, by the cell in its place. */
export function expectEachCell(
  actual: readonly (readonly CellValue[])[],
  expected: readonly (readonly number[])[],
  label: string,
  matches: (cell: CellValue | undefined, value: number) => boolean,
): void {
  assert.equal(actual.length, expected.length, `${label}: rows`);
  expected.forEach((row, r) =>
    row.forEach((value, c) => {
      const cell = actual[r]?.[c];
      assert.ok(matches(cell, value), `${label} [${r}][${c}]: ${String(cell)} vs ${value}`);
    }),
  );
}

/** Every number within `tolerance` of the expected, relative to the larger of 1 and its magnitude. */
export const expectClose = (actual: readonly (readonly CellValue[])[], expected: readonly (readonly number[])[], tolerance: number, label: string): void =>
  expectEachCell(actual, expected, label, (cell, value) => isNear(cell, value, tolerance));

/** The block's numbers, after checking every cell holds one (a cell past the spill reads as blank). */
export const numbersOf = (block: CellValue[][]): number[][] =>
  block.map((row) =>
    row.map((cell) => {
      assert.equal(typeof cell, "number", `a number, not ${String(cell)}`);
      return Number(cell);
    }),
  );

export const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

/** The rows of a per-row answer at the kept rows, after checking every other row is blank. */
export function keptRows(answer: CellValue[][], { kept }: { kept: readonly number[] }): CellValue[][] {
  answer.forEach((row, index) => {
    if (!kept.includes(index))
      assert.ok(
        row.every((cell) => cell === ""),
        `row ${index} left out answers blank`,
      );
  });
  return kept.map((index) => answer[index] ?? []);
}

/** A PLS or CCA fixture: the sheet's two blocks, the kept rows and every part scikit-learn answers. */
export interface TwoBlockCase {
  kind: string;
  x: Cells;
  y: Cells;
  kept: number[];
  count: number;
  coefficients: number[][];
  intercept: number[];
  predictions: number[][];
  xScores: number[][];
  yScores: number[][];
  xWeights: number[][];
  xLoadings: number[][];
  yLoadings: number[][];
}

const TWO_BLOCK_MATRICES = ["coefficients", "predictions", "xScores", "yScores", "xWeights", "xLoadings", "yLoadings"];

export const isTwoBlockCase =
  (kind: string) =>
  (value: unknown): value is TwoBlockCase =>
    isObject(value) &&
    field(value, "kind") === kind &&
    isCells(field(value, "x")) &&
    isCells(field(value, "y")) &&
    isNumbers(field(value, "kept")) &&
    isNumbers(field(value, "intercept")) &&
    typeof field(value, "count") === "number" &&
    TWO_BLOCK_MATRICES.every((name) => isMatrix(field(value, name)));

export const twoBlockSheet = ({ x, y }: TwoBlockCase): Cells => x.map((row, index) => [...row, ...(y[index] ?? [])]);
export const xWidthOf = ({ x }: TwoBlockCase): number => x[0]?.length ?? 0;
export const yWidthOf = ({ y }: TwoBlockCase): number => y[0]?.length ?? 0;

/** `name`(X, Y, count, part) over the case's sheet, X's columns first. */
export const twoBlockFormula = (name: string, reference: TwoBlockCase, part: string): string =>
  `=${name}(${rangeAt(0, xWidthOf(reference), reference.x.length)}, ${rangeAt(xWidthOf(reference), yWidthOf(reference), reference.y.length)}, ${reference.count}, "${part}")`;

export const twoBlockPart = (name: string, reference: TwoBlockCase, part: string, height: number, width: number): CellValue[][] =>
  exactSpill(twoBlockFormula(name, reference, part), twoBlockSheet(reference), height, width);

/** Each part `name` answers for the case against scikit-learn's, within `tolerance`. */
export const expectTwoBlockCase =
  (name: string, tolerance: number) =>
  (reference: TwoBlockCase, index: number): void => {
    const label = `${name} case ${index}`;
    const [xWidth, yWidth, height, count] = [xWidthOf(reference), yWidthOf(reference), reference.x.length, reference.count];
    const part = (which: string, rows: number, columns: number): CellValue[][] => twoBlockPart(name, reference, which, rows, columns);
    expectClose(part("coefficients", xWidth + 1, yWidth), [reference.intercept, ...reference.coefficients], tolerance, `${label} coefficients`);
    expectClose(keptRows(part("predictions", height, yWidth), reference), reference.predictions, tolerance, `${label} predictions`);
    expectClose(keptRows(part("x_scores", height, count), reference), reference.xScores, tolerance, `${label} x_scores`);
    expectClose(keptRows(part("y_scores", height, count), reference), reference.yScores, tolerance, `${label} y_scores`);
    expectClose(part("x_weights", xWidth, count), reference.xWeights, tolerance, `${label} x_weights`);
    expectClose(part("x_loadings", xWidth, count), reference.xLoadings, tolerance, `${label} x_loadings`);
    expectClose(part("y_loadings", yWidth, count), reference.yLoadings, tolerance, `${label} y_loadings`);
  };
