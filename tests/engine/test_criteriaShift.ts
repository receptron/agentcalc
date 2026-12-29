// A computed Database criterion moved to a later record (#938): a sheet name is never moved, however
// much it looks like a cell (`Q1!`, `'Data A1'!`), and the cells around it still are.
// Rerun the generated checks with CRITERIA_SHIFT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { shiftRelativeRows } from "../../src/engine/functions/criteriaShift.ts";
import { cellAt } from "./cellAccess.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const shiftedOne = (formula: string, sheetPrefix = ""): string => shiftRelativeRows(formula, 1, sheetPrefix);

describe("shiftRelativeRows keeps sheet names", () => {
  it("a bare sheet name that looks like a cell", () => {
    assert.equal(shiftedOne("Q1!$A$1>0"), "Q1!$A$1>0");
    assert.equal(shiftedOne("Q1!A1>0"), "Q1!A2>0");
    assert.equal(shiftedOne("A1!B2+R1C1!C3+XFD1048576!D4"), "A1!B3+R1C1!C4+XFD1048576!D5");
    assert.equal(shiftedOne("Q1!A1>0", "Data!"), "Q1!A2>0");
  });

  it("a 3-D span the engine reads, its ends bare or quoted, and a book's sheet", () => {
    assert.equal(shiftedOne("SUM(Jan:Mar!B2)"), "SUM(Jan:Mar!B3)");
    assert.equal(shiftedOne("SUM('Data A1':End!B2)", "Data!"), "SUM('Data A1':End!B3)");
    assert.equal(shiftedOne("SUM(Jan:'End A1'!B2)", "Data!"), "SUM(Jan:'End A1'!B3)");
    assert.equal(shiftedOne("SUM('A1' : End!$A$1)+B2"), "SUM('A1' : End!$A$1)+B3");
    assert.equal(shiftedOne("SUM('A1':End!A:A)+SUM('A1':End!$1:$2)+B2"), "SUM('A1':End!A:A)+SUM('A1':End!$1:$2)+B3");
    assert.equal(shiftedOne("SUM('A1':End!A : A)+SUM('A1':End!1 : 2)", "Data!"), "SUM('A1':End!A : A)+SUM('A1':End!1 : 2)");
    assert.equal(shiftedOne("[Book1]Q1!B2"), "[Book1]Q1!B3");
  });

  it("a range whose ends each name the sheet, or a chain of ranges, is cells, not a 3-D span", () => {
    assert.equal(shiftedOne("SUM(Plain!A1:Plain!A1)"), "SUM(Plain!A2:Plain!A2)");
    assert.equal(shiftedOne("Q1!B2:Q1!B3", "Data!"), "Q1!B3:Q1!B4");
    assert.equal(shiftedOne("A1:B1:Plain!C1"), "A2:B2:Plain!C2");
    assert.equal(shiftedOne("SUM(C2:Data!C2)", "Data!"), "SUM(Data!C3:Data!C3)");
  });

  it("a span start spelled as a cell, which the engine reads as a cell", () => {
    assert.equal(shiftedOne("SUM(Q1:Q3!B2)"), "SUM(Q2:Q3!B3)");
  });

  it("a pair before `!` the engine reads as no span: an end spelled as a cell, or no area after it", () => {
    assert.equal(shiftedOne("'A1':Q1!C3"), "'A2':Q1!C4");
    assert.equal(shiftedOne("SUM(A1.foo:End!foo)", "Data!"), "SUM(Data!A2.foo:End!foo)");
    assert.equal(shiftedOne("'A1':End!foo"), "'A2':End!foo");
  });

  it("a name before `!=`, the engine's not-equal", () => {
    assert.equal(shiftedOne("C2!=100", "Data!"), "Data!C3!=100");
    assert.equal(shiftedOne("Q1!=A1"), "Q2!=A2");
  });

  it("a quoted sheet name, with an apostrophe written twice or a quote inside", () => {
    assert.equal(shiftedOne("'Data A1'!$A$1>0"), "'Data A1'!$A$1>0");
    assert.equal(shiftedOne("'It''s A1'!A1", "Data!"), "'It''s A1'!A2");
    assert.equal(shiftedOne("'A1''B2'!C3"), "'A1''B2'!C4");
    assert.equal(shiftedOne("😀😀'Data A1'!A1"), "😀😀'Data A1'!A2");
    assert.equal(shiftedOne(`'Data A1'!A1&"😀😀"`), `'Data A1'!A2&"😀😀"`);
    assert.equal(shiftedOne('\uD800"A1"+B2', "Data!"), '\uD800"A1"+Data!B3');
    assert.equal(shiftedOne("\uD800Q1!B2+\uD800'Data A1'!C2"), "\uD800Q1!B3+\uD800'Data A1'!C3");
    assert.equal(shiftedOne("'A1'!B2+'Q1:Q3'!C3"), "'A1'!B3+'Q1:Q3'!C4");
    assert.equal(shiftedOne(`'a"b A1'!B2+C3`), `'a"b A1'!B3+C4`);
  });
});

describe("shiftRelativeRows still moves cells", () => {
  it("a cell named like a sheet, but with no `!` after it", () => {
    assert.equal(shiftedOne("Q1>0"), "Q2>0");
    assert.equal(shiftedOne("Q1:Q3", "Data!"), "Data!Q2:Q4");
    assert.equal(shiftedOne("XFD1+$A2+A$3"), "XFD2+$A3+A$3");
  });

  it("past an apostrophe inside text, and next to a sheet's cells", () => {
    assert.equal(shiftedOne(`"it's"&A1`, "Data!"), `"it's"&Data!A2`);
    assert.equal(shiftedOne("'My Sheet'!A1+B2", "Data!"), "'My Sheet'!A2+Data!B3");
  });

  it("past a table column's escaped apostrophe, and an apostrophe that quotes no sheet", () => {
    assert.equal(shiftedOne("SUM(T[Q'#1])+C2", "Data!"), "SUM(T[Q'#1])+Data!C3");
    assert.equal(shiftedOne("T[Q'#1]+'Data A1'!C2"), "T[Q'#1]+'Data A1'!C3");
    assert.equal(shiftedOne("A1&'B2"), "A2&'B3");
    assert.equal(shiftedOne(`SUM(T[Q'#1])+C2+LEN("'!")+D2`, "Data!"), `SUM(T[Q'#1])+Data!C3+LEN("'!")+Data!D3`);
    assert.equal(shiftedOne("T[A1!]"), "T[A2!]");
    assert.equal(shiftedOne(`T["A1"]+B2`, "Data!"), `T["A1"]+Data!B3`);
    assert.equal(shiftedOne("[+T[A1!]+C2", "Data!"), "[+T[Data!A2!]+Data!C3");
    assert.equal(shiftedOne(`[+T[Q'#1]+C2+LEN("'!")+D2`, "Data!"), `[+T[Q'#1]+Data!C3+LEN("'!")+Data!D3`);
    assert.equal(shiftedOne(`'abc "A1" B2`), `'abc "A1" B3`);
  });
});

const COLUMNS = ["A", "Q", "R", "AB", "XFD"] as const;
const LAST_ROW = 20;
const SHEETS = [
  "Q1",
  "A1",
  "R1C1",
  "XFD1048576",
  "Data",
  "Jan:Mar",
  "'Data A1':End",
  "Jan:'End A1'",
  "'Data A1' : End",
  "'Data A1'",
  "'It''s A1'",
  "'A1'",
  "'Q1:Q3'",
] as const;
// A range's ends name one sheet each: a 3-D span after a range's `:` is not one the engine reads.
const ONE_SHEET = SHEETS.filter((sheet) => !sheet.replace(/'[^']*'/g, "").includes(":"));
const TEXTS = ['"A1"', '"Q1!A1"', `"it's A1"`, "T[Q'#1]"] as const;
const JOINS = ["+", ">", "&", ",", " "] as const;
const MOST_PARTS = 5;
const MOST_ROWS = 4;

/** A piece of a criterion as written, and as it reads moved down `rows` rows. A table column is written among the texts, as it holds no cell. */
interface Part {
  written: string;
  moved: (rows: number) => string;
}

function cellPart(random: Random): Part {
  const [column, columnAnchor, rowAnchor] = [pick(random, COLUMNS), pick(random, ["", "$"]), pick(random, ["", "$"])];
  const row = 1 + Math.floor(random() * LAST_ROW);
  const at = (rows: number): string => `${columnAnchor}${column}${rowAnchor}${rowAnchor === "$" ? row : row + rows}`;
  return { written: at(0), moved: at };
}

function sheetCellPart(random: Random, sheets: readonly string[] = SHEETS): Part {
  const [sheet, cell] = [pick(random, sheets), cellPart(random)];
  return { written: `${sheet}!${cell.written}`, moved: (rows) => `${sheet}!${cell.moved(rows)}` };
}

function qualifiedRangePart(random: Random): Part {
  const [first, last] = [sheetCellPart(random, ONE_SHEET), sheetCellPart(random, ONE_SHEET)];
  return { written: `${first.written}:${last.written}`, moved: (rows) => `${first.moved(rows)}:${last.moved(rows)}` };
}

function endQualifiedRangePart(random: Random): Part {
  const [first, last] = [cellPart(random), sheetCellPart(random, ONE_SHEET)];
  return { written: `${first.written}:${last.written}`, moved: (rows) => `${first.moved(rows)}:${last.moved(rows)}` };
}

function rangePart(random: Random): Part {
  const [first, last] = [cellPart(random), cellPart(random)];
  return { written: `${first.written}:${last.written}`, moved: (rows) => `${first.moved(rows)}:${last.moved(rows)}` };
}

function textPart(random: Random): Part {
  const text = pick(random, TEXTS);
  return { written: text, moved: () => text };
}

const partOf = (random: Random): Part => pick(random, [cellPart, sheetCellPart, rangePart, qualifiedRangePart, endQualifiedRangePart, textPart])(random);

describe("shiftRelativeRows over generated criteria", () => {
  const seed = Number(process.env["CRITERIA_SHIFT_SEED"] ?? Date.now() % 1_000_000);
  const TRIALS = 500;

  it(`moves each cell's relative row and nothing else (seed ${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const parts = Array.from({ length: 1 + Math.floor(random() * MOST_PARTS) }, () => partOf(random));
      const [join, rows] = [pick(random, JOINS), 1 + Math.floor(random() * MOST_ROWS)];
      const formula = parts.map((part) => part.written).join(join);
      const expected = parts.map((part) => part.moved(rows)).join(join);
      assert.equal(shiftRelativeRows(formula, rows, ""), expected, `seed ${seed}: ${formula}`);
    });
  });
});

describe("a computed Database criterion naming a sheet that looks like a cell", () => {
  const rows = [
    ["Tree", "Height", "Profit", "", "Above"],
    ["Apple", 18, 105],
    ["Pear", 12, 96],
    ["Cherry", 13, 105],
    ["Applesauce", 14, 75],
  ];
  const dsumWith = (sheetName: string, criterion: string): unknown => {
    const data = rows.map((row, index) => (index === 1 ? [...row, "", criterion] : row).map((v) => ({ v })));
    const [, , out] = new SpreadsheetEngine().calculateWorkbook([
      { name: "Data", data },
      { name: sheetName, data: [[{ v: 100 }]] },
      { name: "Out", data: [[{ v: '=DSUM(Data!A1:C5,"Profit",Data!E1:E2)' }]] },
    ]);
    return cellAt(out?.data ?? [], 0, 0);
  };

  it("reads that sheet for every record", () => {
    assert.equal(dsumWith("Q1", "=C2>Q1!$A$1"), 210);
    assert.equal(dsumWith("Data A1", "=C2>'Data A1'!$A$1"), 210);
    assert.equal(dsumWith("Plain", "=C2>Plain!$A$1"), 210);
  });
});
