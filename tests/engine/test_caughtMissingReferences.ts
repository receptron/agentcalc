// A missing sheet's cells written in IFERROR's first argument are read on the sheet's shadow, a private sheet whose cell
// there holds the reference written (#870); every other reference is left as written.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { caughtMissingSheetAreas, withCaughtMissingSheetsShadowed, type MissingSheetArea } from "../../src/engine/caughtMissingReferences.ts";
import { coveringShadowOf, missingSheetShadows, writesShadowMark } from "../../src/engine/missingSheetShadows.ts";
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
    assert.equal(shadowed("=IFERROR(SUM(T[Q'#1])+COUNT(Missing!A1),7)"), "=IFERROR(SUM(T[Q'#1])+COUNT(Shade!A1),7)");
    assert.equal(shadowed("=IFERROR(T[A']B]+Missing!A1%,7)"), "=IFERROR(T[A']B]+Shade!A1%,7)");
    assert.equal(shadowed("=IFERROR(ROWS(Missing!A1:missing!B2),7)"), "=IFERROR(ROWS(Shade!A1:Shade!B2),7)");
    assert.equal(shadowed("=IFERROR(-Missing!A1^2&Missing!B1<>{1},1)"), "=IFERROR(-Shade!A1^2&Shade!B1<>{1},1)");
    assert.equal(shadowed("=IFERROR(@Missing!A1:A2,1)"), "=IFERROR(@Shade!A1:A2,1)");
  });
});

describe("withCaughtMissingSheetsShadowed, references it does not rewrite", () => {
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
      "=IFERROR(COUNT(Missing!A1 : (S!B2)),1)",
      "=IFERROR(COUNT(Missing!A1:INDEX(S!A:A,2)),1)",
      "=IFERROR(COUNT(Missing!A1:(Missing!A2)),1)",
      "=IFERROR(COUNT((Missing!A1):Missing!A2),1)",
      "=IFERROR(COUNT(Missing!A1:SINGLE(Missing!A2)),1)",
      "=IFERROR([1]Missing!A1,1)",
      "=IFERROR('[Book.xlsx]Missing'!A1,1)",
      "=IFERROR(Q1!A1:Q1!B2,1)",
      "=IFERROR(Q1:Missing!A1,1)",
      "=IFERROR(COUNTA(First:Q1!A1),7)",
      "=IFERROR(COUNT(Missing!A1:Q1!A1),7)",
      "=IFERROR(ROWS('ß'!A1:'SS'!B2),7)",
      "=IFERROR(ROWS(Missing!A1:.A2),7)",
      "=IFERROR(ROWS(Missing!A1.:A2),7)",
      "=IFERROR(ROWS(Missing!A1.:.A2),7)",
      "=IFERROR(Missing!A1#,1)",
      "=IFERROR(SUM(Other!A1:B2 Missing!A1),1)",
      "=IFERROR(COUNT(Missing!A1:Q1!B2:B3),1)",
      "=IFERROR(COUNT(Missing!A1:B),1)",
      "=IFERROR(COUNT(INDEX(S!A:A,1):Missing!A1),1)",
      "=IFERROR(COUNTA('First':@Missing!A1),7)",
      "=IFERROR(COUNTA('First':@(Missing!A1)),7)",
      "=IFERROR(COUNTA(First:SINGLE( (Missing!A1))),7)",
      '=IFERROR("Missing!A1",1)',
      '=IFERROR(INDIRECT("Missing!A1"),1)',
      "=SUM(Missing!A1)",
      "",
      "=",
      "=IFERROR(",
    ].forEach((formula) => assert.equal(shadowed(formula), formula, formula));
    assert.equal(shadowed("=IFERROR(Missing!A1"), "=IFERROR(Shade!A1");
  });
});

describe("withCaughtMissingSheetsShadowed, what it leaves alone", () => {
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

// Operands a range operator may join, `~` standing for a missing sheet's cell: calls, brackets, prefixes, unions and
// intersections, a call of a call's result.
const RANGE_OPERANDS = [
  "~",
  "(~)",
  "((~))",
  "@~",
  "@(~)",
  "SINGLE(~)",
  "_xlfn.SINGLE(~)",
  "+~",
  "-~",
  "@+~",
  "~%",
  "IF(TRUE,~)",
  "IF(FALSE,1,~)",
  "CHOOSE(1,~)",
  "INDEX(~,1)",
  "OFFSET(~,0,0)",
  "LET(x,~,x)",
  "LAMBDA(x,x)(~)",
  "LAMBDA(x,~)(1)",
  "(~,~)",
  "(~) ~",
  "( ~ )",
  "INDEX((~,~),1)",
  "(~):~",
  "SINGLE((~))",
  "(INDEX(~,1))",
  "(~+0)",
  "~*1",
  '~&""',
  "S!B1",
];
const SEPARATORS = [":", " : "];

describe("withCaughtMissingSheetsShadowed over operands a range operator joins", () => {
  it("leaves every missing sheet's cell standing in an operand a `:` joins as written, whatever wraps it", () => {
    // Two bare ends are one reference, read whole; `~*1:` joins only the 1, `:` binding first.
    const oneReference = (left: string, right: string): boolean => left.endsWith("~") && right.startsWith("~");
    const leftUnjoined = new Set(["~*1", '~&""']);
    RANGE_OPERANDS.forEach((left) =>
      RANGE_OPERANDS.filter((right) => !oneReference(left, right)).forEach((right) =>
        SEPARATORS.forEach((separator) => {
          const formula = `=IFERROR(COUNTA(${left.replaceAll("~", "Missing!A1")}${separator}${right.replaceAll("~", "missing!A2")}),7)`;
          assert.equal(shadowed(formula), leftUnjoined.has(left) ? formula.replace("Missing!A1", "Shade!A1") : formula, formula);
        }),
      ),
    );
  });

  it("still reads a missing sheet's cell or range no `:` joins, beside a range that one does", () => {
    assert.equal(shadowed("=IFERROR(Missing!A1:B2+COUNTA(S!A1:INDEX(S!B1,1)),7)"), "=IFERROR(Shade!A1:B2+COUNTA(S!A1:INDEX(S!B1,1)),7)");
    assert.equal(shadowed("=IFERROR(SUM((Missing!A1),S!A1:S!A2),7)"), "=IFERROR(SUM((Shade!A1),S!A1:S!A2),7)");
  });
});

describe("withCaughtMissingSheetsShadowed over generated formulas", () => {
  // A seeded generator (mulberry32), so a failure names the formula that shows it.
  const randomFrom = (seed: number): (() => number) => {
    const state = { value: seed };
    return () => {
      state.value = (state.value + 0x6d2b79f5) | 0;
      const mixed = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
      return (mixed ^ (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ 0) >>> 0;
    };
  };
  const OPERANDS = ["1", '"x"', "Other!B2", "{1,2}", "SUM(Other!A1)"];
  const OPERATORS = ["+", "&", ",", "*"];
  const SEEDS = 400;
  const OPERAND_COUNT = 4;
  const caughtFormula = (random: () => number): { formula: string; caught: number } => {
    const pick = (list: readonly string[]): string => list[random() % list.length] ?? "";
    const operands = Array.from({ length: OPERAND_COUNT }, () => (random() % 2 === 0 ? "Missing!A1" : pick(OPERANDS)));
    const body = operands.map((operand, at) => (at === 0 ? operand : `${pick(OPERATORS)}${operand}`)).join("");
    return { formula: `=IFERROR(SUM(${body}),Missing!A1)`, caught: operands.filter((operand) => operand === "Missing!A1").length };
  };

  it("rewrites every whole missing operand IFERROR's first argument writes, and changes nothing else", () => {
    Array.from({ length: SEEDS }, (_, seed) => caughtFormula(randomFrom(seed))).forEach(({ formula, caught }) => {
      const after = shadowed(formula);
      assert.equal(after.split("Shade!A1").length - 1, caught, formula);
      assert.equal(after.endsWith(",Missing!A1)"), true, formula);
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
        names: [{ name: "N", refersTo: "=IFERROR(Named!A1,1)" }],
      },
      { name: "Other", data: [[{ v: "=S!A1" }, "text", 5, { v: "=IFERROR('My Missing'!A1,1)" }]] },
    ]);
    assert.deepEqual(
      shadows.map((shadow) => [writesShadowMark(shadow.name), shadow.data]),
      [
        [true, [[{ v: "=Missing!A1" }], [null, { v: "=Missing!B2" }]]],
        [true, [[{ v: "='My Missing'!A1" }]]],
      ],
    );
    const shadowCovering = coveringShadowOf(shadows);
    assert.equal(shadowCovering({ sheet: "MISSING", startRow: 2, endRow: 2, startColumn: 2, endColumn: 2 }), shadows[0]?.name);
    assert.equal(shadowCovering({ sheet: "Missing", startRow: 1, endRow: 2, startColumn: 1, endColumn: 2 }), null);
    assert.equal(shadowCovering({ sheet: "Missing", startRow: 1, endRow: 2, startColumn: 1, endColumn: 2 }), null);
    assert.equal(shadowCovering({ sheet: "Elsewhere", startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }), null);
    assert.equal(coveringShadowOf([])({ sheet: "Missing", startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }), null);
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
    assert.deepEqual(missingSheetShadows([{ name: "S", data: [[{ v: "=IFERROR(Missing!A1,1)" }]], names: [{ name: "N", refersTo: "=1+\uFFFF" }] }]), []);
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
    assert.equal(one([[{ v: 1 }]], [{ name: "N", refersTo: "=IFERROR(Missing!A1,1)" }]), 0);
    assert.equal(one([[{ v: "=IFERROR(Missing!A1,1)" }]], [{ name: "N", refersTo: "IFERROR(Missing!XFD2,0)" }]), 1);
  });
});

describe("missingSheetShadows, reading pivots only where it builds", () => {
  it("places no pivot for a workbook catching no missing sheet, and checks the placed formulas where it does", () => {
    const placed: string[] = [];
    const pivotFormulasOf = (sheet: SheetData): string[] => (placed.push(sheet.name), ["=SUM(1)"]);
    ["=IFERROR(1,7)", "=IFERROR(S!A1,7)", "=1"].forEach((v) => missingSheetShadows([{ name: "S", data: [[{ v }]] }], pivotFormulasOf));
    assert.deepEqual(placed, []);
    assert.equal(missingSheetShadows([{ name: "S", data: [[{ v: "=IFERROR(Missing!A1,7)" }]] }], pivotFormulasOf).length, 1);
    assert.deepEqual(placed, ["S"]);
    assert.deepEqual(
      missingSheetShadows([{ name: "S", data: [[{ v: "=IFERROR(Missing!A1,7)" }]] }], () => ["=\uFFFFX!A1"]),
      [],
    );
  });
});

describe("missingSheetShadows within its caps", () => {
  it("keeps the shadows together within the cap, the missing sheets first caught kept", () => {
    const row = ["Gone0!A16384", "Gone1!A1", "Gone2!A16384", "Gone3!B1"].map((reference) => ({ v: `=IFERROR(${reference},7)` }));
    assert.deepEqual(
      missingSheetShadows([{ name: "S", data: [row] }]).map((shadow) => [shadow.name.slice(1), shadow.data.length]),
      [["Gone0", 16_384]],
    );
    const small = ["Gone1!A1", "Gone0!A16384", "Gone3!B1"].map((reference) => ({ v: `=IFERROR(${reference},7)` }));
    assert.deepEqual(
      missingSheetShadows([{ name: "S", data: [small] }]).map((shadow) => shadow.name.slice(1)),
      ["Gone1", "Gone3"],
    );
  });

  it("keeps at most so many shadows, and builds a rectangle caught again once", () => {
    const MANY = 800;
    const row = Array.from({ length: MANY }, (_, at) => ({ v: `=IFERROR(Gone${at}!A1,7)` }));
    const shadows = missingSheetShadows([{ name: "S", data: [row] }]);
    assert.ok(shadows.length > 0 && shadows.length < MANY);
    assert.equal(shadows[0]?.name.slice(1), "Gone0");
    const REPEATS = 5_000;
    const repeated = Array.from({ length: REPEATS }, () => [{ v: "=IFERROR(COUNT(Missing!A1:XFD1),7)" }]);
    const started = performance.now();
    assert.equal(missingSheetShadows([{ name: "S", data: repeated }])[0]?.data[0]?.length, 16_384);
    const BUDGET_MS = 2_000;
    assert.ok(performance.now() - started < BUDGET_MS);
  });

  it("fills and checks overlapping rectangles once a cell", () => {
    const NESTED = 16_000;
    const data = Array.from({ length: NESTED }, (_, at) => [{ v: `=IFERROR(COUNT(Missing!A1:A${at + 1}),7)` }]);
    const started = performance.now();
    const shadows = missingSheetShadows([{ name: "S", data }]);
    const covering = coveringShadowOf(shadows);
    const covered = Array.from({ length: NESTED }, (_, at) => covering({ sheet: "Missing", startRow: 1, endRow: at + 1, startColumn: 1, endColumn: 1 }));
    const BUDGET_MS = 2_000;
    assert.ok(performance.now() - started < BUDGET_MS);
    assert.equal(shadows[0]?.data.length, NESTED);
    assert.equal(
      covered.every((name) => name === shadows[0]?.name),
      true,
    );
    assert.equal(covering({ sheet: "Missing", startRow: 1, endRow: NESTED + 1, startColumn: 1, endColumn: 1 }), null);
  });

  it("reads a long formula's sheet prefixes in one pass", () => {
    const LONG = 200_000;
    const sheets: SheetData[] = [{ name: "S", data: [Array.from({ length: 10 }, () => ({ v: `=IFERROR(S!A1,"${"a".repeat(LONG)}")+IFERROR(#REF!,0)` }))] }];
    const UNCLOSED = 100_000;
    const brackets: SheetData[] = [{ name: "S", data: [[{ v: `=IFERROR(S!A1,0)+${"[".repeat(UNCLOSED)}` }]] }];
    const started = performance.now();
    assert.deepEqual(missingSheetShadows(sheets), []);
    assert.deepEqual(missingSheetShadows(brackets), []);
    const BUDGET_MS = 2_000;
    assert.ok(performance.now() - started < BUDGET_MS);
  });
});
