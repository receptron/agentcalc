// A bracket that only groups an intersection of written references and ends a range is a reference the `:` extends, as
// Excel reads it (#1007): `(A2:A5 A1:B3):A4` is `A2:A3:A4`. It was written as its overlap after the range passes had
// run, and the `:` beside it dropped. A formula the permit refuses reads as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { pick, runSeededChecks, type Random } from "./seededRandom.ts";

const ROW_COUNT = 6;
const COLUMNS = ["A", "B", "C"];
const COLUMN_SCALE = 10;
// A1:A6 = 1..6, B1:B6 = 10..60, C1:C6 = 100..600; the formula is written a blank row below.
const ROWS = Array.from({ length: ROW_COUNT }, (_, row) => COLUMNS.map((_, col) => ({ v: (row + 1) * COLUMN_SCALE ** col })));
const FORMULA_ROW = ROW_COUNT + 1;

const shown = (answer: CellValue | undefined): CellValue | undefined => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** What `formula` answers below ROWS. */
function answer(formula: string): CellValue | undefined {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...ROWS, [], [{ v: formula }]] }]);
  return shown(sheet?.data[FORMULA_ROW]?.[0]);
}

/** Each formula answers as its written form, and as `expected`. */
const expectWritten = (cases: readonly (readonly [string, string, CellValue])[]): void =>
  cases.forEach(([formula, written, expected]) => {
    assert.equal(answer(written), expected, written);
    assert.equal(answer(formula), expected, formula);
  });

describe("a grouped intersection ending a range", () => {
  it("answers the issue's formulas as the overlap extended by the range", () => {
    expectWritten([
      ["=ROWS((A2:A5 A1:B3):A4)", "=ROWS(A2:A4)", 3],
      ["=ROWS(A1:B2 (A2:A5 A1:B3):A4)", "=ROWS(A1:B2 A2:A4)", 1],
      ["=ROWS(A1:B2 ((A2:A5 A1:B3)):A4)", "=ROWS(A1:B2 A2:A4)", 1],
    ]);
  });

  it("extends the range as the first end, the second, both, nested, in a longer chain and in a call", () => {
    expectWritten([
      ["=ROWS(A4:(A2:A5 A1:B3))", "=ROWS(A2:A4)", 3],
      ["=SUM((A2:A5 A1:B3):A4)", "=SUM(A2:A4)", 9],
      ["=SUM((A2:A5 A1:B3) : A4)", "=SUM(A2:A4)", 9],
      ["=SUM(($A$2:$A$5 A1:B3):A4)", "=SUM(A2:A4)", 9],
      ["=sum((a2:a5 a1:b3):a4)", "=SUM(A2:A4)", 9],
      ["=COLUMNS((A2:B5 B1:C3):A4)", "=COLUMNS(A2:B4)", 2],
      ["=SUM((A2:A5 A1:B3):(B4 B1:B5))", "=SUM(A2:B4)", 99],
      ["=SUM((A1:B3 (A2:A5)):A4)", "=SUM(A2:A4)", 9],
      ["=SUM(A1:B2 (A2:A5 A1:B3):B4)", "=SUM(A2:B2)", 22],
      ["=SUM((A2:A5 A1:B3):A4:A5)", "=SUM(A2:A5)", 14],
      ["=SUM((A2:A5 A1:B3):A4,1)", "=SUM(A2:A4,1)", 10],
      ["=SUM((A2:A5 A1:B3):A4,(A1,A2))", "=SUM(A2:A4,(A1,A2))", 12],
      ["=SUM(INDEX((A2:A5 A1:B3):A4,2))", "=SUM(INDEX(A2:A4,2))", 3],
      ["=(A2:A5 A1:B3):A4", "=A2:A4", 2],
    ]);
  });
});

describe("a grouped intersection ending a range, in a formula the permit refuses", () => {
  it("reads as before beside an operator, a logical, a LET name, a sheet, a union or call inside, or a whole line", () => {
    const asBefore: readonly (readonly [string, CellValue])[] = [
      ["=ROWS((A2:A5 A1:B3):A4)+0", 2],
      ["=ROWS((A2:A5 A1:B3):A4,TRUE)", "#ERROR!"],
      ["=LET(x,A1,ROWS((A2:A5 A1:B3):A4))", 2],
      ["=ROWS((S!A2:A5 A1:B3):A4)", 3],
      ["=SUM((A1,A2 A1:B3):A4)", "#VALUE!"],
      ["=SUM((A:A 2:2):A4)", "#VALUE!"],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
  });

  it("reads as before where the first read wrote an error", () => {
    assert.equal(answer("=SUM((A1:A2 C1:C2):A4)"), "#NULL!");
    assert.equal(answer("=SUM((A2:A5 A1:B3):A4,ROWS(A1 B1))"), "#NULL!");
  });
});

/** Rows 1-based, columns 0-based, both inclusive. */
interface Area {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** A random area within ROWS. */
function randomArea(random: Random): Area {
  const top = 1 + Math.floor(random() * ROW_COUNT);
  const left = Math.floor(random() * COLUMNS.length);
  const bottom = top + Math.floor(random() * (ROW_COUNT + 1 - top));
  return { top, bottom, left, right: left + Math.floor(random() * (COLUMNS.length - left)) };
}

const cellOf = (row: number, col: number): string => `${COLUMNS[col] ?? ""}${row}`;

/** An area written as a reference, one cell as itself. */
function areaText(area: Area): string {
  const [first, last] = [cellOf(area.top, area.left), cellOf(area.bottom, area.right)];
  return first === last ? first : `${first}:${last}`;
}

/** The overlap of two areas, null where they do not meet. */
function overlap(first: Area, second: Area): Area | null {
  const top = Math.max(first.top, second.top);
  const bottom = Math.min(first.bottom, second.bottom);
  const left = Math.max(first.left, second.left);
  const right = Math.min(first.right, second.right);
  return top > bottom || left > right ? null : { top, bottom, left, right };
}

const GROUPS: readonly ((first: string, second: string) => string)[] = [
  (first, second) => `(${first} ${second})`,
  (first, second) => `((${first} ${second}))`,
  (first, second) => `(${first} (${second}))`,
  (first, second) => `( ${first}  ${second} )`,
];
const READERS = ["ROWS", "COLUMNS", "SUM", "COUNT", "MAX"];
const EXTRAS = ["", ",A1:A3", ",(A1,A2)", ",SUM(A1 A1:B2)", ",(A1:A2):A3", ",1"];
const SEEDS = 150;
const BASE_SEED = 1007;
const HALF = 1 / 2;

/** A generated formula with a grouped intersection ending a range, and the same formula with the overlap written bare;
 *  null where the two areas do not meet. */
function generatedPair(random: Random): [string, string] | null {
  const [first, second, end] = [randomArea(random), randomArea(random), randomArea(random)];
  const group = pick(random, GROUPS)(areaText(first), areaText(second));
  const outer = random() < HALF ? `${areaText(randomArea(random))} ` : "";
  const onLeft = random() < HALF;
  const [reader, extra] = [pick(random, READERS), pick(random, EXTRAS)];
  const written = (operand: string): string => `=${reader}(${outer}${onLeft ? `${operand}:${areaText(end)}` : `${areaText(end)}:${operand}`}${extra})`;
  const met = overlap(first, second);
  return met === null ? null : [written(group), written(areaText(met))];
}

describe(`generated grouped intersections ending a range (seeds ${BASE_SEED}–${BASE_SEED + SEEDS - 1})`, () => {
  it("answer as the formula with the overlap written bare", () => {
    runSeededChecks(BASE_SEED, SEEDS, [
      function overlapWrittenBare(random: Random, where: string): void {
        const pair = generatedPair(random);
        if (pair === null) return;
        const [formula, bare] = pair;
        assert.equal(answer(formula), answer(bare), `${where}: ${formula}`);
      },
    ]);
  });
});
