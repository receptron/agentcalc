// The GROUPBY and PIVOTBY answers Mac Excel 365 recorded (tests/engine/fixtures/groupby-pivotby-excel.json and
// pivotby-relative-to-excel.json),
// and what the engine answers for each: the formula sits in F1 beside its setup cells.

import { readFileSync } from "node:fs";
import { SpreadsheetEngine, type CellValue, type SheetData } from "../../src/engine/index.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

type RecordedValue = string | number | boolean | { error: string };

interface RecordedExpect {
  rows?: number;
  columns?: number;
  values?: RecordedValue[];
  error?: string;
  value?: number | boolean;
}

export interface RecordedCase {
  id: string;
  formula: string;
  setup: Record<string, string | number | boolean>;
  expect: RecordedExpect;
}

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "formula" in value && "setup" in value && "expect" in value;

function fixtureCases(name: string): RecordedCase[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
  return typeof parsed === "object" && parsed !== null && "cases" in parsed && Array.isArray(parsed.cases) ? parsed.cases.filter(isRecordedCase) : [];
}

export const RECORDED_CASES: RecordedCase[] = ["groupby-pivotby-excel.json", "pivotby-relative-to-excel.json"].flatMap(fixtureCases);

const FORMULA_COLUMN = 5;
const SHAPE_COLUMN = 4;
const GRID_ROWS = 12;

const columnIndex = (letters: string): number => [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** The setup cells by "row,column", 0-based. */
function setupCells(setup: RecordedCase["setup"]): Map<string, StoredCellValue> {
  const cells = new Map<string, StoredCellValue>();
  Object.entries(setup).forEach(([address, value]) => {
    const match = /^([A-Z]+)(\d+)$/.exec(address);
    if (match?.[1] && match[2]) cells.set(`${Number(match[2]) - 1},${columnIndex(match[1])}`, value);
  });
  return cells;
}

function setupGrid(setup: RecordedCase["setup"], formula: string): SheetData {
  const cells = setupCells(setup);
  cells.set(`0,${FORMULA_COLUMN}`, formula);
  cells.set(`0,${SHAPE_COLUMN}`, `=ROWS(F1#)&"x"&COLUMNS(F1#)`);
  const data = Array.from({ length: GRID_ROWS }, (_, row) =>
    Array.from({ length: FORMULA_COLUMN + 1 }, (_cell, col) => ({ v: cells.get(`${row},${col}`) ?? "" })),
  );
  return { name: "S", data };
}

interface EngineAnswer {
  shape: string;
  cells: CellValue[][];
}

/** The engine's answer to a recorded case: its spill's shape and the cells from F1. */
function engineAnswer(recorded: RecordedCase, rows: number, columns: number): EngineAnswer {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([setupGrid(recorded.setup, recorded.formula)]);
  const data = sheet?.data ?? [];
  const cells = Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_c, c) => data[r]?.[FORMULA_COLUMN + c] ?? ""));
  return { shape: String(data[0]?.[SHAPE_COLUMN] ?? ""), cells };
}

const sameValue = (actual: CellValue, expected: RecordedValue): boolean => (typeof expected === "object" ? actual === expected.error : actual === expected);

/** Whether the engine answers a recorded case as Excel did. */
export function matchesExcel(recorded: RecordedCase): boolean {
  const { expect } = recorded;
  if (expect.values && expect.rows && expect.columns) {
    const answer = engineAnswer(recorded, expect.rows, expect.columns);
    const flat = answer.cells.flat();
    return answer.shape === `${expect.rows}x${expect.columns}` && expect.values.every((value, index) => sameValue(flat[index] ?? "", value));
  }
  const single = engineAnswer(recorded, 1, 1).cells[0]?.[0] ?? "";
  return expect.error !== undefined ? single === expect.error : single === expect.value;
}
