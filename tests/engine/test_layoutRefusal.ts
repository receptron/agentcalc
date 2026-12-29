// A reference too large to lay out, read as one value or as an array value (a lift, an operator, a nested TRANSPOSE),
// answers the layout cap's #NUM! instead of #ERROR! or running without answering (#736, #850). A read bounded by the
// stored cells keeps its answer, and a reference failure, a loop or a spill refusal still comes first.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { refusesAreaRead, refusesTable } from "../../src/engine/layoutRefusal.ts";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { onEmpty } from "./oversizedSheets.ts";

// The engine's layout cap, as completeRows.ts states it: a table of more places than this is refused.
const CAP = 2 ** 27;
const NUM = "#NUM!";
const DENSE = { numericOnly: false };
const KINDS = [DENSE, { numericOnly: false, keepBlanks: true }, { numericOnly: true }, { numericOnly: false, skipBlanks: true }];

const area = (rows: number, columns: number) => ({ firstRow: 0, lastRow: rows - 1, firstCol: 0, lastCol: columns - 1 });

describe("refusesTable and refusesAreaRead", () => {
  it("refuse a table only past the cap, whatever its shape", () => {
    const shapes: [number, number, boolean][] = [
      [CAP, 1, false],
      [1, CAP, false],
      [CAP + 1, 1, true],
      [2 ** 14, 2 ** 13, false],
      [2 ** 14, 2 ** 13 + 1, true],
      [262_144, 16_384, true],
      [1, 1, false],
      [0, 0, false],
    ];
    assert.deepEqual(
      shapes.map(([rows, columns]) => refusesTable({ rows, columns })),
      shapes.map(([, , refused]) => refused),
    );
  });

  it("refuse a read keeping every place past the cap, never one keeping only stored cells", () => {
    assert.deepEqual(
      KINDS.map((kind) => refusesAreaRead(area(262_144, 16_384), kind)),
      [true, true, false, false],
    );
    assert.deepEqual(
      KINDS.map((kind) => refusesAreaRead(area(2 ** 14, 2 ** 13), kind)),
      [false, false, false, false],
    );
  });

  it("measure an area from its corners, an offset one included", () => {
    const offset = { firstRow: 5, lastRow: 5 + CAP, firstCol: 3, lastCol: 3 };
    assert.equal(refusesAreaRead(offset, DENSE), true);
    assert.equal(refusesAreaRead({ ...offset, lastRow: 4 + CAP }, DENSE), false);
  });
});

describe("a reference too large to lay out on an empty sheet", () => {
  it("answers #NUM! in a slot reading one value (#736)", () => {
    const formulas = ["=PROB({1;2},{0.5;0.5},@)", "=CORREL.TEST({1;2;3},{1;2;3},@)", "=ENTROPY({1;2;3},,@)", "=THEILSLOPES({1;2;3},{1;2;3},@)"];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => NUM),
    );
  });

  it("answers #NUM! lifted element by element (#736)", () => {
    const formulas = ["=ROUND(1,@)", "=NORM.DIST(1,0,1,@)", "=LARGE({1;2;3},@)", "=FORECAST(@,{1;2;3},{1;2;3})", "=INTERP(@,{1;2;3},{1;2;3})"];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => NUM),
    );
  });

  it("answers #NUM! as an array value: alone, under an operator, or through a nested TRANSPOSE (#850)", () => {
    const formulas = ["=@", "=@+1", "=-@", '=@&"x"', "=CUMPROD(1+@)", "=RLE(@>0)", "=ROWS(TRANSPOSE(@))", "=SUM(TRANSPOSE(@))", "=MMULT(TRANSPOSE(@),{1})"];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => NUM),
    );
  });

  it("passes the refusal on as a value a catcher catches", () => {
    assert.equal(onEmpty("=IFERROR(ROUND(1,@),7)"), 7);
    assert.equal(onEmpty("=ISERROR(SUM(TRANSPOSE(@)))"), true);
  });

  it("keeps the answers read from the stored cells or the reference's shape", () => {
    const cases: [string, unknown][] = [
      ["=ROWS(@)", 262_144],
      ["=COLUMNS(@)", 16_384],
      ["=SUM(@)", 0],
      ["=COUNTA(@)", 0],
      ["=INDEX(@,1,1)", 0],
      ["=MMULT(@,{1})", "#VALUE!"],
      ["=TRANSPOSE(@)", "#SPILL!"],
    ];
    assert.deepEqual(
      cases.map(([formula]) => onEmpty(formula)),
      cases.map(([, answer]) => answer),
    );
  });

  it("leaves a block that fits as before: #VALUE! in a one-value slot, a spilled table when lifted", () => {
    assert.equal(onEmpty("=PROB({1;2},{0.5;0.5},S!A1:B5)"), "#VALUE!");
    assert.equal(onEmpty("=ROWS(TRANSPOSE(S!A1:B5))"), 2);
    assert.equal(onEmpty("=ARRAYTOTEXT(ROUND(1,S!A1:B2))"), "1, 1, 1, 1");
  });
});

describe("what comes before the layout refusal", () => {
  it("a sheet the workbook lacks answers #REF!", () => {
    const formulas = ["=Nope!A1:XFD262144", "=Nope!A1:XFD262144+1", "=ROUND(1,Nope!A1:XFD262144)", "=PROB({1;2},{0.5;0.5},Nope!A1:XFD262144)"];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => "#REF!"),
    );
  });

  it("a loop through the formula's own cell is still found", () => {
    const formulas = ["=ROUND(1,A1:XFD262144)", "=A1:XFD262144+1", "=PROB({1;2},{0.5;0.5},A1:XFD262144)", "=ROWS(TRANSPOSE(A1:XFD262144))"];
    const answers = formulas.map((formula) => new SpreadsheetEngine().calculateWorkbook([{ name: "F", data: [[{ v: formula }]] }])[0]?.data[0]?.[0]);
    assert.deepEqual(
      answers,
      formulas.map(() => "#REF!"),
    );
  });

  it("a table that cannot spill from its cell answers #SPILL!", () => {
    const empty: SheetData = { name: "S", data: [] };
    const [, alone, lifted] = valuesOn([empty], ["", "=S!A1:XFD1048576", "=S!A1:XFD1048576+1"]);
    assert.deepEqual([alone, lifted], ["#SPILL!", "#SPILL!"]);
  });
});
