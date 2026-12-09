// A range whose two ends both name the sheet (`Data!A1:Data!A3`) is that sheet's range, as in Excel (#503).
// Rerun the generated check with SHEET_ENDS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withSheetNamedOnceAtEnds } from "../../src/engine/sheetRangeEnds.ts";
import { referencedAreas } from "../../src/core/errorOrigins.ts";
import { formulaParts } from "../../src/core/formulaParts.ts";
import { explainCells } from "../../src/core/explainCells.ts";
import { dependentCells } from "../../src/core/dependentCells.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { type Written } from "./writtenSheets.ts";
import type { SpreadsheetSheet } from "../../src/core/types.ts";
import type { SheetData } from "../../src/engine/types.ts";

/** A sheet named `name` holding `rows` as written, as both the engine and the agent-facing readers take it. */
const sheetOf = (name: string, rows: readonly (readonly Written[])[]): SheetData & SpreadsheetSheet => ({
  name,
  data: rows.map((row) => row.map((v) => ({ v }))),
});

const DATA_ROWS: Written[][] = [
  [1, 10],
  [2, 20],
  [3, 30],
];
const BOOK = [sheetOf("Data", DATA_ROWS), sheetOf("My Sheet", DATA_ROWS), sheetOf("Other", [[100], [200]])];

/** The column of values `formula`, written in A1 of a sheet beside the book, answers (a spill reads down). */
function answers(formula: string): CellValue[] {
  const [, , , own] = new SpreadsheetEngine().calculateWorkbook([...BOOK, sheetOf("S", [[formula]])]);
  return (own?.data ?? []).map((row) => row[0] ?? "");
}
const answer = (formula: string): CellValue => answers(formula)[0] ?? "";

describe("withSheetNamedOnceAtEnds", () => {
  it("writes the sheet once where both ends name it, bare, quoted, anchored or in another case", () => {
    assert.equal(withSheetNamedOnceAtEnds("SUM(Data!A1:Data!A3)"), "SUM(Data!A1:A3)");
    assert.equal(withSheetNamedOnceAtEnds("SUM('My Sheet'!A1:'My Sheet'!B2)"), "SUM('My Sheet'!A1:B2)");
    assert.equal(withSheetNamedOnceAtEnds("Data!$A$1:data!B$2"), "Data!$A$1:B$2");
    assert.equal(withSheetNamedOnceAtEnds("'Data'!A1:Data!A2"), "'Data'!A1:A2");
    assert.equal(withSheetNamedOnceAtEnds("'It''s'!A1:'it''S'!A2"), "'It''s'!A1:A2");
    assert.equal(withSheetNamedOnceAtEnds(`SUM('A"B'!A1:'a"b'!A2)`), `SUM('A"B'!A1:A2)`);
    assert.equal(withSheetNamedOnceAtEnds(`"it's"&Data!A1:Data!A2&"'"`), `"it's"&Data!A1:A2&"'"`);
  });

  it("reads whole columns and rows as it reads cells", () => {
    assert.equal(withSheetNamedOnceAtEnds("SUM(Data!A:Data!B)"), "SUM(Data!A:B)");
    assert.equal(withSheetNamedOnceAtEnds("SUM(Data!1:Data!2)"), "SUM(Data!1:2)");
  });

  it("leaves two ends on two sheets as written: the range-operand classifier answers them", () => {
    assert.equal(withSheetNamedOnceAtEnds("SUM(Data!A1:Other!A2)"), "SUM(Data!A1:Other!A2)");
    assert.equal(withSheetNamedOnceAtEnds("Data!A1:'My Sheet'!A2+1"), "Data!A1:'My Sheet'!A2+1");
  });

  it("leaves alone ends of two kinds, a sheet at one end only, literals and formulas without a sheet", () => {
    ["SUM(Data!A1:Data!B)", "SUM(A1:Data!A2)", "SUM(Data!A1:A2)", '"Data!A1:Data!A2"', "SUM(A1:B2)", "Data!A1&Data!A2", ""].forEach((formula) =>
      assert.equal(withSheetNamedOnceAtEnds(formula), formula, formula),
    );
  });

  it("rewrites every such range in a formula, and nothing inside a longer name or reference", () => {
    assert.equal(withSheetNamedOnceAtEnds("Data!A1:Data!A2+Other!B1:other!B2"), "Data!A1:A2+Other!B1:B2");
    assert.equal(withSheetNamedOnceAtEnds("XData!A1:Data!A2"), "XData!A1:Data!A2");
    assert.equal(withSheetNamedOnceAtEnds("Data!A1:Data!A2B"), "Data!A1:Data!A2B");
  });
});

describe("a range with the sheet at both ends, in a workbook", () => {
  it("is read as the range by SUM, ROWS, INDEX and a spill", () => {
    assert.equal(answer("=SUM(Data!A1:Data!A2)"), 3);
    assert.equal(answer("=ROWS(Data!A1:Data!A3)"), 3);
    assert.equal(answer("=SUM('My Sheet'!A1:'My Sheet'!B3)"), 66);
    assert.equal(answer("=INDEX(data!A1:DATA!B3,3,2)"), 30);
    assert.deepEqual(answers("=Data!A1:Data!A3"), [1, 2, 3]);
  });

  it("reads whole columns and rows of the named sheet", () => {
    assert.equal(answer("=SUM(Data!B:Data!B)"), 60);
    assert.equal(answer("=SUM(Data!2:data!3)"), 55);
  });

  it("is #VALUE! across two sheets, as Excel's range operator answers", () => {
    assert.equal(answer("=SUM(Data!A1:Other!A2)"), "#VALUE!");
  });

  it("meets a reference a choosing call or INDEX answers at one end", () => {
    assert.equal(answer("=SUM(IF(TRUE,Data!A2):data!A3)"), 5);
    assert.equal(answer("=SUM(INDEX(Data!A1:A3,2):DATA!A3)"), 5);
    assert.equal(answer("=SUM(OFFSET(Data!A1,0,0):data!A2)"), 3);
    assert.equal(answer('=SUM(INDIRECT("Data!A2"):DATA!A3)'), 5);
  });

  it("is a sole reference, not a calculation, among the parts an explanation shows", () => {
    assert.deepEqual(formulaParts("=SUM(Data!A1:Data!A2)"), []);
    assert.deepEqual(formulaParts("=SUM(Data!A1:data!A2)/COUNT(Data!A1:Data!A2)"), ["SUM(Data!A1:A2)", "COUNT(Data!A1:A2)"]);
  });

  it("is one area in what a formula reads", () => {
    assert.deepEqual(referencedAreas("=SUM(Data!A1:data!B3)", "S"), [{ sheet: "Data", top: 0, bottom: 2, left: 0, right: 1 }]);
  });
});

const baseSeed = Number(process.env["SHEET_ENDS_SEED"] ?? Date.now() % 1_000_000);
const SHEET_NAMES = ["Data", "My Sheet"];
const GENERATED_RUNS = 60;
const HALF = 0.5;

/** `name` with each letter's case chosen at random, quoted when it holds a space or the coin says so. */
function writtenName(name: string, random: Random): string {
  const cased = [...name].map((letter) => (random() < HALF ? letter.toUpperCase() : letter.toLowerCase())).join("");
  return name.includes(" ") || random() < HALF ? `'${cased}'` : cased;
}

const cellName = (random: Random): string => `${pick(random, ["A", "B", "$A", "$B"])}${pick(random, ["1", "2", "3", "$2"])}`;

describe(`S!X:S!Y answers as S!X:Y (seed ${baseSeed})`, () => {
  it("for generated sheets, cases and ends", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_RUNS }).forEach(() => {
      const name = pick(random, SHEET_NAMES);
      const [first, second, start, end] = [writtenName(name, random), writtenName(name, random), cellName(random), cellName(random)];
      const call = pick(random, ["SUM", "COUNT", "ROWS", "COLUMNS", "MAX"]);
      const both = answer(`=${call}(${first}!${start}:${second}!${end})`);
      const once = answer(`=${call}(${first}!${start}:${end})`);
      assert.equal(both, once, `seed ${baseSeed}: ${call}(${first}!${start}:${second}!${end})`);
    });
  });
});

const READER_CALLS = ["SUM(#)", "ROWS(#)", "#*2", "INDEX(#,1,1)", "IFERROR(SUM(#),0)+COUNT(#)", "SUM(OFFSET(Data!A1,0,0):#)", "SUM(IF(TRUE,#))"];

/** What every reader in the engine and in the replies to an agent makes of `formula` written in S!A1. */
function everyReading(formula: string): unknown {
  const book = [...BOOK, sheetOf("S", [[formula]])];
  // The formula as written is quoted (and cut to a length) in a reply; everything else must agree.
  const shown = (lines: string[]): string[] =>
    lines.map((line) => line.replace(/, from =.*?(?=\. It |\.$)/, ", from <formula>").replaceAll(formula, "<formula>"));
  return {
    grid: new SpreadsheetEngine().calculateWorkbook(book).at(-1)?.data,
    areas: referencedAreas(formula, "S"),
    parts: formulaParts(formula),
    explained: shown(explainCells(book, ["S!A1"])),
    dependents: shown(dependentCells(book, ["Data!A2"])),
  };
}

describe(`every reader reads S!X:S!Y as S!X:Y (seed ${baseSeed})`, () => {
  it("the calculated sheet, the areas read, the parts explained, the explanation and the dependents", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: GENERATED_RUNS }).forEach(() => {
      const name = pick(random, SHEET_NAMES);
      const range = `${writtenName(name, random)}!${cellName(random)}:${writtenName(name, random)}!${cellName(random)}`;
      const call = pick(random, READER_CALLS);
      const both = `=${call.replaceAll("#", range)}`;
      const once = `=${withSheetNamedOnceAtEnds(call.replaceAll("#", range))}`;
      assert.deepEqual(everyReading(both), everyReading(once), `seed ${baseSeed}: ${both}`);
    });
  });
});
