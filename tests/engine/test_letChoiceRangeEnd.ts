// A LET beside `:` whose names are bound to a choosing call or a reference call answers the reference it names, as a
// LET bound to that reference written plainly does (#789). The generated check: each such LET at a range end answers
// what the reference written in its place answers. Rerun with LET_CHOICE_END_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const baseSeed = Number(process.env["LET_CHOICE_END_SEED"] ?? Date.now() % 1_000_000);
const SAMPLES = 60;

// A1:A5 hold 1 to 5, B3 `=1/0`, C1 and C2 are blank: the sheet #789 was observed on.
const SHEET = [[{ v: 1 }, { v: "" }, { v: "" }], [{ v: 2 }], [{ v: 3 }, { v: "=1/0" }], [{ v: 4 }], [{ v: 5 }]];

/** What each formula answers, written below the sheet one per row. */
function answers(formulas: readonly string[]): CellValue[] {
  const data = [...SHEET, ...formulas.map((formula) => [{ v: formula }])];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  assert.ok(sheet, "the sheet is calculated");
  return formulas.map((_, at) => cellAt(sheet.data, SHEET.length + at, 0));
}

const expectPairs = (pairs: readonly (readonly [string, string])[]): void => {
  const values = answers(pairs.flat());
  pairs.forEach(([formula, written], at) => assert.deepEqual(values[2 * at], values[2 * at + 1], `${formula} answers as ${written}`));
};

describe("a LET bound to a choice at a range end", () => {
  it("answers the blank cell it names as that cell, not as a time", () => {
    assert.deepEqual(answers(["=SUM(LET(x,IF(TRUE,C1,A1),x):A5)", "=SUM(LET(x,IFERROR(C1,5),x):A5)"]), ["#DIV/0!", "#DIV/0!"]);
  });

  it("answers the filled cell it names as that cell", () => {
    assert.deepEqual(answers(["=SUM(LET(x,IF(TRUE,A2,A1),x):A5)", "=SUM(A1:LET(x,CHOOSE(2,A1,A3),y,x,y))", "=ROWS(LET(x,CHOOSE(2,A1,A2),x):A5)"]), [14, 6, 4]);
  });

  it("still reads a LET answering a value, an error deciding it, or a drawn decision as before", () => {
    assert.deepEqual(answers(["=SUM(LET(x,IF(TRUE,A2),x+0):A5)", "=SUM(LET(x,IF(1/0,C1,A1),x):A5)", "=SUM(LET(x,IF(RAND()>2,A3,A2),x):A5)"]), [
      "#VALUE!",
      "#DIV/0!",
      "#VALUE!",
    ]);
  });
});

describe("a LET at a range end writtenLetEnd.ts does not permit", () => {
  it("decides a choice whose other branch is a value, or whose index is a bound name", () => {
    assert.deepEqual(answers(["=SUM(LET(x,IF(TRUE,A2,0),x):A5)", "=SUM(LET(x,CHOOSE(2,A1,A2),y,x,y):A5)"]), [14, 14]);
  });

  it("is read as on main where it calls back, draws a chart, parses a date, writes a range or names a sheet", () => {
    assert.deepEqual(
      answers([
        "=IFERROR(SUM(LET(x,IF(REDUCE(1,{100},RANDBETWEEN)>0,A2,A3),x):A5),-1)",
        "=SUM(LET(x,SPARKLINE({1,2}),A2):A5)",
        '=SUM(LET(x,IF(YEAR(DATEPARSE("5.3","d.m"))>2000,A2,A3),x):A5)',
        "=ROWS(LET(f,LAMBDA(x,x:x),f(B2)):A5)",
        "=ROWS(LET(x,IF(TRUE,A1:A3,A1),x):A5)",
        "=ROWS(LET(x,B2,y,INDEX(x:x,1),y):A5)",
        "=SUM(LET(x,IFERROR(Missing!C1,A2),x):A5)",
        "=SUM(LET(x,IFNA(A2,Missing!C1),x):A5)",
      ]),
      // The caught missing sheet's cell reads as a cell holding its #REF! (#870), so x ends the range at that cell.
      [-1, "#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!", 1, "#VALUE!", "#REF!"],
    );
  });

  it("is read as on main where it is glued to an intersection or a chain, or coerces text", () => {
    const formulas = [
      "=ROWS(LET(x,IF(TRUE,A2,A1),x):A5 B1:B2)",
      "=ROWS(A1:B2 LET(x,IF(TRUE,A2,A1),x):A5)",
      "=ROWS(A1:LET(x,IF(TRUE,A2,A1),x) A2:A3)",
      "=ROWS(LET(x,IF(TRUE,A2,A1),x):A5 'S'!B1:B2)",
      "=SUM(A:A:LET(x,IF(TRUE,A2,A1),x))",
      "=SUM(2:2:LET(x,IF(TRUE,A2,A1),x))",
      "=SUM(A1:LET(x,IF(TRUE,A2,A1),x):A:A)",
      '=SUM(LET(x,IF(--"1/2">46200,A2,A3),x):A5)',
    ];
    assert.deepEqual(answers(formulas), ["#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!"]);
  });

  it("is read as on main as an argument read on its own, by a reader beside COUNTIF or SUMPRODUCT", () => {
    const formulas = ["=COUNTIF(A1:LET(x,IF(TRUE,A2,A1),x),1)", "=SUMIF(A1:LET(x,IF(TRUE,A2,A1),x),1)", "=SUMPRODUCT(LET(x,IF(TRUE,C1,A1),x):A5)"];
    assert.deepEqual(answers(formulas), ["#VALUE!", "#VALUE!", 0]);
  });

  it("answers the same for every anchoring of the cell it names", () => {
    const anchorings = ["A2", "$A2", "A$2", "$A$2"].map((cell) => `=SUM(LET(x,IF(TRUE,${cell},A1),x):A5)`);
    assert.deepEqual(answers(anchorings), [14, 14, 14, 14]);
  });

  it("calls back, draws a chart and parses a date once, as on main", () => {
    const formulas: readonly (readonly [string, string])[] = [
      ["RANDBETWEEN", "=IFERROR(SUM(LET(x,IF(REDUCE(1,{100},RANDBETWEEN)>0,A2,A3),x):A5),-1)"],
      ["LHS", "=IFERROR(SUM(LET(x,IF(REDUCE(1,{1},LHS)>0,A2,A3),x):A5)*0,0)"],
      ["LHS", "=SUM(LET(x,IF(TRUE,A2,A3),y,SUM(REDUCE(1,{1},LHS)),x):A5)"],
      ["SPARKLINE", "=SUM(LET(x,SPARKLINE({1,2}),A2):A5)"],
      ["DATEPARSE", '=SUM(LET(x,IF(YEAR(DATEPARSE("5.3","d.m"))>2000,A2,A3),x):A5)'],
    ];
    formulas.forEach(([name, formula]) => assert.equal(callsOf(name, formula), 1, formula));
    // COUNTIF reads its range apart from its criterion, which main calculates twice there.
    assert.equal(callsOf("LHS", "=IFERROR(COUNTIF(LET(x,IF(TRUE,A2,A1),x):A5,REDUCE(1,{1},LHS))*0,0)"), 2);
  });
});

/** How often the function `name` is called while `formula` is calculated on the sheet. */
function callsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition, name);
  const calls = { count: 0 };
  functionRegistry.register({ ...definition, handler: (args, context) => ((calls.count += 1), definition.handler(args, context)) });
  try {
    answers([formula]);
  } finally {
    functionRegistry.register(definition);
  }
  return calls.count;
}

const HALF_DRAW_ABOVE = 0.9;

/** `formula`'s answer and RAND's calls with RAND drawing `draw`. */
function drawingAbove(draw: number, formula: string): { answer: CellValue; draws: number } {
  const definition = functionRegistry.get("RAND");
  assert.ok(definition);
  const calls = { count: 0 };
  functionRegistry.register({ ...definition, handler: () => ((calls.count += 1), draw) });
  try {
    return { answer: answers([formula])[0], draws: calls.count };
  } finally {
    functionRegistry.register(definition);
  }
}

// References named, binding forms around one, LET shapes around a binding and places for a range end.
const REFERENCES = ["C1", "C2", "A2", "A4"];
const BINDINGS = [
  (r: string) => `IF(TRUE,${r},A1)`,
  (r: string) => `CHOOSE(2,A1,${r})`,
  (r: string) => `IFS(FALSE,A1,TRUE,${r})`,
  (r: string) => `SWITCH(1,1,${r})`,
  (r: string) => `IF(A1>0,${r},A3)`,
];
const CELL_BINDINGS = [(r: string) => `IFERROR(${r},5)`, (r: string) => `IFNA(${r},5)`];
const LETS = [(b: string) => `LET(x,${b},x)`, (b: string) => `LET(k,1,x,${b},x)`, (b: string) => `LET(x,${b},y,x,y)`, (b: string) => `LET(x,${b},LET(y,x,y))`];
const PLACES = [
  (end: string) => `=SUM(${end}:A5)`,
  (end: string) => `=SUM(A1:${end})`,
  (end: string) => `=ROWS(${end}:A5)`,
  (end: string) => `=SUM(B1:B2,${end}:A5)`,
];

/** A generated LET range end and the same formula with its reference written in the LET's place. */
function generatedPair(random: Random): [string, string] {
  const reference = pick(random, REFERENCES);
  const binding = pick(random, [...BINDINGS, ...CELL_BINDINGS])(reference);
  const place = pick(random, PLACES);
  return [place(pick(random, LETS)(binding)), place(reference)];
}

describe("a LET range end in a formula around it writtenLetEnd.ts does not permit", () => {
  it("is read as on main beside a drawing range end elsewhere, in either order", () => {
    const sibling = "SUM(IF(RAND()>0.5,1,A1):A3)";
    const before = drawingAbove(HALF_DRAW_ABOVE, `=SUM(A1:LET(x,IF(TRUE,A2,A1),x))+${sibling}`);
    assert.deepEqual(before, { answer: "#VALUE!", draws: 1 });
    // Main draws as often as beside the same choice written without LET; that count is not this rule's.
    const after = drawingAbove(HALF_DRAW_ABOVE, `=${sibling}+SUM(A1:LET(x,IF(TRUE,A2,A1),x))`);
    assert.deepEqual(after, drawingAbove(HALF_DRAW_ABOVE, `=${sibling}+SUM(A1:IF(TRUE,A2,A1))`));
  });

  it("calls a sampler, a date parse or a chart in a sibling range end as often as main, in either order", () => {
    const conditions = [
      ["LHS", "REDUCE(1,A1,LHS)>0"],
      ["DATEPARSE", 'YEAR(DATEPARSE("5.3","d.m"))>2000'],
      ["SPARKLINE", "COUNTA(SPARKLINE(A1:A2))=0"],
    ];
    conditions.forEach(([name = "", condition = ""]) => {
      const sibling = `SUM(IF(${condition},1,A1):A3)`;
      assert.equal(callsOf(name, `=SUM(A1:LET(x,IF(TRUE,A2,A1),x))+${sibling}`), 1, name);
      // Main calls it as often beside the same choice written without LET; that count is not this rule's.
      assert.equal(callsOf(name, `=${sibling}+SUM(A1:LET(x,IF(TRUE,A2,A1),x))`), callsOf(name, `=${sibling}+SUM(A1:IF(TRUE,A2,A1))`), name);
    });
  });

  it("is read as on main inside an array", () => {
    assert.deepEqual(answers(["=SUM({1,LET(x,IF(TRUE,A2,A1),x):A5,2})", "=SUM({1,A1:LET(x,IF(TRUE,A2,A1),x),2})"]), ["#VALUE!", "#VALUE!"]);
  });
});

describe(`a generated LET range end bound to a choice (seed ${baseSeed})`, () => {
  it("answers what the reference it names answers written in its place", () => {
    const random = seededRandom(baseSeed);
    expectPairs(Array.from({ length: SAMPLES }, () => generatedPair(random)));
  });
});
