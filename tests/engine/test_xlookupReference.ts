// XLOOKUP answers a reference whenever its return array is a reference, whatever its lookup array is (an
// array constant, a calculation, a range): ISREF, ROW, CELL, COUNTA and WORKDAY's holidays read it as that
// reference. The generated cases compare XLOOKUP read by a reader with the reference worked out here on
// its own; a failure prints the seed, rerun one with XLOOKUP_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SheetData } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValuesOn } from "./formulaSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

// B1:D3 holds 1 to 9 by rows, B3 and C1 blank; E1 TRUE.
const data: SheetData = {
  name: "Sheet1",
  data: [
    [{ v: "" }, { v: 1 }, { v: "" }, { v: 3 }, { v: true }],
    [{ v: "" }, { v: 4 }, { v: 5 }, { v: 6 }],
    [{ v: "" }, { v: "" }, { v: 8 }, { v: 9 }],
  ],
};

const valuesOf = (formulas: string[]): CellValue[] => formulaValuesOn(data, formulas);

describe("XLOOKUP over a lookup array that is no written reference", () => {
  it("answers a reference into its return range", () => {
    const formulas = [
      "=ISREF(XLOOKUP(1,{1},Sheet1!B1:B1))",
      "=ISREF(XLOOKUP(2,SEQUENCE(3),Sheet1!B1:B3))",
      "=ROW(XLOOKUP(2,{1;2;3},Sheet1!B1:D3))",
      '=CELL("address",XLOOKUP(3,{1,2,3},Sheet1!B1:D2))',
      "=COLUMNS(XLOOKUP(2,{1;2;3},Sheet1!B1:D3))",
      "=ISREF(XLOOKUP(2,{1;2;3},IF(TRUE,Sheet1!B1:B3)))",
      "=ROW(XLOOKUP(2,{1;2;3},TAKE(Sheet1!D1:D4,3)))",
      "=ISREF(IF(TRUE,XLOOKUP(1,{1},Sheet1!B1:B1)))",
    ];
    assert.deepEqual(valuesOf(formulas), [true, true, 2, "Sheet1!$D$1", 3, true, 2, true]);
  });

  it("reads as that reference where a blank or a logical cell is read otherwise than its value", () => {
    const formulas = [
      "=COUNTA(XLOOKUP(3,{1;2;3},Sheet1!B1:B3))",
      "=COUNTBLANK(XLOOKUP(2,{1,2,3},Sheet1!B1:D1))",
      "=WORKDAY(1,1,XLOOKUP(1,{1},Sheet1!E1:E1))",
      "=WORKDAY(1,1,Sheet1!E1)",
    ];
    assert.deepEqual(valuesOf(formulas), [0, 1, "#VALUE!", "#VALUE!"]);
  });

  it("answers a value where the return array is no reference, the lookup value an array, or nothing matches", () => {
    const formulas = [
      "=ISREF(XLOOKUP(2,{1;2;3},{4;5;6}))",
      "=ISREF(XLOOKUP(2,{1;2;3},SEQUENCE(3)))",
      "=ISREF(XLOOKUP({1;2},{1;2;3},Sheet1!B1:B3))",
      "=ISREF(XLOOKUP(9,{1;2;3},Sheet1!B1:B3))",
      "=ISREF(XLOOKUP(2,{1;2;3},Sheet1!B1:B2))",
      "=XLOOKUP(2,{1;2;3},Sheet1!B1:B3)",
    ];
    assert.deepEqual(valuesOf(formulas), [false, false, false, false, false, 4]);
  });

  it("answers its if_not_found as written when nothing matches", () => {
    assert.deepEqual(valuesOf(["=ISREF(XLOOKUP(9,{1;2;3},Sheet1!B1:B3,Sheet1!D1))", "=ISREF(XLOOKUP(9,{1;2;3},Sheet1!B1:B3,7))"]), [true, false]);
  });
});

const GENERATED_CASES = 240;
const DEFAULT_SEED = 20261208;
const SEED = Number(process.env["XLOOKUP_REFERENCE_SEED"] ?? DEFAULT_SEED);
const LETTERS = "ABCDEF";
const SIZE = 3;
const READERS = ["ROW", "COLUMN", "ROWS", "COLUMNS", "ISREF", "COUNTA", "COUNTBLANK", "SUM", 'CELL("address",'];

interface Generated {
  call: string;
  reference: string;
}

const areaText = (top: number, left: number, bottom: number, right: number): string => `Sheet1!${LETTERS[left]}${top}:${LETTERS[right]}${bottom}`;

/** A lookup array of 1..SIZE running `along` a row or down a column, written one of the ways XLOOKUP is given one. */
function lookupArray(alongRow: boolean, random: Random): string {
  const separator = alongRow ? "," : ";";
  return pick(random, [
    `{${Array.from({ length: SIZE }, (_, index) => index + 1).join(separator)}}`,
    alongRow ? `SEQUENCE(1,${SIZE})` : `SEQUENCE(${SIZE})`,
    `TRANSPOSE(${alongRow ? "{1;2;3}" : "{1,2,3}"})`,
  ]);
}

/** An XLOOKUP call over a return range at (top, left), and the reference it answers, worked out by hand:
 *  the cell at the match of a range of one line, else the matched row (down a column) or column (along a row). */
function generatedCall(random: Random): Generated {
  const alongRow = random() < 0.5;
  const [top, left] = [1 + Math.floor(random() * 3), 1 + Math.floor(random() * 2)];
  const isBlock = random() < 0.4;
  const [bottom, right] = alongRow ? [top + (isBlock ? 1 : 0), left + SIZE - 1] : [top + SIZE - 1, left + (isBlock ? 1 : 0)];
  const key = 1 + Math.floor(random() * SIZE);
  const call = `XLOOKUP(${key},${lookupArray(alongRow, random)},${areaText(top, left, bottom, right)})`;
  const at = key - 1;
  const reference = alongRow ? areaText(top, left + at, bottom, left + at) : areaText(top + at, left, top + at, right);
  return { call, reference };
}

const readOf = (reader: string, argument: string): string => (reader.endsWith(",") ? `=${reader}${argument})` : `=${reader}(${argument})`);

describe("generated XLOOKUP over an array lookup array", () => {
  it("reads as the reference of the cell or line it finds", () => {
    const random = seededRandom(SEED);
    const pairs = Array.from({ length: GENERATED_CASES }, (): [string, string] => {
      const { call, reference } = generatedCall(random);
      const reader = pick(random, READERS);
      return [readOf(reader, call), readOf(reader, reference)];
    });
    const answers = valuesOf(pairs.flat());
    pairs.forEach(([call, written], index) => assert.deepEqual(answers[index * 2], answers[index * 2 + 1], `seed ${SEED}: ${call} against ${written}`));
  });
});
