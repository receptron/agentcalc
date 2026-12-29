// A missing sheet's cells written in IFERROR's first argument are read on the sheet's shadow, a private sheet whose cell
// there holds the reference written (#870); every other reference is left as written.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { missingSheetAreas, withCaughtMissingSheetsShadowed, type MissingSheetArea } from "../../src/engine/caughtMissingReferences.ts";
import { isShadowSheetName, missingSheetShadows, shadowCovering } from "../../src/engine/missingSheetShadows.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";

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
      "=IFERROR(Missing!A1:Other!B2,1)",
      "=IFERROR([1]Missing!A1,1)",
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

  it("keeps the formula's tokens but the sheet names it rewrites, over generated formulas", () => {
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

describe("missingSheetAreas", () => {
  it("lists every missing sheet's cells a formula writes, wherever they stand", () => {
    const area = (sheet: string, startRow: number, endRow: number, startColumn: number, endColumn: number): MissingSheetArea => ({
      sheet,
      startRow,
      endRow,
      startColumn,
      endColumn,
    });
    assert.deepEqual(missingSheetAreas("=SUM(Missing!B3,IFERROR('My Missing'!C2:A1,1),Other!A1)", isSheet), [
      area("Missing", 3, 3, 2, 2),
      area("My Missing", 1, 2, 1, 3),
    ]);
  });

  it("lists nothing for no formula, known sheets, spans, whole columns or another workbook", () => {
    ["", "=", "=1+1", "=Other!A1", "=Missing!A:A", "=Missing:Other!A1", "=[1]Missing!A1", '="Missing!A1"'].forEach((formula) =>
      assert.deepEqual(missingSheetAreas(formula, isSheet), [], formula),
    );
  });
});

describe("missingSheetShadows", () => {
  it("builds one shadow per missing sheet, its cells holding their own reference", () => {
    const shadows = missingSheetShadows([
      { name: "S", data: [[{ v: "=IFERROR(Missing!B2,1)" }, { v: "=missing!A1" }]], names: [{ name: "N", refersTo: "='My Missing'!A1" }] },
      { name: "Other", data: [[{ v: "=S!A1" }, "text", 5]] },
    ]);
    assert.deepEqual(
      shadows.map((shadow) => [isShadowSheetName(shadow.name), shadow.data]),
      [
        [true, [[{ v: "=Missing!A1" }], [null, { v: "=Missing!B2" }]]],
        [true, [[{ v: "='My Missing'!A1" }]]],
      ],
    );
    assert.equal(shadowCovering(shadows, { sheet: "MISSING", startRow: 2, endRow: 2, startColumn: 2, endColumn: 2 }), shadows[0]?.name);
    assert.equal(shadowCovering(shadows, { sheet: "Missing", startRow: 1, endRow: 2, startColumn: 1, endColumn: 2 }), null);
    assert.equal(shadowCovering(shadows, { sheet: "Elsewhere", startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }), null);
  });

  it("builds none for a workbook naming no missing sheet, or only areas too large to build", () => {
    assert.deepEqual(
      missingSheetShadows([
        { name: "S", data: [[{ v: "=Other!A1" }, 1, null]] },
        { name: "Other", data: [] },
      ]),
      [],
    );
    assert.deepEqual(missingSheetShadows([{ name: "S", data: [[{ v: "=SUM(Missing!A1:Z1000)+Missing!A1048576" }]] }]), []);
    assert.equal(isShadowSheetName("Missing"), false);
  });
});
