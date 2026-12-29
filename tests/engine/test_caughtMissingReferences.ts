// A missing sheet's cells written in IFERROR's first argument are read on the sheet's shadow, a private sheet whose cell
// there holds the reference written (#870); every other reference is left as written.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { caughtMissingSheetAreas, withCaughtMissingSheetsShadowed, type MissingSheetArea } from "../../src/engine/caughtMissingReferences.ts";
import { missingSheetShadows, shadowCovering, writesShadowMark } from "../../src/engine/missingSheetShadows.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import type { SheetData } from "../../src/engine/types.ts";

const KNOWN = ["S", "Other"];
const isSheet = (name: string): boolean => KNOWN.some((known) => known.toUpperCase() === name.toUpperCase());
const SHADOW = "Shade";
const shadowAll = (): string => SHADOW;
const shadowed = (formula: string): string => withCaughtMissingSheetsShadowed(formula, isSheet, shadowAll);

describe("withCaughtMissingSheetsShadowed", () => {
  it("reads every missing sheet's reference inside IFERROR's first argument on its shadow", () => {
    assert.equal(shadowed("=IFERROR(Missing!A1,1)+RAND()"), "=IFERROR(Shade!A1,1)+RAND()");
    assert.equal(shadowed("=SUM(IFERROR(COUNT(Missing!$A$1:B2),7))"), "=SUM(IFERROR(COUNT(Shade!$A$1:B2),7))");
    assert.equal(shadowed("=iferror('My Missing'!A1 , 1)"), "=iferror(Shade!A1 , 1)");
    assert.equal(shadowed("=IFERROR(Missing!A1:Missing!B2,1)"), "=IFERROR(Shade!A1:Shade!B2,1)");
    assert.equal(shadowed("=IFERROR(Missing!A1 : Missing!B2,1)"), "=IFERROR(Shade!A1 : Shade!B2,1)");
    assert.equal(shadowed("=IFERROR(1,IFERROR(Missing!A1,2))"), "=IFERROR(1,IFERROR(Shade!A1,2))");
    assert.equal(shadowed("=IFERROR(IF({1,2},Missing!A1,3),4)"), "=IFERROR(IF({1,2},Shade!A1,3),4)");
    assert.equal(shadowed("=IFERROR (Missing!A1,1)"), "=IFERROR (Shade!A1,1)");
    assert.equal(shadowed("=IFERROR(COUNT(Q1!A1:B2),7)"), "=IFERROR(COUNT(Shade!A1:B2),7)");
    assert.equal(shadowed("=IFERROR(T[Qty}]+COUNT(Missing!A1),7)"), "=IFERROR(T[Qty}]+COUNT(Shade!A1),7)");
    assert.equal(shadowed("=IFERROR(IFERROR(Missing!A1,Missing!B1),Missing!C1)"), "=IFERROR(IFERROR(Shade!A1,Shade!B1),Missing!C1)");
  });

  it("leaves a reference outside IFERROR's first argument, on a known sheet, or not one sheet's cells as written", () => {
    [
      "=SUM(Missing!A1,IFERROR(1,Missing!A1))",
      "=IFNA(Missing!A1,1)",
      "=IFERROR(Other!A1,1)",
      "=IFERROR(s!A1,1)",
      "=IFERROR(Missing!A:A,1)",
      "=IFERROR(Missing!1:2,1)",
      "=IFERROR(Missing:Other!A1,1)",
      "=IFERROR(Other:Missing!A1,1)",
      "=IFERROR(COUNT(First:Missing!A1),7)",
      "=IFERROR(Missing!A1:Other!B2,1)",
      "=IFERROR(Other!A1:Missing!B2,1)",
      "=IFERROR([1]Missing!A1,1)",
      "=IFERROR('[Book.xlsx]Missing'!A1,1)",
      "=IFERROR(Q1!A1:Q1!B2,1)",
      "=IFERROR(Q1:Missing!A1,1)",
      '=IFERROR("Missing!A1",1)',
      '=IFERROR(INDIRECT("Missing!A1"),1)',
      "=SUM(Missing!A1)",
      "",
      "=",
      "=IFERROR(",
    ].forEach((formula) => assert.equal(shadowed(formula), formula, formula));
    assert.equal(shadowed("=IFERROR(Missing!A1"), "=IFERROR(Shade!A1");
  });

  it("leaves a formula naming IFERROR other than as a call as written, a name there may stand for another function", () => {
    ["=LET(IFERROR,IFNA,IFERROR(Missing!A1,1))", "=LET(f,IFERROR,f(Missing!A1,1))+IFERROR(Missing!A1,1)", "=LAMBDA(IFERROR,IFERROR(Missing!A1,1))(2)"].forEach(
      (formula) => assert.equal(shadowed(formula), formula),
    );
  });

  it("leaves a reference no shadow covers as written", () => {
    assert.equal(
      withCaughtMissingSheetsShadowed("=IFERROR(Missing!A1,1)", isSheet, () => null),
      "=IFERROR(Missing!A1,1)",
    );
  });
});

describe("withCaughtMissingSheetsShadowed over generated formulas", () => {
  it("keeps the formula's tokens but the sheet names it rewrites", () => {
    const parts = ["IFERROR(", "Missing!A1", "Other!B2", ",", ")", "SUM(", "1", "{1,2}", '"x"', "Missing!A1:B2", "+", " "];
    const SEED_STEP = 7919;
    Array.from({ length: 500 }, (_, seed) => {
      const picks = Array.from({ length: 12 }, (_, at) => parts[(seed * SEED_STEP + at * at * 31) % parts.length] ?? "");
      return `=${picks.join("")}`;
    }).forEach((formula) => {
      const after = shadowed(formula);
      assert.equal(after.replaceAll("Shade!", "Missing!"), formula, formula);
      assert.equal(formulaTokens(after).length, formulaTokens(formula).length, formula);
    });
  });
});

describe("caughtMissingSheetAreas", () => {
  it("lists every missing sheet's cells IFERROR's first argument writes", () => {
    const area = (sheet: string, startRow: number, endRow: number, startColumn: number, endColumn: number): MissingSheetArea => ({
      sheet,
      startRow,
      endRow,
      startColumn,
      endColumn,
    });
    assert.deepEqual(caughtMissingSheetAreas("=SUM(Missing!B3,IFERROR('My Missing'!C2:A1,1),Other!A1)+IFERROR(Q1!B1,Missing!A9)", isSheet), [
      area("My Missing", 1, 2, 1, 3),
      area("Q1", 1, 1, 2, 2),
    ]);
  });

  it("lists nothing uncaught, nor for known sheets, spans, whole columns or another workbook", () => {
    ["", "=", "=1+1", "=Missing!A1", "=IFERROR(1,Missing!A1)", "=IFERROR(Other!A1,1)", "=IFERROR(Missing!A:A,1)", "=IFERROR(Missing:Other!A1,1)"]
      .concat(["=IFERROR([1]Missing!A1,1)", "=IFERROR('[B]Missing'!A1,1)", '=IFERROR("Missing!A1",1)', "=LET(f,IFERROR,f(Missing!A1,1))"])
      .forEach((formula) => assert.deepEqual(caughtMissingSheetAreas(formula, isSheet), [], formula));
  });
});

describe("missingSheetShadows", () => {
  it("builds one shadow per missing sheet, its cells holding their own reference", () => {
    const shadows = missingSheetShadows([
      {
        name: "S",
        data: [[{ v: "=IFERROR(Missing!B2,1)" }, { v: "=IFERROR(missing!A1,1)+Missing!C3" }]],
        names: [{ name: "N", refersTo: "=IFERROR('My Missing'!A1,1)" }],
      },
      { name: "Other", data: [[{ v: "=S!A1" }, "text", 5]] },
    ]);
    assert.deepEqual(
      shadows.map((shadow) => [writesShadowMark(shadow.name), shadow.data]),
      [
        [true, [[{ v: "=Missing!A1" }], [null, { v: "=Missing!B2" }]]],
        [true, [[{ v: "='My Missing'!A1" }]]],
      ],
    );
    assert.equal(shadowCovering(shadows, { sheet: "MISSING", startRow: 2, endRow: 2, startColumn: 2, endColumn: 2 }), shadows[0]?.name);
    assert.equal(shadowCovering(shadows, { sheet: "Missing", startRow: 1, endRow: 2, startColumn: 1, endColumn: 2 }), null);
    assert.equal(shadowCovering(shadows, { sheet: "Elsewhere", startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }), null);
  });

  it("builds none for a workbook catching no missing sheet, one reaching too far to build, or one writing the shadows' mark", () => {
    const one = (data: SheetData["data"]) => missingSheetShadows([{ name: "S", data }]);
    assert.deepEqual(
      missingSheetShadows([
        { name: "S", data: [[{ v: "=IFERROR(Other!A1,1)" }, { v: "=Missing!A1" }, 1, null]] },
        { name: "Other", data: [] },
      ]),
      [],
    );
    assert.deepEqual(one([[{ v: "=IFERROR(SUM(Missing!A1:Z1000),1)" }]]), []);
    assert.deepEqual(one([[{ v: "=IFERROR(Missing!XFD2,1)+IFERROR(Missing!A1,1)" }]]), []);
    assert.deepEqual(one([[{ v: "=IFERROR(Missing!A1,1)" }, { v: '="\uFFFF"' }]]), []);
    assert.deepEqual(
      missingSheetShadows([
        { name: "S", data: [[{ v: "=IFERROR(Missing!A1,1)" }]] },
        { name: "\uFFFFMissing", data: [] },
      ]),
      [],
    );
    assert.equal(writesShadowMark("Missing"), false);
  });
});

describe("missingSheetShadows over large or loosely written workbooks", () => {
  it("builds one shadow however many formulas catch its cells", () => {
    const MANY = 150_000;
    const data = Array.from({ length: MANY }, () => [{ v: "=IFERROR(Missing!A1,0)" }]);
    assert.deepEqual(
      missingSheetShadows([{ name: "S", data }]).map((shadow) => shadow.data),
      [[[{ v: "=Missing!A1" }]]],
    );
  });

  it("reads the sheets as a calculation does, whatever shape they are written in", () => {
    // Written past the type, as a caller handing the engine a model's output may.
    const one = (data: unknown, names?: unknown): number => {
      const sheet: SheetData = { name: "S", data: [] };
      Reflect.set(sheet, "data", data);
      Reflect.set(sheet, "names", names);
      return missingSheetShadows([sheet]).length;
    };
    assert.equal(one([{ v: "=IFERROR(Missing!A1,1)" }, { v: 2 }]), 1);
    [null, undefined, 5, [[]], []].forEach((data) => assert.equal(one(data, [null, { name: "N", refersTo: "=1" }]), 0));
    assert.equal(one([[{ v: 1 }]], { name: "N", refersTo: "=IFERROR(Missing!A1,1)" }), 0);
    assert.equal(one([[{ v: 1 }]], [{ name: "N", refersTo: "=IFERROR(Missing!A1,1)" }]), 1);
  });
});
