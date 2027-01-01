// A cell formula lifted over a one-cell array answers one cell, as Excel and its LET form do (`=SEQUENCE({2})` is 1),
// where it calls only built-ins other than database functions and draws nothing. The generated check: such a formula
// answers the cells `=LET(x,1,<formula>)` answers. Rerun with ONE_CELL_FORMULA_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { readsKeepingOneCell } from "../../src/engine/oneCellCellFormula.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const FIXED_SEED = 979;
const SEED = Number(process.env["ONE_CELL_FORMULA_SEED"] ?? Date.now() % 100000);
const TRIALS = 200;
const NESTING = 3;
const FILLED = 99;
const [ATOM_SHARE, OPERATOR_SHARE] = [0.3, 0.42];

/** Column C, the formula in C1, A1:A3 holding 1, 2, 3, and C2 holding `below` when given. */
function columnC(formula: string, below?: number): CellValue[] {
  const data = [
    [{ v: 1 }, { v: "" }, { v: formula }],
    [{ v: 2 }, { v: "" }, { v: below ?? "" }],
    [{ v: 3 }, { v: "" }, { v: "" }],
  ];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data ?? []).map((row) => row[2] ?? "");
}

/** Column C, the formula in C1, on a sheet defining `Rate` as 5 and the table `Sales` over A1:A3, headed `Qty`. */
function columnCBesideNames(formula: string): CellValue[] {
  const data = [[{ v: "Qty" }, { v: "" }, { v: formula }], [{ v: 2 }], [{ v: 3 }]];
  const names = [{ name: "Rate", refersTo: "=5" }];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, names, tables: [{ name: "Sales", range: "A1:A3" }] }]);
  return (sheet?.data ?? []).map((row) => row[2] ?? "");
}

const inLet = (formula: string): string => `=LET(x,1,${formula.slice(1)})`;

describe("a cell formula lifted over a one-cell array", () => {
  it("answers the issue's table as its LET form, with C2 blank or filled", () => {
    [
      ["=SEQUENCE(SORT(0.8)*2+1)", "=LET(h,SORT(0.8),SEQUENCE(h*2+1))"],
      ["=INDEX(A1:A3,SORT(0.8)<0.5)", "=LET(h,SORT(0.8),INDEX(A1:A3,h<0.5))"],
    ].forEach(([direct = "", bound = ""]) => {
      assert.deepEqual(columnC(direct), [1, "", ""], direct);
      assert.deepEqual(columnC(direct, FILLED), [1, FILLED, ""], direct);
      assert.deepEqual(columnC(direct), columnC(bound), bound);
    });
  });

  it("answers the shapes folded in from #1011 as their LET forms", () => {
    (
      [
        ["=INDEX(SEQUENCE({2}),SEQUENCE({2}))", 1],
        ["=XLOOKUP(SEQUENCE({2}),SEQUENCE({2}),A1:A2)", 1],
        ["=IF(SEQUENCE({2})=1,SEQUENCE({2},1,7),0)", 7],
        ["=IFS(FALSE,SEQUENCE({2},1,9),SEQUENCE({2})=1,7,TRUE,8)", 7],
        ["=SWITCH(2,1,SEQUENCE({2},1,9),SEQUENCE({2}),4,7)", 7],
        ["=MAKEARRAY(SEQUENCE({2},1,INDEX(A1,1)),1,LAMBDA(i,j,7))", 7],
        ["=SEQUENCE({2})", 1],
      ] as const
    ).forEach(([formula, value]) => {
      assert.deepEqual(columnC(formula), [value, "", ""], formula);
      assert.deepEqual(columnC(inLet(formula)), [value, "", ""], formula);
    });
  });

  it("leaves the whole answer to a reader of it whole, and to an argument that is no array", () => {
    assert.deepEqual(columnC("=ROWS(SEQUENCE({3}))"), [3, "", ""]);
    assert.deepEqual(columnC("=SEQUENCE(2)"), [1, 2, ""]);
    assert.deepEqual(columnC("=MAX(SEQUENCE(TAKE(SEQUENCE({2},1,2),2)))"), [1, "", ""]);
    assert.deepEqual(columnC("=SUM(SEQUENCE({2}))"), [3, "", ""]);
  });

  it("answers an error two operands compete for as its LET form", () => {
    ["=VLOOKUP(2,{1;3},SEQUENCE(1)/0,FALSE)", "=HLOOKUP(2,{1,3},SEQUENCE(1)/0,FALSE)"].forEach((formula) => {
      assert.deepEqual(columnC(formula), ["#DIV/0!", "", ""], formula);
      assert.deepEqual(columnC(formula), columnC(inLet(formula)), formula);
    });
  });

  it("still snaps the cell formula's final cancellation, as main does with no lift and over a range, where LET does not", () => {
    assert.deepEqual(columnC("=SEQUENCE({2})+1E16+1.3-1E16"), [0, "", ""]);
    assert.deepEqual(columnC("=1+1E16+1.3-1E16"), [0, "", ""]);
    assert.deepEqual(columnC("=A1:A2+1E16+1.3-1E16"), [0, 0, ""]);
    assert.deepEqual(columnC(inLet("=1+1E16+1.3-1E16")), [2, "", ""]);
  });

  it("reads as before a formula that draws, reads the clock, or calls a database function or a function handed by name", () => {
    ["=SEQUENCE({2})+0*RAND()", "=SEQUENCE({2})+0*TODAY()", "=SEQUENCE({2})+0*DSUM(A1:A3,1,A1:A2)", "=SEQUENCE({2})+0*REDUCE(0,{1},SUM)"].forEach((formula) =>
      assert.deepEqual(columnC(formula), [1, 2, ""], formula),
    );
  });

  it("reads as before a formula naming a defined name or a table, where the same text written out is read kept", () => {
    assert.deepEqual(columnCBesideNames("=SEQUENCE({2})+0*Rate"), [1, 2, ""]);
    assert.deepEqual(columnCBesideNames("=SEQUENCE({2})+0*SUM(Sales[Qty])"), [1, 2, ""]);
    assert.deepEqual(columnCBesideNames("=SEQUENCE({2})+0*5"), [1, "", ""]);
    assert.deepEqual(columnCBesideNames("=SEQUENCE({2})+0*SUM(A2:A3)"), [1, "", ""]);
  });
});

describe("which cell formulas are read keeping a one-cell table", () => {
  it("permits a formula calling only built-ins, an inline LAMBDA included", () => {
    ["=SEQUENCE({2})", "=ROUND(A2,{0})", "=MAKEARRAY(SEQUENCE({2}),1,LAMBDA(i,j,7))", "=A1+0", "=1", "=LET(x,{0},ROUND(A2,x))"].forEach((formula) =>
      assert.equal(readsKeepingOneCell(formula, formula), true, formula),
    );
  });

  it("refuses a formula naming a defined name or a table, one that draws or reads the clock, and any call it does not know", () => {
    assert.equal(readsKeepingOneCell(null, "=SEQUENCE({2})"), false);
    [
      "=SEQUENCE({2})+RAND()",
      "=RANDARRAY(1)",
      "=RANDBETWEEN(1,2)",
      "=NOW()",
      "=TODAY()",
      "=DSUM(A1:A3,1,A1:A2)",
      "=REDUCE(1,{100},RANDBETWEEN)",
      "=REDUCE(0,{1},SUM)",
      "=TICK(1)",
      "=MAP({1},TICK)",
      "=SEQUENCE({2})+NOSUCHFN(1)",
    ].forEach((formula) => assert.equal(readsKeepingOneCell(formula, formula), false, formula));
  });

  it("refuses where either the written or the evaluated text is refused", () => {
    assert.equal(readsKeepingOneCell("=SEQUENCE({2})", "=SEQUENCE({2})+RAND()"), false);
    assert.equal(readsKeepingOneCell("=SEQUENCE({2})+RAND()", "=SEQUENCE({2})"), false);
  });
});

const ATOMS = ["1", "2", "0.8", '"x"', "{2}", "{0}", "{-1}", "{1;2}", "{1,2}", "A1", "A1:A3", "A3:A3", "SEQUENCE(1)", "SEQUENCE(2)", "SORT(0.8)", "1/0"];
const CALLS: readonly (readonly [string, number])[] = [
  ["SEQUENCE", 1],
  ["SEQUENCE", 3],
  ["ABS", 1],
  ["ROUND", 2],
  ["INDEX", 2],
  ["IF", 3],
  ["IFERROR", 2],
  ["CHOOSE", 3],
  ["MAX", 1],
  ["ROWS", 1],
  ["TAKE", 2],
  ["XLOOKUP", 3],
  ["VLOOKUP", 4],
  ["MATCH", 3],
  ["MOD", 2],
  ["LEFT", 2],
];
const OPERATORS = ["+", "*", "=", "<", "&", "/"];

/** A formula of built-ins that draws nothing, nested up to `depth` calls or operators. */
function generated(random: Random, depth: number): string {
  const roll = random();
  if (depth <= 0 || roll < ATOM_SHARE) return pick(random, ATOMS);
  if (roll < OPERATOR_SHARE) return `${generated(random, depth - 1)}${pick(random, OPERATORS)}${generated(random, depth - 1)}`;
  const [name, arity] = pick(random, CALLS);
  return `${name}(${Array.from({ length: arity }, () => generated(random, depth - 1)).join(",")})`;
}

/** Each generated formula answers column C as its LET form does, C2 blank or filled. */
function answersAsLetForm(seed: number): void {
  const random = seededRandom(seed);
  Array.from({ length: TRIALS }, () => `=${generated(random, NESTING)}`).forEach((formula) => {
    const below = random() < 0.5 ? FILLED : undefined;
    assert.deepEqual(columnC(formula, below), columnC(inLet(formula), below), `${formula} (seed ${seed})`);
  });
}

describe("a generated cell formula of built-ins that draws nothing", () => {
  it(`answers as its LET form (seed ${FIXED_SEED})`, () => answersAsLetForm(FIXED_SEED));
  it(`answers as its LET form (seed ${SEED})`, () => answersAsLetForm(SEED));
});
