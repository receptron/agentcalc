// Generated calls of the ToolPak functions with a place taking a number after places taking an array
// (XIRR's guess, a list function's later values): array constants first, then a logical, written or
// from a cell. Error-free constants are not the error answered first, so the logical answers #VALUE!;
// a first constant opening with an error is that error. A failure prints the seed; rerun with TOOLPAK_ARRAY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const GENERATED_CASES = 400;
const MAX_ROWS = 2;
const MAX_COLUMNS = 3;
const MAX_LIST_ARRAYS = 3;
const MAX_TRAILING_NUMBERS = 2;
const LIST_FUNCTIONS = ["GCD", "LCM", "MULTINOMIAL", "IMSUM", "IMPRODUCT"];
const NUMBERS = ["1", "2", "-100", "110", "0.5"];
const ELEMENTS = [...NUMBERS, '"a"', '"1+i"', "TRUE", "FALSE"];
const ERRORS = ["#N/A", "#DIV/0!", "#NUM!", "#VALUE!"];
// Each row holds TRUE and FALSE in A and B, the call in C.
const LOGICALS = ["TRUE", "FALSE", "A{row}", "B{row}"];
const FORMULA_COLUMN = 2;

const count = (random: Random, most: number): number => 1 + Math.floor(random() * most);

/** An array constant `rows` × `columns` of elements drawn by `element`. */
const arrayConstant = (random: Random, element: () => string): string => {
  const columns = count(random, MAX_COLUMNS);
  const rows = Array.from({ length: count(random, MAX_ROWS) }, () => Array.from({ length: columns }, element).join(","));
  return `{${rows.join(";")}}`;
};

const errorFree = (random: Random): string => arrayConstant(random, () => pick(random, ELEMENTS));

/** A constant whose first element is `error`, the rest numbers, so the function meets the error first. */
const holding = (random: Random, error: string): string => {
  const columns = count(random, MAX_COLUMNS);
  const numbers = Array.from({ length: columns * count(random, MAX_ROWS) - 1 }, () => pick(random, NUMBERS));
  const elements = [error, ...numbers];
  const rows = Array.from({ length: elements.length / columns }, (_, row) => elements.slice(row * columns, (row + 1) * columns).join(","));
  return `{${rows.join(";")}}`;
};

interface Call {
  name: string;
  arrays: string[];
  rest: string[];
}

const callOf = (random: Random, arrays: (count: number) => string[]): Call => {
  const name = pick(random, ["XIRR", ...LIST_FUNCTIONS]);
  const trailing = Array.from({ length: Math.floor(random() * (MAX_TRAILING_NUMBERS + 1)) }, () => String(count(random, MAX_COLUMNS)));
  const rest = name === "XIRR" ? [pick(random, LOGICALS)] : [pick(random, LOGICALS), ...trailing];
  return { name, arrays: arrays(name === "XIRR" ? 2 : count(random, MAX_LIST_ARRAYS)), rest };
};

const written = (call: Call, row: number): string => `=${call.name}(${[...call.arrays, ...call.rest].join(",").replaceAll("{row}", String(row + 1))})`;

function answers(formulas: string[]): unknown[] {
  const data = formulas.map((formula) => [{ v: true }, { v: false }, { v: formula }]);
  const sheet = new SpreadsheetEngine().calculate({ name: "S", data }).data;
  return formulas.map((_, row) => cellAt(sheet, row, FORMULA_COLUMN));
}

const baseSeed = Number(process.env["TOOLPAK_ARRAY_SEED"] ?? Date.now() % 1_000_000);

describe("a ToolPak logical after array constants, generated", () => {
  it(`answers #VALUE! after error-free constants (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    const calls = Array.from({ length: GENERATED_CASES }, () => callOf(random, (n) => Array.from({ length: n }, () => errorFree(random))));
    const formulas = calls.map(written);
    answers(formulas).forEach((answer, index) => assert.equal(answer, "#VALUE!", `seed ${baseSeed}: ${formulas[index]}`));
  });

  it(`answers the error a first constant opens with (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    const errors: string[] = [];
    const calls = Array.from({ length: GENERATED_CASES }, () =>
      callOf(random, (n) => {
        const error = pick(random, ERRORS);
        errors.push(error);
        return [holding(random, error), ...Array.from({ length: n - 1 }, () => errorFree(random))];
      }),
    );
    const formulas = calls.map(written);
    answers(formulas).forEach((answer, index) => assert.equal(answer, errors[index], `seed ${baseSeed}: ${formulas[index]}`));
  });
});
