// A formula's references moved as Excel moves them when rows or columns of one sheet are inserted
// or deleted (https://support.microsoft.com/en-us/office/insert-or-delete-rows-and-columns-6f40e6e4-85af-45e0-b39d-65dd504a3246).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withReferencesOffset, withReferencesShifted, type SheetAxisChange } from "../../src/engine/referenceShift.ts";

const SHEETS = ["Data", "Summary", "My data", "Jan", "Mar"];
const onData = { sheet: "Data", sheetNames: SHEETS };
const onSummary = { sheet: "Summary", sheetNames: SHEETS };

const rows = (kind: SheetAxisChange["kind"], at: number, count = 1, sheet = "Data"): SheetAxisChange => ({ sheet, axis: "row", kind, at, count });
const columns = (kind: SheetAxisChange["kind"], at: number, count = 1, sheet = "Data"): SheetAxisChange => ({ sheet, axis: "column", kind, at, count });

type Case = [formula: string, change: SheetAxisChange, expected: string];

const check = (home: typeof onData, cases: Case[]): void =>
  cases.forEach(([formula, change, expected]) => assert.equal(withReferencesShifted(formula, home, change), expected, `${formula} ${JSON.stringify(change)}`));

describe("withReferencesShifted, rows inserted", () => {
  it("moves cells at or below the inserted rows, relative and absolute alike", () => {
    check(onData, [
      ["=A5", rows("insert", 5), "=A6"],
      ["=A5", rows("insert", 6), "=A5"],
      ["=$A$5+A$5+$A5", rows("insert", 2, 3), "=$A$8+A$8+$A8"],
      ["=a5", rows("insert", 1), "=A6"],
    ]);
  });

  it("grows a range when rows go inside it and moves it when they go at its top", () => {
    check(onData, [
      ["=SUM(B2:B10)", rows("insert", 5), "=SUM(B2:B11)"],
      ["=SUM(B2:B10)", rows("insert", 2), "=SUM(B3:B11)"],
      ["=SUM(B2:B10)", rows("insert", 11), "=SUM(B2:B10)"],
      ["=SUM(B2 : B10)", rows("insert", 5), "=SUM(B2 : B11)"],
      ["=SUM(B3 : B6)", rows("delete", 2, 2), "=SUM(B2 : B4)"],
      ["=A2:5", rows("insert", 1), "=A3:5"],
      ["=SUM(B10:B2)", rows("insert", 5), "=SUM(B11:B2)"],
    ]);
  });

  it("moves whole rows and leaves whole columns", () => {
    check(onData, [
      ["=SUM(3:5)", rows("insert", 4, 2), "=SUM(3:7)"],
      ["=SUM($3:$5)", rows("insert", 1), "=SUM($4:$6)"],
      ["=SUM(A:C)", rows("insert", 1), "=SUM(A:C)"],
    ]);
  });

  it("moves a cell or range end pushed to the grid's edge: a cell past it is #REF!, a range end stays at the last row", () => {
    check(onData, [
      ["=A1048576", rows("insert", 1), "=#REF!"],
      ["=SUM(A5:A1048576)", rows("insert", 1), "=SUM(A6:A1048576)"],
    ]);
  });
});

describe("withReferencesShifted, rows deleted", () => {
  it("moves cells below the deleted rows up and makes a deleted cell #REF!", () => {
    check(onData, [
      ["=A7", rows("delete", 2, 3), "=A4"],
      ["=A3", rows("delete", 2, 3), "=#REF!"],
      ["=A1", rows("delete", 2, 3), "=A1"],
      ["=A3+1", rows("delete", 3), "=#REF!+1"],
    ]);
  });

  it("shrinks a range losing some rows and makes one losing all #REF!", () => {
    check(onData, [
      ["=SUM(B2:B10)", rows("delete", 4, 2), "=SUM(B2:B8)"],
      ["=SUM(B2:B10)", rows("delete", 1, 3), "=SUM(B1:B7)"],
      ["=SUM(B2:B10)", rows("delete", 9, 5), "=SUM(B2:B8)"],
      ["=SUM(B2:B4)", rows("delete", 2, 3), "=SUM(#REF!)"],
      ["=SUM(2:4)", rows("delete", 1, 5), "=SUM(#REF!)"],
    ]);
  });
});

describe("withReferencesShifted, columns", () => {
  it("moves cells and whole columns right of inserted columns and leaves rows", () => {
    check(onData, [
      ["=C1", columns("insert", 2), "=D1"],
      ["=$C$1", columns("insert", 3, 2), "=$E$1"],
      ["=SUM(A1:C1)", columns("insert", 2), "=SUM(A1:D1)"],
      ["=SUM(B:B)", columns("insert", 1), "=SUM(C:C)"],
      ["=SUM(1:1)", columns("insert", 1), "=SUM(1:1)"],
      ["=Z1", columns("insert", 26), "=AA1"],
    ]);
  });

  it("moves cells left of deleted columns and makes deleted ones #REF!", () => {
    check(onData, [
      ["=D1", columns("delete", 2, 2), "=B1"],
      ["=B1", columns("delete", 2, 2), "=#REF!"],
      ["=SUM(A1:E1)", columns("delete", 2, 2), "=SUM(A1:C1)"],
      ["=SUM(B:C)", columns("delete", 2, 2), "=SUM(#REF!)"],
      ["=XFD1", columns("insert", 1), "=#REF!"],
    ]);
  });
});

describe("withReferencesShifted, sheets", () => {
  it("moves references to the changed sheet from another sheet, by any spelling of its name", () => {
    check(onSummary, [
      ["=Data!A5", rows("insert", 1), "=Data!A6"],
      ["=data!A5", rows("insert", 1), "=data!A6"],
      ["='Data'!A5", rows("insert", 1), "='Data'!A6"],
      ["=SUM(Data!A1:A5)", rows("insert", 3), "=SUM(Data!A1:A6)"],
      ["=SUM(Data!A1:Data!A5)", rows("insert", 3), "=SUM(Data!A1:Data!A6)"],
      ["=A5", rows("insert", 1), "=A5"],
      ["='My data'!B2", rows("insert", 1, 1, "My data"), "='My data'!B3"],
    ]);
    check(onData, [
      ["=Data!A5+A5", rows("insert", 1), "=Data!A6+A6"],
      ["=SUM(Data:Mar!A5)+SUM('Data:Mar'!A5)", rows("insert", 1), "=SUM(Data:Mar!A5)+SUM('Data:Mar'!A5)"],
    ]);
    check({ sheet: "It's", sheetNames: [...SHEETS, "It's"] }, [["='It''s'!A5+A5", rows("insert", 1, 1, "It's"), "='It''s'!A6+A6"]]);
  });

  it("leaves references to other sheets, a missing sheet and 3-D spans", () => {
    check(onData, [
      ["=Summary!A5+A5", rows("insert", 1), "=Summary!A5+A6"],
      ["=Nowhere!A5", rows("insert", 1), "=Nowhere!A5"],
      ["=SUM(Jan:Mar!A5)", rows("insert", 1, 1, "Jan"), "=SUM(Jan:Mar!A5)"],
      ["=SUM('Jan:Mar'!A5)", rows("insert", 1, 1, "Jan"), "=SUM('Jan:Mar'!A5)"],
      ["=SUM(Jan : Mar!A5)", rows("insert", 1, 1, "Jan"), "=SUM(Jan : Mar!A5)"],
      ["=SUM(Jan:Mar!A5:B6)", rows("insert", 1, 1, "Mar"), "=SUM(Jan:Mar!A5:B6)"],
      ["=SUM(Data!A1:Mar!A3)", rows("insert", 2), "=SUM(Data!A1:Mar!A3)"],
      ["=SUM(Mar!A1:Data!A3)", rows("insert", 2), "=SUM(Mar!A1:Data!A3)"],
      ["=SUM(A1:Mar!A3)", rows("insert", 2, 1, "Mar"), "=SUM(A1:Mar!A3)"],
      ["=SUM(A5:Data!A6)", rows("insert", 3), "=SUM(A6:Data!A7)"],
      ["=SUM(Data!A1:data!A3)", rows("insert", 2), "=SUM(Data!A1:data!A4)"],
    ]);
  });

  it("keeps the sheet prefix on a deleted reference, as Excel writes it", () => {
    check(onSummary, [
      ["=Data!A3", rows("delete", 3), "=Data!#REF!"],
      ["=SUM('Data'!A3:B3)", rows("delete", 3), "=SUM('Data'!#REF!)"],
    ]);
  });
});

describe("withReferencesShifted, what is not a reference", () => {
  it("leaves text in quotes, calls named like cells, names and error literals", () => {
    check(onData, [
      ['=INDIRECT("A5")&"B5"', rows("insert", 1), '=INDIRECT("A5")&"B5"'],
      ["=LOG10(A5)", rows("insert", 1), "=LOG10(A6)"],
      ["=Total+A5", rows("insert", 1), "=Total+A6"],
      ["=#REF!+A5", rows("insert", 1), "=#REF!+A6"],
      ["=A5", rows("insert", 9), "=A5"],
      ["=1+2", rows("insert", 1), "=1+2"],
      ["=SUM(Table1[A1])+A5", rows("insert", 1), "=SUM(Table1[A1])+A6"],
      ["=Table1[[#This Row],[B2]]*B2", rows("insert", 1), "=Table1[[#This Row],[B2]]*B3"],
      ["=[1]Data!A5+A5", rows("insert", 1), "=[1]Data!A5+A6"],
      ["=A5+[B2", rows("insert", 1), "=A6+[B2"],
    ]);
  });
});

const offset = (formula: string, down: number, right: number): string => withReferencesOffset(formula, { rows: down, cols: right });

describe("withReferencesOffset", () => {
  it("moves relative parts and keeps absolute ones", () => {
    assert.equal(offset("=A1+$A1+A$1+$A$1", 2, 1), "=B3+$A3+B$1+$A$1");
    assert.equal(offset("=SUM(B2:B4)>AVERAGE($B$2:$B$9)", 1, 0), "=SUM(B3:B5)>AVERAGE($B$2:$B$9)");
    assert.equal(offset("=A3-B4", -2, -1), "=#REF!-A2");
  });
  it("moves whole columns and rows on their own axis only", () => {
    assert.equal(offset("=COUNTIF(A:A,A2)>1", 3, 1), "=COUNTIF(B:B,B5)>1");
    assert.equal(offset("=SUM(2:2)+SUM($3:$3)", 1, 4), "=SUM(3:3)+SUM($3:$3)");
  });
  it("keeps every sheet prefix as written, 3-D spans and spaces included", () => {
    assert.equal(offset("=Data!A2+'My data'!B2", 1, 0), "=Data!A3+'My data'!B3");
    assert.equal(offset("=Jan:Mar!A2>A2", 1, 0), "=Jan:Mar!A3>A3");
    assert.equal(offset("=Jan : Mar!A2>A2", 0, 1), "=Jan : Mar!B2>B2");
    assert.equal(offset("=SUM(A2 : B3)", 1, 0), "=SUM(A3 : B4)");
  });
  it("leaves table columns, quoted text and calls alone, and moves another workbook's cells as Excel copies them", () => {
    assert.equal(offset("=Table1[A1]>A1", 1, 0), "=Table1[A1]>A2");
    assert.equal(offset("=[1]Data!A1+A1", 1, 0), "=[1]Data!A2+A2");
    assert.equal(offset("=[1]Data!$A$1", 1, 0), "=[1]Data!$A$1");
    assert.equal(offset('=A1="B2"&LOG10(A1)', 1, 0), '=A2="B2"&LOG10(A2)');
  });
  it("keeps a reference that does not move exactly as written, and turns one pushed past the grid into #REF!", () => {
    assert.equal(offset("=a1+$b$2", 0, 0), "=a1+$b$2");
    assert.equal(offset("=$b$2+a1", 1, 0), "=$b$2+A2");
    assert.equal(offset("=XFD1+A1048576", 1, 1), "=#REF!+#REF!");
    assert.equal(offset("=Data!A1:B2", -1, 0), "=Data!#REF!");
    assert.equal(offset("=A1:A1048576", 1, 0), "=#REF!");
    assert.equal(offset("=A20000", 1, 0), "=A20001");
  });
  it("moves the one end of a range that is relative", () => {
    assert.equal(offset("=SUM($A$1:A2)", 1, 0), "=SUM($A$1:A3)");
  });
});
