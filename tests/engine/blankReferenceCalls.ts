// Generated calls for the functions that read a reference to one blank cell apart from the literal 0
// or "": every argument position may be the blank B2, a literal, a number, text, a logical value, an
// error cell or a range. The sheet they run beside is `BLANK_SHEET`; each call is calculated alone.

import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, type Random } from "./seededRandom.ts";

/** B2 is blank; B4 holds #DIV/0! and B7 #VALUE!. */
const SHEET_CELLS: Record<string, string | number | boolean> = {
  B1: 5,
  B3: "a",
  B4: "=1/0",
  B5: true,
  B6: 0,
  B7: '=VALUE("x")',
  C1: 1,
  C2: 2,
  C3: 3,
  D1: 2,
  D2: 4,
  D3: 7,
  E1: 1,
  E2: 2,
  E3: 3,
  E4: 4,
  E5: 5,
};

const SHEET_HEIGHT = 12;
const SHEET_WIDTH = 12;
const FORMULA_ROW = 0;
const FORMULA_COL = 6;
const ANSWER_HEIGHT = 5;
const ANSWER_WIDTH = 3;

const COLUMN_A = 65;
const placeOf = (address: string): { row: number; col: number } => ({ row: Number(address.slice(1)) - 1, col: address.charCodeAt(0) - COLUMN_A });

/** Calculates one sheet's cells. */
export type SheetCalculator = (sheet: SheetData) => CellValue[][];

const calculateHere: SheetCalculator = (sheet) => new SpreadsheetEngine().calculate(sheet).data;

/** The block of cells a call answers into, calculated alone beside the sheet's cells. */
export function answerOf(formula: string, calculate: SheetCalculator = calculateHere): CellValue[][] {
  const data = Array.from({ length: SHEET_HEIGHT }, () => Array.from({ length: SHEET_WIDTH }, (): { v: string | number | boolean } => ({ v: "" })));
  Object.entries(SHEET_CELLS).forEach(([address, value]) => {
    const { row, col } = placeOf(address);
    const cell = data[row]?.[col];
    if (cell) cell.v = value;
  });
  const formulaCell = data[FORMULA_ROW]?.[FORMULA_COL];
  if (formulaCell) formulaCell.v = formula;
  const grid = calculate({ name: "S", data });
  return Array.from({ length: ANSWER_HEIGHT }, (_, r) => Array.from({ length: ANSWER_WIDTH }, (_cell, c) => grid[FORMULA_ROW + r]?.[FORMULA_COL + c] ?? ""));
}

export const BLANK = "B2";
export const VALUE_ERROR_CELL = "B7";

const LIST_VALUES = [BLANK, "0", '""', "B1", "B3", "B4", "B5", "B6", "C1:C3", "2", "3", "(B2)"];
const PAIR_VALUES = [BLANK, "2", "0", "B1", "B3", "B4", "B6", "C1:C3", "D1:D3", "{1;2;3}"];
const TEXT_VALUES = [BLANK, '""', "0", "B1", "B3", "B4", "B5", "C1:C3", "B2:B3"];
const FORMATS = ["", "0", "1", "5", BLANK, "B4"];
const KNOWN_YS = ["{1;2;3}", "C1:C3", "E1:E5", "{1,2,3}"];
const KNOWN_XS = [BLANK, "B1", "B3", "B4", "C1:C3", "D1:D3", "{1;2}", "{1,2,3}", "E1:E5", "0", '""', "C1:D3"];

export const LIST_FUNCTIONS = ["MODE", "MODE.SNGL", "MODE.MULT"];
export const PAIR_FUNCTIONS = ["COVAR", "COVARIANCE.P", "COVARIANCE.S"];
export const FIT_FUNCTIONS = ["LINEST", "LOGEST", "TREND", "GROWTH"];

const MAX_LIST_ARGS = 4;

const withFormat = (name: string, value: string, format: string): string => (format === "" ? `=${name}(${value})` : `=${name}(${value},${format})`);

const AT_ONE_X_SHARE = 0.5;

/** TREND may be asked at one new x, which it answers by its own path. */
const fitCall = (random: Random): string => {
  const name = pick(random, FIT_FUNCTIONS);
  const atOneX = name === "TREND" && random() < AT_ONE_X_SHARE ? ",4" : "";
  return `=${name}(${pick(random, KNOWN_YS)},${pick(random, KNOWN_XS)}${atOneX})`;
};

/** One generated call of each kind, drawn by `random`. */
export const generatedCalls = (random: Random): string[] => {
  const count = 1 + Math.floor(random() * MAX_LIST_ARGS);
  const listArgs = Array.from({ length: count }, () => pick(random, LIST_VALUES));
  return [
    `=${pick(random, LIST_FUNCTIONS)}(${listArgs.join(",")})`,
    `=${pick(random, PAIR_FUNCTIONS)}(${pick(random, PAIR_VALUES)},${pick(random, PAIR_VALUES)})`,
    withFormat(pick(random, ["ARRAYTOTEXT", "VALUETOTEXT"]), pick(random, TEXT_VALUES), pick(random, FORMATS)),
    fitCall(random),
  ];
};
