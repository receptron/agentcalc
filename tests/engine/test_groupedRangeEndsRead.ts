// A bracket that only groups an intersection of written references and ends a range is a reference the `:` extends, as
// Excel reads it (#1007): `(A2:A5 A1:B3):A4` is `A2:A3:A4`. It was written as its overlap after the range passes had
// run, and the `:` beside it dropped. A formula the permit refuses reads as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { pick, runSeededChecks, type Random } from "./seededRandom.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const ROW_COUNT = 6;
const COLUMNS = ["A", "B", "C"];
const COLUMN_SCALE = 10;
// A1:A6 = 1..6, B1:B6 = 10..60, C1:C6 = 100..600; the formula is written a blank row below.
const ROWS = Array.from({ length: ROW_COUNT }, (_, row) => COLUMNS.map((_, col) => ({ v: (row + 1) * COLUMN_SCALE ** col })));
const FORMULA_ROW = ROW_COUNT + 1;
const HALF = 1 / 2;
// Far past what the permit reads, as long as a written intersection the engine already answers.
const LONG_INTERSECTION_OPERANDS = 25_000;
// The longest formula body, after its `=`, the permit reads.
const LONGEST_PERMITTED_BODY = 1024;
// Grouped range ends chained far past the most `:` the permit reads.
const MANY_GROUPED_ENDS = 126;
// The extended range's rows and one past it.
const SPILL_CHECKED = 4;

const shown = (answer: CellValue | undefined): CellValue | undefined => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** What `formula` answers below ROWS. */
function answer(formula: string): CellValue | undefined {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...ROWS, [], [{ v: formula }]] }]);
  return shown(sheet?.data[FORMULA_ROW]?.[0]);
}

/** The first `count` cells `formula` answers down its column, its spill included. */
function spilledDown(formula: string, count: number): (CellValue | undefined)[] {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...ROWS, [], [{ v: formula }]] }]);
  return Array.from({ length: count }, (_, below) => shown(sheet?.data[FORMULA_ROW + below]?.[0]));
}

/** What `formula` answers while RAND answers a half, and how many draws it took. */
const decided = (formula: string): { answer: CellValue | undefined; draws: number } => withScriptedDraws([HALF], () => answer(formula));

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

  it("spills a bare grouped range end through the extended range", () => {
    assert.deepEqual(spilledDown("=(A2:A5 A1:B3):A4", SPILL_CHECKED), [2, 3, 4, undefined]);
  });

  it("spills as before where the reader's name is parted from its bracket", () => {
    assert.deepEqual(spilledDown("=SUM ((A2:A5 A1:B3):A4)", SPILL_CHECKED), ["#NAME?", "#NAME?", undefined, undefined]);
  });

  it("extends the range under each plain reader", () => {
    expectWritten([
      ["=ROWS((A2:A5 A1:B3):A4)", "=ROWS(A2:A4)", 3],
      ["=COLUMNS((A2:A5 A1:B3):A4)", "=COLUMNS(A2:A4)", 1],
      ["=SUM((A2:A5 A1:B3):A4)", "=SUM(A2:A4)", 9],
      ["=COUNT((A2:A5 A1:B3):A4)", "=COUNT(A2:A4)", 3],
      ["=COUNTA((A2:A5 A1:B3):A4)", "=COUNTA(A2:A4)", 3],
      ["=AVERAGE((A2:A5 A1:B3):A4)", "=AVERAGE(A2:A4)", 3],
      ["=MIN((A2:A5 A1:B3):A4)", "=MIN(A2:A4)", 2],
      ["=MAX((A2:A5 A1:B3):A4)", "=MAX(A2:A4)", 4],
      ["=PRODUCT((A2:A5 A1:B3):A4)", "=PRODUCT(A2:A4)", 24],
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
      ["=SUM(A1:A3 (A2:A5 A1:B3):A4)", "=SUM(A2:A3)", 5],
      ["=SUM(A1,(A2:A5 A1:B3):A4)", "=SUM(A1,A2:A4)", 10],
      ["=SUM((A1):A2,(A2:A5 A1:B3):A4)", "=SUM(A1:A2,A2:A4)", 12],
      ["=SUM((A2:A5 A1:B3):A4,B1 B1:C2)", "=SUM(A2:A4,B1)", 19],
      ["=SUM((A1:B2) (A2:A5 A1:B3):A4)", "=SUM(A2)", 2],
      ["=(A2:A5 A1:B3):A4", "=A2:A4", 2],
      ["=ROWS((A2 : A5 A1:B3):A4)", "=ROWS(A2:A4)", 3],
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
      ["=ROWS((2:5 1:3):A4)", 2],
      ["=SUM((A2:A5 A1:B3):A4,1:2)", 333],
      ["=ROWS((A2:A5\nA1:B3):A4)", 2],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
  });

  it("reads as before beside a call other than a plain reader, or a call beside `:`", () => {
    const asBefore: readonly (readonly [string, CellValue])[] = [
      ["=SUM(A1:INDEX((A2:A5 A1:B3):A4,3))", "#REF!"],
      ["=SUM(A1:A3 (A2:A5 A1:B3):A4:IF(1,A5,A6))", "#N/A"],
      ["=SUM(A1:A3 (A2:A5 A1:B3):INDEX(A1:A5,4))", "#N/A"],
      ["=SUM(IF(1,A4,A5):(A2:A5 A1:B3) A1:A3)", "#N/A"],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
    const mixed = "=CHOOSE(SUM(A1:INDEX(A1:A6,ROWS((A2:A5 A1:B3):A4)),ROWS((A2:A5 A1:B3):A4)),1,2,3,4,5,RAND(),7,8,9)";
    assert.deepEqual(decided(mixed), { answer: 5, draws: 0 });
    assert.deepEqual(decided("=CHOOSE(ROWS((A2:A5 A1:B3):A4),1,2,RAND())"), { answer: 2, draws: 0 });
  });

  it("reads as before beside a union, a number, a call in an argument, or a bracket touching a `)`", () => {
    const asBefore: readonly (readonly [string, CellValue])[] = [
      ["=ROWS((A2:A5 A1:B3):A4 SUM(A1))", 2],
      ["=ROWS((A2:A5 A1:B3):A4 (1))", 2],
      ["=SUM((A2:A5 A1:B3):A4,COUNT(A1:(SUM(A1))))", 0],
      ["=SUM((A2:A5 A1:B3):A4,1)", 1],
      ["=SUM((A2:A5 A1:B3):A4,A1,1)", 2],
      ["=SUM((A2:A5 A1:B3):A4,MAX(A1:A2))", 2],
      ["=ROWS((A2:A5 A1:B3):A4 ())", 2],
      ["=SUM((A2:A5 A1:B3):A4,LOG10)", 0],
      ["=ROWS((LOF10 LOF10):LOG9:LOF9 (LOG9))", 1],
      ["=ROWS((LOF10 LOF10):LOG9:LOF9 (A1))", 1],
      ["=SUM((A2:A5 A1:B3):A4 (A2:A3,A5))", 0],
      ["=SUM((A2:A3,A5) (A2:A5 A1:B3):A4)", 0],
      ["=SUM((A2:A5 A1:B3):A4,(A1,A2))", 3],
      ["=SUM(SUM(A1)(A2:A5 A1:B3):A4)", "#VALUE!"],
      ["=ROWS(SUM(A1)(A2):(A2:A5 A1:B3):A4)", 2],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
  });
});

describe("a grouped intersection ending a range, nested, erring or long, read as before", () => {
  it("reads as before where a grouped range end stands inside another group beside `:`", () => {
    const asBefore: readonly (readonly [string, CellValue])[] = [
      ["=ROWS(((A2:A5 A1:B3):A4 A1:A5):A6)", 5],
      ["=ROWS((((A2:A5 A1:B3):A4 A1:A5):A6 A1:A5):B5)", 5],
      ["=SUM(A6:(A1:A5 (A3 A1:B4):B4))", "#VALUE!"],
      ["=SUM((A2:A5 A1:B3):A4,((A2):A4 A1:B5):A5)", 0],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
    assert.deepEqual(decided("=CHOOSE(ROWS(((A2:A5 A1:B3):A4 A1:A5):A6),1,2,RAND(),4,5)"), { answer: 5, draws: 0 });
  });

  it("reads as before where the first or second read wrote an error", () => {
    assert.equal(answer("=SUM((A1:A2 C1:C2):A4)"), "#NULL!");
    assert.equal(answer("=SUM((A2:A5 A1:B3):A4,ROWS(A1 B1))"), "#NULL!");
    assert.equal(answer("=SUM((A2:A5 A1:B3):A4,COUNTA(A1 B1))"), 1);
    assert.equal(answer("=SUM(A1 (A2:A5 A1:B3):A4)"), 0);
    assert.equal(answer("=COUNT((A2:A5 A1:B3):A4,A1 B1)"), 0);
  });

  it("reads as before past the length or the `:` the permit reads, with or without a grouped range end", () => {
    assert.equal(answer(`=SUM(${"A1 ".repeat(LONG_INTERSECTION_OPERANDS)}A1)`), 1);
    const paddedTo = (length: number): string => `=SUM((A2:A5 A1:B3):A4${" ".repeat(length - "SUM((A2:A5 A1:B3):A4)".length)})`;
    assert.equal(answer(paddedTo(LONGEST_PERMITTED_BODY)), 9);
    assert.equal(answer(paddedTo(LONGEST_PERMITTED_BODY + 1)), 0);
    const manyGroups = Array.from({ length: MANY_GROUPED_ENDS }, (_, at) => (at === MANY_GROUPED_ENDS - 1 ? "(B2 B2)" : "(B1 B1)"));
    assert.equal(answer(`=ROWS(${manyGroups.join(":")})`), 1);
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

/** The rectangle two areas span, as a range between them reads. */
const spanned = (first: Area, second: Area): Area => ({
  top: Math.min(first.top, second.top),
  bottom: Math.max(first.bottom, second.bottom),
  left: Math.min(first.left, second.left),
  right: Math.max(first.right, second.right),
});

const GROUPS: readonly ((first: string, second: string) => string)[] = [
  (first, second) => `(${first} ${second})`,
  (first, second) => `((${first} ${second}))`,
  (first, second) => `(${first} (${second}))`,
  (first, second) => `( ${first}  ${second} )`,
];
// Readers that take one reference: an extra argument is an error on both sides of a comparison.
const ONE_REFERENCE = new Set(["ROWS", "COLUMNS"]);
const READERS = ["ROWS", "COLUMNS", "SUM", "COUNT", "COUNTA", "AVERAGE", "MIN", "MAX", "PRODUCT"];
const EXTRAS = ["", ",A1:A3", ",A1 A1:B2", ",(A1:A2):A3", ",B1"];
const SEEDS = 150;
const BASE_SEED = 1007;

/** A range ended by a grouped intersection, written and as the area it reads; null where the overlap misses. */
function groupedRange(random: Random): { text: string; area: Area } | null {
  const [first, second, end] = [randomArea(random), randomArea(random), randomArea(random)];
  const met = overlap(first, second);
  if (met === null) return null;
  const group = pick(random, GROUPS)(areaText(first), areaText(second));
  const text = random() < HALF ? `${group}:${areaText(end)}` : `${areaText(end)}:${group}`;
  return { text, area: spanned(met, end) };
}

/** A generated formula with a grouped intersection ending a range, and the same reader over the area it reads, both
 *  with the same other arguments; null where an overlap misses. */
function generatedPair(random: Random): [string, string] | null {
  const range = groupedRange(random);
  const outer = random() < HALF ? randomArea(random) : null;
  const reader = pick(random, READERS);
  const extra = pick(random, EXTRAS);
  const met = range === null ? null : outer === null ? range.area : overlap(outer, range.area);
  if (range === null || met === null) return null;
  const outerText = outer === null ? "" : `${areaText(outer)} `;
  const others = ONE_REFERENCE.has(reader) ? "" : extra;
  return [`=${reader}(${outerText}${range.text}${others})`, `=${reader}(${areaText(met)}${others})`];
}

describe(`generated grouped intersections ending a range (seeds ${BASE_SEED}–${BASE_SEED + SEEDS - 1})`, () => {
  it("answer as the reader over the area they read", () => {
    runSeededChecks(BASE_SEED, SEEDS, [
      function areaRead(random: Random, where: string): void {
        const pair = generatedPair(random);
        if (pair === null) return;
        const [formula, area] = pair;
        const expected = answer(area);
        assert.equal(typeof expected, "number", `${where}: ${area}`);
        assert.equal(answer(formula), expected, `${where}: ${formula}`);
      },
    ]);
  });
});
