// A calculation at a range place that names another sheet is read as the same calculation naming its own sheet's cell
// (#612): it is no reference, so the sheet it mentions is not where it is read. A reference, a union, and a calculation
// naming a missing sheet or a 3-D span keep their qualifier. The generated check: each calculation naming S answers as
// the same calculation naming the formula's own sheet, whose cells hold the same values. Rerun with
// SHEET_QUALIFIER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { namesSheetsPlainly, readSheetQualifier } from "../../src/engine/readSheetQualifier.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const baseSeed = Number(process.env["SHEET_QUALIFIER_SEED"] ?? Date.now() % 1_000_000);
const SAMPLES = 80;
const isSheet = (name: string): boolean => ["S", "My S"].includes(name);
const READING = { isSheet, calculatesAlikeAgain: (text: string): boolean => !text.includes("RAND") };

describe("readSheetQualifier", () => {
  it("keeps the qualifier of a reference, a union, and a calculation naming a missing sheet or a 3-D span", () => {
    assert.deepEqual(readSheetQualifier("S!A1", READING), { sheetName: "S", ref: "A1" });
    assert.deepEqual(readSheetQualifier("'My S'!A1:B2", READING), { sheetName: "My S", ref: "A1:B2" });
    assert.deepEqual(readSheetQualifier("Nope!A1", READING), { sheetName: "Nope", ref: "A1" });
    assert.notEqual(readSheetQualifier("(S!A1,S!B1)", READING), null);
    assert.notEqual(readSheetQualifier("IF(TRUE,1,Nope!A1)", READING), null);
    assert.notEqual(readSheetQualifier("SUM(S:S!A1)", READING), null);
    assert.notEqual(readSheetQualifier("IF(TRUE,1,S!A1)", { ...READING, isSheet: () => false }), null);
  });

  it("keeps the qualifier of a calculation holding an error literal a rewrite may have written for a reference", () => {
    ["IF(TRUE,1,#VALUE!)", "IF(TRUE,#REF!,S!A1)", "IF(TRUE,1,#NUM!)", "IF(TRUE,1,#SPILL!)", "IF(TRUE,1,#CALC!)", "IF(TRUE,1,#ERROR!)"].forEach((text) =>
      assert.notEqual(readSheetQualifier(text, READING), null, text),
    );
  });

  it("keeps the qualifier of a calculation that does not calculate alike again", () => {
    ["S!A1+RAND()", "'S'!RAND()", "IF(TRUE,1,S!A1+RAND())"].forEach((text) => assert.notEqual(readSheetQualifier(text, READING), null, text));
  });

  it("keeps the qualifier written before a call, which names no reference", () => {
    ["'S'!RAND()", "1+S!ABS(1)", "S! SUM (A1)"].forEach((text) => assert.notEqual(readSheetQualifier(text, READING), null, text));
  });

  it("reads a calculation naming only sheets the workbook has, and a text naming no sheet, on the formula's own sheet", () => {
    ["IF(TRUE,1,S!A1)", "S!A1+ABS(1)", "SUM('My S'!A1:A2)", "A1", "IF(TRUE,1,B1)", "", "1"].forEach((text) =>
      assert.equal(readSheetQualifier(text, READING), null, text),
    );
  });
});

describe("namesSheetsPlainly", () => {
  it("finds every sheet named plainly: a known sheet's qualifier before a cell or range written at once", () => {
    [
      "S!A1+ABS(1)",
      "SUM('My S'!A1:A2)",
      "IF(TRUE,1,S!$A$1:A2)",
      "IF(TRUE,1,'My S'!A2)",
      "A1",
      "",
      "INDEX((A1:A2,A3:A4),1,1,2)",
      "IF(RAND()<0,1,#VALUE! +1)",
      "IFERROR((A1,A2),#VALUE!+RAND())",
    ].forEach((text) => assert.equal(namesSheetsPlainly(text, isSheet), true, text));
  });

  it("refuses a qualified call or bracket, a spaced qualifier, a 3-D span, a range across sheets or to a computed end, a union and an error literal beside a sheet", () => {
    [
      "'S'!RAND()",
      "1+S!ABS(1)",
      "IF(TRUE,1,S! A1)",
      "IF(TRUE,1,S!(A1))",
      "IF(TRUE,1,S!1)",
      "SUM(S:S!A1)",
      "IF(TRUE,1,S!A1:S!A2)",
      "IF(TRUE,1,S!A1:'My S'!A2)",
      "IF(TRUE,1,S!A1:IF(TRUE,S!A2,A1))",
      "IF(TRUE,1,S!A1:CHOOSE(1,A2,A1))",
      "IFERROR((S!A1,S!A2),1)",
      "S!A1+#VALUE!",
      "S!A1+#NAME?",
      "IF(TRUE,1,Nope!A1)",
      '"S! ABS("&S!A1',
      'IF(TRUE,1,S!A1+LEN("!"))',
      "IF(TRUE,1,S!LOG10 (RAND()))",
      "IF(TRUE,1,S!A1あ)",
      "IF(TRUE,1,シート!A1)",
    ].forEach((text) => assert.equal(namesSheetsPlainly(text, isSheet), false, text));
  });
});

// The formula's own sheet T and the sheet S hold the same values in A1:A2.
const CELLS = [[{ v: 1 }], [{ v: 2 }]];

/** What each formula answers, written on T below A1:A2 beside a sheet S. */
function answers(formulas: readonly string[]): CellValue[] {
  const data = [...CELLS, ...formulas.map((formula) => [{ v: formula }])];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "T", data },
    { name: "S", data: CELLS },
  ]);
  assert.ok(sheet, "the sheet is calculated");
  return formulas.map((_, at) => cellAt(sheet.data, CELLS.length + at, 0));
}

/** How often RAND is called while `formula` is calculated on T. */
function randCallsOf(formula: string): number {
  const definition = functionRegistry.get("RAND");
  assert.ok(definition);
  const calls = { count: 0 };
  functionRegistry.register({ ...definition, handler: (args, context) => ((calls.count += 1), definition.handler(args, context)) });
  try {
    answers([formula]);
  } finally {
    functionRegistry.register(definition);
  }
  return calls.count;
}

// Calculations around a cell `@`, and range readers around a calculation `#`.
const CALCULATIONS = ["IF(TRUE,1,@)", "IF(TRUE,1,@+ABS(1))", "@+0", "SUM(@)", "IF(TRUE,1/0,@+ABS(1))", "IF(FALSE,@,NA())", "IFERROR(@*1,2)", '@&""'];
const READERS = ["COUNTIF(#,1)", "SUMIF(#,1)", "AVERAGEIF(#,1)", "COUNTIFS(#,1)", "SUMIFS(A1:A2,#,1)", "COUNTBLANK(#)", "VLOOKUP(1,#,1,FALSE)", "MATCH(1,#,0)"];
const SHEET_CELLS: readonly (readonly [string, string])[] = [
  ["S!A1", "A1"],
  ["'S'!A2", "A2"],
];

/** A generated reader over a calculation naming S, and the same naming the formula's own sheet. */
function generatedPair(random: Random): [string, string] {
  const [named, own] = pick(random, SHEET_CELLS);
  const formula = `=${pick(random, READERS).replace("#", pick(random, CALCULATIONS))}`;
  return [formula.replaceAll("@", named), formula.replaceAll("@", own)];
}

describe("the issue's formulas", () => {
  it("answer as the calculation naming the formula's own sheet does", () => {
    assert.deepEqual(answers(["=COUNTIF(IF(TRUE,1,S!A1+ABS(1)),1)", "=COUNTIF(IF(TRUE,1,S!A1),1)", "=SUMIF(IF(TRUE,1,S!A1+ABS(1)),1)"]), [0, 0, 0]);
    assert.deepEqual(answers(["=COUNTIF(IF(TRUE,1/0,S!A1+RAND()),1)", "=COUNTIF(IF(TRUE,1/0,S!A1+ABS(1)),1)"]), ["#DIV/0!", "#DIV/0!"]);
  });

  it("still answer #REF! where the sheet named is missing", () => {
    assert.deepEqual(answers(["=COUNTIF(IF(TRUE,1,Nope!A1),1)", "=COUNTIF(Nope!A1,1)"]), ["#REF!", "#REF!"]);
  });

  it("answer #REF! as on main where a sheet is not named plainly, drawing nothing", () => {
    const formulas = [
      "=COUNTIF(IF(RAND()<0,1,S!A1+S!A1:T!A2),1)",
      "=COUNTIF(IF(TRUE,1,S!A1+(T:S!A1)),1)",
      "=COUNTIF(IF(RAND()<0,1,S!A1:IF(TRUE,T!A2,A1)),1)",
      "=COUNTIF(IF(TRUE,1,S!A1:CHOOSE(1,T!A2,A1)),1)",
      "=COUNTIF(IF(RAND()<0,1,S!(A1)),1)",
      "=COUNTIF(IF(RAND()<0,1,S!1),1)",
      "=COUNTIF(IF(TRUE,1,#NUM!),1)",
      '=COUNTIF(IF(TRUE,1,"!"),1)',
      "=COUNTIF(IF(TRUE,1,S!A1:T!A2),1)",
      "=COUNTIF(IF(TRUE,1,S!A1:Nope!A2),1)",
      "=COUNTIF(IF(TRUE,1,S:T!A1),1)",
      "=COUNTIF(IFERROR((S!A1,T!A2),1/0+RAND()),1)",
      "=COUNTIF(IF(RAND()<0,1,S! A1),1)",
      '=COUNTIF(IF(TRUE,1,S!A1+LEN("!")),1)',
      '=SUMIFS(A1:A2,IF(TRUE,1,S!A1+LEN("!")+RAND()*0),1)',
      "=SUMIFS(A1:A2,IF(TRUE,1,S!LOG10 (RAND())),1)",
      "=COUNTIF(IF(TRUE,1,S!A1あ),1)",
    ];
    assert.deepEqual(
      answers(formulas),
      formulas.map(() => "#REF!"),
    );
    formulas.forEach((formula) => assert.equal(randCallsOf(formula), 0, formula));
  });
});

describe("a one-sheet span beside a qualifier", () => {
  it("answers as the calculation naming the formula's own sheet does", () => {
    const [named, own] = answers(["=COUNTIF(IF(TRUE,1,S!A1+SUM(T:T!A1)),1)", "=COUNTIF(IF(TRUE,1,A1+SUM(T:T!A1)),1)"]);
    assert.deepEqual(named, own);
  });
});

describe(`a generated range reader over a calculation naming another sheet (seed ${baseSeed})`, () => {
  it("answers as the calculation naming the formula's own sheet does", () => {
    const random = seededRandom(baseSeed);
    const pairs = Array.from({ length: SAMPLES }, () => generatedPair(random));
    const values = answers(pairs.flat());
    pairs.forEach(([named, own], at) => assert.deepEqual(values[2 * at], values[2 * at + 1], `${named} answers as ${own}`));
  });
});
