// A sheet name in a reference matches its sheet without case, as in Excel (#485). Rerun the
// generated check with SHEET_CASE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sameSheetName, sheetIndexMatching, sheetNameMatching } from "../../src/engine/sheetNames.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Written = string | number;
const sheet = (name: string, rows: Written[][]): SheetData => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) });
const calculated = (sheets: SheetData[]) => new SpreadsheetEngine().calculateWorkbook(sheets);
const DATA = sheet("Data", [
  [2, "=1/0"],
  [5, "x"],
]);

/** What `formula`, written in A1 of a sheet beside Data, answers. */
const answer = (formula: string, others: SheetData[] = [DATA]): CellValue => calculated([...others, sheet("S", [[formula]])]).at(-1)?.data[0]?.[0] ?? "";

describe("sheetNameMatching", () => {
  it("finds the sheet whatever the case", () => {
    assert.equal(sheetNameMatching(["Data", "Q1 Report"], "data"), "Data");
    assert.equal(sheetNameMatching(["Data", "Q1 Report"], "q1 REPORT"), "Q1 Report");
    assert.equal(sheetNameMatching(["Data"], "Data"), "Data");
    assert.equal(sheetNameMatching(["Straße"], "STRASSE"), null);
    assert.equal(sheetNameMatching(["Ελλάδα"], "ΕΛΛΆΔΑ"), "Ελλάδα");
  });

  it("is null for a name no sheet has, and for an empty list", () => {
    assert.equal(sheetNameMatching(["Data"], "Date"), null);
    assert.equal(sheetNameMatching([], "Data"), null);
    assert.equal(sheetIndexMatching(["Data"], "Other"), -1);
  });

  it("prefers the sheet spelled exactly so, then the first in order, when two differ only in case", () => {
    const names = ["Data", "DATA"];
    assert.equal(sheetNameMatching(names, "DATA"), "DATA");
    assert.equal(sheetNameMatching(names, "Data"), "Data");
    assert.equal(sheetNameMatching(names, "data"), "Data");
    assert.equal(sheetIndexMatching(names, "DATA"), 1);
  });

  it("compares names", () => {
    assert.equal(sameSheetName("Data", "dATA"), true);
    assert.equal(sameSheetName("Data", "Data2"), false);
  });
});

describe("a reference whose sheet name is written in another case", () => {
  it("reaches the sheet, as a cell, a range, a quoted name and through INDIRECT", () => {
    assert.equal(answer("=data!A1"), 2);
    assert.equal(answer("=DATA!A2*2"), 10);
    assert.equal(answer("=SUM(data!A1:A2)"), 7);
    assert.equal(answer("='dAtA'!A1"), 2);
    assert.equal(answer('=INDIRECT("data!A2")'), 5);
    assert.equal(answer("=SUM(OFFSET(data!A1,0,0,2,1))"), 7);
    assert.equal(answer("=SUM(data!A:A)"), 7);
    assert.equal(answer("=data!B1"), "#DIV/0!");
    assert.equal(answer("=ISBLANK(data!C1)"), true);
  });

  it("reads the other sheet as written: a formula cell is never blank, and a SUBTOTAL there is skipped", () => {
    const written = sheet("Data", [[1, '=""'], ["=SUBTOTAL(9,A1)"]]);
    assert.equal(answer("=ISBLANK(data!B1)", [written]), false);
    assert.equal(answer("=SUBTOTAL(9,data!A1:A2)", [written]), 1);
  });

  it("is #REF! for a name no sheet has, in any case", () => {
    assert.equal(answer("=date!A1"), "#REF!");
  });

  it("reaches the sheet spelled exactly so when two differ only in case", () => {
    const both = [sheet("Data", [[1]]), sheet("DATA", [[2]])];
    assert.equal(answer("=Data!A1", both), 1);
    assert.equal(answer("=DATA!A1", both), 2);
    assert.equal(answer("=data!A1", both), 1);
  });

  it("is still seen by SUBTOTAL as its own and another SUBTOTAL's cell", () => {
    const [own] = calculated([sheet("Sums", [[1], ["=SUBTOTAL(9,A1)"], ["=SUBTOTAL(9,sums!A1:A2)"]])]);
    assert.deepEqual(
      own?.data.map((row) => row[0]),
      [1, 1, 1],
    );
  });

  it("is seen by SUBTOTAL and AGGREGATE as naming their own cell, a circular reference", () => {
    ["Sums", "sums"].forEach((name) => {
      const [own] = calculated([sheet("Sums", [[1], [`=SUBTOTAL(9,${name}!A1:A2)`], [`=AGGREGATE(9,0,${name}!A1:A3)`]])]);
      assert.deepEqual(
        own?.data.map((row) => row[0]),
        [1, "#REF!", "#REF!"],
        name,
      );
    });
  });

  it("shows a date it reads from the other sheet as a date", () => {
    const dates = { name: "Data", data: [[{ v: "2025-03-04" }], [{ v: 45000, f: "yyyy-mm-dd" }]] };
    ["Data", "data"].forEach((name) => {
      const read = calculated([dates, sheet("S", [[`=${name}!A1`, `=${name}!A2`, `=${name}!A1+1`]])])[1];
      assert.deepEqual(read?.data[0], ["03/04/2025", "03/15/2023", "03/05/2025"], name);
    });
  });

  it("closes a circular reference the loop detection finds", () => {
    const [first, second] = calculated([sheet("A", [["=b!A1+1"]]), sheet("B", [["=a!A1+1"]])]);
    assert.equal(first?.data[0]?.[0], "#REF!");
    assert.equal(second?.data[0]?.[0], "#REF!");
    assert.deepEqual(first?.circularLoops, [
      [
        { sheet: "A", row: 0, col: 0 },
        { sheet: "B", row: 0, col: 0 },
      ],
    ]);
  });
});

// Workbooks whose formulas read other sheets by name, calculated with the names written as the
// sheets spell them and again with each name in a case chosen at random: every value is the same.
const baseSeed = Number(process.env.SHEET_CASE_SEED ?? Date.now() % 1_000_000);
const NAMES = ["Data", "Sales Q1", "Ölbild", "Totals"];
const quoted = (name: string): string => (name.includes(" ") ? `'${name}'` : name);
const recased = (random: Random, name: string): string =>
  [...name].map((character) => (random() < 0.5 ? character.toUpperCase() : character.toLowerCase())).join("");

/** A formula reading `target`, its sheet name written by `spell`. */
function readingFormula(random: Random, target: string, spell: (name: string) => string): string {
  const name = quoted(spell(target));
  const forms = [`=${name}!A1+1`, `=SUM(${name}!A1:B2)`, `=COUNT(${name}!A:A)`, `=INDIRECT("${name}!B1")&"!"`, `=IFERROR(${name}!B2,0)*2`];
  return pick(random, forms);
}

function workbook(seed: number, spell: (random: Random) => (name: string) => string): SheetData[] {
  const random = seededRandom(seed);
  const respell = seededRandom(seed + 1);
  const names = NAMES.slice(0, 2 + Math.floor(random() * (NAMES.length - 1)));
  return names.map((name, index) => {
    const values: Written[] = [Math.floor(random() * 9), pick(random, [3, "t", "=1/0"])];
    const formulas = index === 0 ? [] : [readingFormula(random, pick(random, names.slice(0, index)), spell(respell))];
    return sheet(name, [values, [...formulas, 4]]);
  });
}

describe(`a reference reaches the same values whatever case its sheet name is written in (seed ${baseSeed})`, () => {
  it("for generated workbooks", () => {
    Array.from({ length: 150 }, (_, offset) => baseSeed + offset * 2).forEach((seed) => {
      const exact = workbook(seed, () => (name) => name);
      const variant = workbook(seed, (random) => (name) => recased(random, name));
      const values = (sheets: SheetData[]) => calculated(sheets).map((each) => each.data);
      assert.deepEqual(values(variant), values(exact), `seed ${seed}: ${JSON.stringify(variant)}`);
    });
  });
});
