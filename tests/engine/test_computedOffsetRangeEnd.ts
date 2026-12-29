// An OFFSET written as a range end whose reference a choice computes answers as that reference written out (#638),
// only where computedOffsetRule.ts permits it; every other formula answers as on main. The generated check compares
// against the moved address written out. Rerun with COMPUTED_OFFSET_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveReferenceCalls } from "../../src/engine/referenceCalls.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { columnToIndex, indexToColumn } from "../../src/engine/parser.ts";
import { answer, expectAnswers, readsNothing } from "./passedReferenceSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["COMPUTED_OFFSET_SEED"] ?? Date.now() % 1_000_000);

describe("an OFFSET whose reference a choice computes, as a range end (#638)", () => {
  it("answers as its reference written out", () => {
    const pairs = [
      ["=SUM(OFFSET(IF(TRUE,A3),0,0):A4)", "=SUM(OFFSET(A3,0,0):A4)"],
      ["=SUM(OFFSET(CHOOSE(1,A3),0,0):A4)", "=SUM(A3:A4)"],
      ["=SUM(OFFSET(INDEX(A1:A4,IF(TRUE,3)),0,0):A4)", "=SUM(OFFSET(INDEX(A1:A4,3),0,0):A4)"],
      ["=SUM(A1:OFFSET(INDEX(A1:A4,IF(TRUE,2)),0,0))", "=SUM(A1:A2)"],
      ["=ROWS(OFFSET(IF(TRUE,A3),0,0):A4)", "=ROWS(A3:A4)"],
      ["=SUM(OFFSET(INDEX((A1:A2,A3:A4),1,1,IF(1<0.5,1,2)),0,0):A4)", "=SUM(OFFSET(INDEX((A1:A2,A3:A4),1,1,2),0,0):A4)"],
      ["=SUM(OFFSET(OFFSET(IF(TRUE,A1),1,0),1,0):A4)", "=SUM(A3:A4)"],
    ];
    pairs.forEach(([formula, written = ""]) => assert.deepEqual(answer(formula), answer(written), formula));
  });

  // Each answer is origin/main's for the same formula.
  it("is left to OFFSET's own evaluation where a computed reference answers no reference", () => {
    expectAnswers([
      ["=SUM(A1:OFFSET(IF(TRUE,1),0,0))", "#VALUE!"],
      ["=SUM(A1:OFFSET(IF(TRUE,1/0),0,0))", "#DIV/0!"],
      ["=SUM(OFFSET(IF(TRUE,A3),0,0):OFFSET(INDEX(1/0,1),0,0))", "#VALUE!"],
      ["=SUM(OFFSET(IF(TRUE,A3),0,0):A4,OFFSET(IF(TRUE,NA()),0,0))", "#VALUE!"],
    ]);
  });
});

/** How often the function `name` is called while `formula` is calculated. */
function callsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition, name);
  const calls = { count: 0 };
  functionRegistry.register({ ...definition, handler: (args, context) => ((calls.count += 1), definition.handler(args, context)) });
  try {
    answer(formula);
  } finally {
    functionRegistry.register(definition);
  }
  return calls.count;
}

describe("an OFFSET whose computed reference computedOffsetRule.ts does not permit (#638)", () => {
  it("keeps main's #REF! for a reference on a missing sheet", () => {
    expectAnswers([
      ["=AREAS(OFFSET(IF(TRUE,Missing!A1),0,0))", "#REF!"],
      ["=SUM(A1:OFFSET(IF(TRUE,Missing!A1),0,0))", "#REF!"],
      ["=SUM(A1:OFFSET(IF(TRUE,Missing!A1),1/0,0))", "#REF!"],
    ]);
  });

  it("leaves a reference in an untaken branch uncalculated, so the formula's own cell (A13) reads no circle", () => {
    expectAnswers([["=IF(TRUE,42,SUM(A1:OFFSET(IF(A13,A1,A2),1,0)))", 42]]);
  });

  it("keeps a failed left end's error, reading no cell the right end decides by or binds", () => {
    expectAnswers([
      ["=SUM(OFFSET(A1,1/0,0):OFFSET(IF(A13,A1,A2),1,0))", "#DIV/0!"],
      ["=SUM(OFFSET(A1,1/0,0):OFFSET(LET(x,A13>0,A1),0,0))", "#DIV/0!"],
      ["=SUM(OFFSET(A1,1/0,0):OFFSET(LET(x,IF(TRUE,A13>0),A1),0,0))", "#DIV/0!"],
    ]);
    assert.equal(callsOf("SUM", "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(x,A13>0,A1),0,0))"), 1);
  });

  it("keeps a failed left end's error past a chosen union, a range of a name, or a cell run on from a digit", () => {
    const formulas = [
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(x,IF(TRUE,(A13,B1)),A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(x,A13:foo,A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(IF(1A13,A1,A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(IF(.A13,A1,A1),0,0))",
    ];
    formulas.forEach((formula) => {
      assert.deepEqual(answer(formula), "#DIV/0!", formula);
      assert.equal(callsOf("SUM", formula), 1, formula);
    });
  });

  // Each answer is origin/main's: an OFFSET naming no reference, or one held, leaves the whole formula as main reads it.
  it("reads no other reference call ahead beside a failed or held computed OFFSET", () => {
    expectAnswers([
      ["=SUM(OFFSET(IFS(FALSE,A1),0,0):OFFSET(A1,A13,0))", "#N/A"],
      ["=SUM(OFFSET(IFS(FALSE,A1),0,0):OFFSET(A1,A13,0),OFFSET(IF(TRUE,A1),0,0))", "#N/A"],
      ["=SUM(A1:INDEX(A1:A4,2),IF(TRUE,1,OFFSET(IFS(FALSE,A1),0,0)))", "#VALUE!"],
      ['=SUM(A1:INDIRECT("A2"),IF(TRUE,1,OFFSET(IFS(FALSE,A1),0,0)))', "#VALUE!"],
      ["=SUM(A1:INDEX(A1:A4,2),IF(TRUE,1,OFFSET(IF(TRUE,A1),0,0)))", "#VALUE!"],
      ["=SUM(A1:OFFSET(A1,1,0),IF(FALSE,OFFSET(IF(TRUE,A1),0,0),1))", "#VALUE!"],
    ]);
    assert.equal(callsOf("SPARKLINE", "=SUM(OFFSET(IFS(FALSE,A1),0,0):OFFSET(A1,SPARKLINE(A1:A2),0))"), 0);
  });

  it("calls a sampler or a chart as often as main", () => {
    const cases: readonly (readonly [string, string, number])[] = [
      ["LHS", "=OFFSET(IF(SUM(REDUCE(1,A1,LHS))>0,A1,A2),0,0)+SUM(REDUCE(1,A1,LHS))", 2],
      ["SAMPLE", "=ABS(OFFSET(IF(SUM(SAMPLE(A1:A2,1)),A1,A2),0,0),1)", 1],
      ["SPARKLINE", '=IF(TRUE,"",OFFSET(IF(SPARKLINE(A1:A2)="",A1,A2),0,0))', 0],
      ["LHS", "=SUM(OFFSET(A1,1/0,0):OFFSET(IF(TRUE,A1),SUM(REDUCE(1,A1,LHS)),0))", 0],
      ["SPARKLINE", "=SUM(OFFSET(A1,1/0,0):OFFSET(IF(TRUE,A1),SPARKLINE(A1:A2),0))", 0],
      ["SAMPLE", "=ABS(SUM(A1:OFFSET(IF(TRUE,A1),SUM(SAMPLE(A1:A2,1)),0)),1)", 0],
    ];
    cases.forEach(([name, formula, count]) => assert.equal(callsOf(name, formula), count, formula));
  });
});

describe("an OFFSET failing over a computed reference, run on from a name, or bound to an unbound name (#638)", () => {
  // Each answer is origin/main's: an outer OFFSET failing over a computed inner one, or an OFFSET run on from a name.
  it("reads no other reference call ahead beside a failing outer OFFSET or an OFFSET run on from a name", () => {
    expectAnswers([
      ["=SUM(A1:INDEX(A1:A4,2),OFFSET(OFFSET(IF(TRUE,A1),0,0),0,0,0))", "#VALUE!"],
      ["=SUM(A1:INDEX(A1:A4,2),IF(TRUE,1,$OFFSET(IFS(FALSE,A1),0,0)))", "#VALUE!"],
      ["=SUM(A1:INDEX(A1:A4,2),IF(TRUE,1,.OFFSET(IFS(FALSE,A1),0,0)),OFFSET(IF(TRUE,A1),0,0))", "#VALUE!"],
      ["=SUM(A1:INDEX(A1:A4,2),IF(TRUE,1,２OFFSET(IFS(FALSE,A1),0,0)),OFFSET(IF(TRUE,A1),0,0))", "#VALUE!"],
      ["=SUM(Sheet2!OFFSET(IF(TRUE,A1),0,0):A2)", "#VALUE!"],
      ["=SUM('My S'!OFFSET(IF(TRUE,A1),0,0):A2)", "#VALUE!"],
    ]);
    assert.equal(callsOf("SPARKLINE", "=SUM(OFFSET(OFFSET(IF(TRUE,A1),0,0),0,0,0):OFFSET(A1,SPARKLINE(A1:A2),0))"), 0);
    assert.equal(callsOf("SUM", "=SUM(OFFSET(OFFSET(IF(TRUE,A1),0,0),0,0,0):OFFSET(A1,A13,0))"), 1);
  });

  it("keeps a failed left end's error past a LET binding to a name no LET binds or a spaced call, taken or not", () => {
    [
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(x,A13foo,A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(x,IF(TRUE,foo.A13),A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(x,IF (FALSE,A13),A1),0,0))",
    ].forEach((formula) => {
      assert.deepEqual(answer(formula), "#DIV/0!", formula);
      assert.equal(callsOf("SUM", formula), 1, formula);
    });
    assert.deepEqual(answer("=SUM(A1:OFFSET(IF(TRUE,A1,OFFSET(LET(x,A13foo,A1),0,0)),0,0))"), "#VALUE!");
  });
});

describe("an OFFSET whose computed reference is bound by LET or beside a sheet (#638)", () => {
  // Each answer is origin/main's: a LET, and any formula naming a sheet, are read as before.
  it("keeps a failed left end's error and one SUM past a LET alias of the formula's own cell", () => {
    [
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(z,IF(TRUE,LET(x,A13,y,x,A1)),A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(z,IF(TRUE,LET(x,$A$13,y,x,A1)),A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(z,IFS(TRUE,LET(x,A13,y,x,A1)),A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(z,CHOOSE(1,LET(x,A13,y,x,A1)),A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(z,SWITCH(1,1,LET(x,A13,y,x,A1)),A1),0,0))",
      "=SUM(OFFSET(A1,1/0,0):OFFSET(LET(z,IF(TRUE,LET(x,A13,LET(y,x,y))),A1),0,0))",
    ].forEach((formula) => {
      assert.deepEqual(answer(formula), "#DIV/0!", formula);
      assert.equal(callsOf("SUM", formula), 1, formula);
    });
    expectAnswers([["=SUM(A1:OFFSET(LET(x,B2,x),1,0))", "#VALUE!"]]);
  });

  it("answers as its other end on a sheet written out, and keeps a missing sheet's #REF!", () => {
    expectAnswers([
      ["=COUNTBLANK(Sheet2!A1:OFFSET(IF(TRUE,A2),0,0))", answer("=COUNTBLANK(Sheet2!A1:A2)")],
      ["=COUNTIF(Sheet2!A1:OFFSET(IF(TRUE,A2),0,0),1)", answer("=COUNTIF(Sheet2!A1:A2,1)")],
      ["=COUNTBLANK('Sheet2'!A1:OFFSET(IF(TRUE,A2),0,0))", answer("=COUNTBLANK('Sheet2'!A1:A2)")],
      ["=COUNTIF('Sheet2'!A1:OFFSET(IF(TRUE,A2),0,0),1)", answer("=COUNTIF('Sheet2'!A1:A2,1)")],
      ["=COUNTBLANK(Missing!A1:OFFSET(IF(TRUE,A2),0,0))", "#REF!"],
      ["=COUNTIF(Missing!A1:OFFSET(IF(TRUE,A2),0,0),1)", "#REF!"],
    ]);
  });
});

describe("an OFFSET whose computed reference stands beside an intersection or another reference call (#638)", () => {
  // Each answer and count is origin/main's: a space (an intersection) or a reference call outside the computed OFFSET
  // leaves the whole formula as main reads it.
  it("keeps main's answer and work beside an intersection, in either order", () => {
    expectAnswers([
      ["=ROWS(A1:OFFSET(IF(TRUE,A3),0,0) A2:A3)", "#VALUE!"],
      ["=ROWS(A2:A3 A1:OFFSET(IF(TRUE,A3),0,0))", "#VALUE!"],
      ["=ROWS(A1:OFFSET(IF(TRUE,A3),0,0) B1:B3)", "#VALUE!"],
    ]);
    assert.equal(callsOf("SPARKLINE", "=ROWS(A1:OFFSET(IF(TRUE,A3),0,0) A2:A3)&SPARKLINE(A1:A2)"), 0);
    assert.equal(callsOf("SUM", "=ROWS(A1:OFFSET(IF(TRUE,A3),0,0) A2:A3)+SUM(A13)"), 0);
  });

  it("keeps main's answer and work beside a choice ending in another reference call", () => {
    expectAnswers([
      ["=ROWS((A1:OFFSET(IF(TRUE,A3),0,0),A1:IF(TRUE,OFFSET(A1,1,0))))", "#VALUE!"],
      ['=ROWS((A1:OFFSET(IF(TRUE,A3),0,0),A1:IF(TRUE,INDIRECT("A2"))))', "#VALUE!"],
      ["=SUMIF(A1:IF(TRUE,OFFSET(A1,ABS(1),0)),1,A1:OFFSET(IF(TRUE,A13),0,0))", 0],
    ]);
    assert.equal(callsOf("ABS", "=SUMIF(A1:IF(TRUE,OFFSET(A1,ABS(1),0)),1,A1:OFFSET(IF(TRUE,A13),0,0))"), 1);
    assert.equal(callsOf("REDUCE", "=ROWS(OFFSET(IF(TRUE,A13),0,0):IF(TRUE,OFFSET(A1,REDUCE(0,A1,LAMBDA(x,y,x+y)),0)))"), 0);
  });

  it("keeps main's answer beside a choice ending in a cell, which is rewritten before the OFFSET is read", () => {
    expectAnswers([
      ["=SUM(A1:OFFSET(IF(TRUE,A3),0,0),A1:IF(TRUE,A2))", "#VALUE!"],
      ["=SUM(OFFSET(IF(TRUE,A3),0,0):CHOOSE(1,A4))", "#VALUE!"],
    ]);
  });

  it("keeps main's answer beside a plain OFFSET at the other end, which stays out of scope", () => {
    expectAnswers([["=SUM(OFFSET(A1,1,0):OFFSET(IF(TRUE,A3),0,0))", "#VALUE!"]]);
  });

  it("keeps main's answer and work beside a catcher ending another range, in either order", () => {
    expectAnswers([
      ["=ROWS((A1:OFFSET(IF(TRUE,A3),0,0),A1:IFERROR(1/0,A2)))", "#VALUE!"],
      ["=ROWS((A1:OFFSET(IF(TRUE,A3),0,0),A1:IFNA(NA(),A2)))", "#VALUE!"],
      ["=ROWS((A1:IFERROR(1/0,A2),A1:OFFSET(IF(TRUE,A3),0,0)))", "#VALUE!"],
    ]);
    assert.equal(callsOf("SPARKLINE", "=COUNTIF(A1:IFERROR(SPARKLINE(A1:A2),A2),A1:OFFSET(IF(TRUE,A3),0,0))"), 1);
    assert.equal(callsOf("ABS", '=COUNTIF(A1:IFERROR(ABS("1/2"),A2),A1:OFFSET(IF(TRUE,A3),0,0))'), 1);
  });

  it("keeps main's answer beside FORMULATEXT, and reads nothing in an untaken branch", () => {
    expectAnswers([
      ["=ROWS(A1:OFFSET(IF(TRUE,A3),0,0))+LEN(FORMULATEXT(A13))", "#VALUE!"],
      ["=IF(FALSE,ROWS(A1:OFFSET(IF(NOT(FALSE),A1),1,0)),42)", 42],
    ]);
    assert.equal(callsOf("NOT", "=IF(FALSE,ROWS(A1:OFFSET(IF(NOT(FALSE),A1),1,0)),42)"), 0);
    assert.equal(callsOf("NOT", "=ROWS(A1:OFFSET(IF(NOT(FALSE),A1),1,0),1)"), 0);
  });

  it("keeps main's answer for a call spelled outside ASCII, and leaves a deeply nested formula as written", () => {
    expectAnswers([["=SUM(A1:OFFSET(IF(TRUE,A2,ıF(TRUE,A13)),0,0))", "#VALUE!"]]);
    const deepGroup = `SUM(A1:OFFSET(IF(TRUE,A2,${"(".repeat(DEEP_NESTING)}A1${")".repeat(DEEP_NESTING)}),0,0))`;
    const deepOffsets = `SUM(A1:${"OFFSET(".repeat(DEEP_NESTING)}IF(TRUE,A2)${",0,0)".repeat(DEEP_NESTING)})`;
    assert.equal(readsOfResolving("SUM(A1:OFFSET(IF(TRUE,A2),0,0))").reads, 1);
    [deepGroup, deepOffsets].forEach((deep) => assert.deepEqual(readsOfResolving(deep), { resolved: deep, reads: 0 }));
  });
});

describe("an OFFSET whose computed reference stands in a call that is only a piece of the cell's formula (#638)", () => {
  // Each answer and count is origin/main's: a piece evaluated on its own cannot see the operands beside it.
  const besideRows = (operand: string): string => `=ROWS(A1:OFFSET(IF(TRUE,A3),0,0))+${operand}`;

  it("keeps main's answer beside another range, a sum or a second computed OFFSET", () => {
    expectAnswers([
      [besideRows("B1:OFFSET(B1,10,0)"), "#VALUE!"],
      [besideRows('B1:INDIRECT("B11")'), "#VALUE!"],
      [besideRows("B1:IFERROR(1/0,B11)"), "#VALUE!"],
      [besideRows("B1:OFFSET(B1,2,0)+RAND()"), "#VALUE!"],
      [besideRows("1"), "#VALUE!"],
      ["=SUM(A1:OFFSET(IF(NOT(FALSE),A1,A2),1,0))+SUM(A1:OFFSET(IF(NOT(FALSE),A1,A2),1,0))", "#VALUE!"],
    ]);
  });

  it("keeps main's work beside another range", () => {
    assert.equal(callsOf("SPARKLINE", besideRows("A1:OFFSET(A1,SPARKLINE(A1:A2),0)")), 0);
    assert.equal(callsOf("ABS", besideRows('A1:OFFSET(A1,ABS("1/2")*0,0)')), 0);
    assert.equal(callsOf("REDUCE", besideRows("A1:OFFSET(A1,REDUCE(0,A1,LAMBDA(x,y,x+y)),0)")), 0);
    assert.equal(callsOf("SUM", besideRows("A1:OFFSET(A1,SUM(A13),0)")), 0);
    assert.equal(callsOf("NOT", "=SUM(A1:OFFSET(IF(NOT(FALSE),A1,A2),1,0))+SUM(A1:OFFSET(IF(NOT(FALSE),A1,A2),1,0))"), 2);
    assert.equal(callsOf("LHS", "=SUM(A1:OFFSET(IF(TRUE,A1),1,0))+SUM(REDUCE(1,A1,LHS))"), 0);
  });
});

describe("an OFFSET whose computed reference computedOffsetRule.ts permits (#638)", () => {
  it("answers as written out in a cell formula the evaluator normalizes before reading it", () => {
    expectAnswers(
      ["TAKE(A1:A2,1):", "B1:B3 B2:B4", "SINGLE(B2)", "@B2", "B:B", "1:1", "B1:B2:B3", "B1 : B2"].map((form) =>
        form.endsWith(":")
          ? [`=ROWS(${form}OFFSET(IF(TRUE,A3),0,0))`, answer(`=ROWS(${form}A3)`)]
          : [`=SUM(A1:OFFSET(IF(TRUE,A3),0,0),${form})`, answer(`=SUM(A1:A3,${form})`)],
      ),
    );
  });

  it("reads the formula's own cell (A13) as a reference only, as written out", () => {
    assert.deepEqual(answer("=ROWS(OFFSET(IF(TRUE,A13),0,0):A13)"), answer("=ROWS(A13:A13)"));
  });

  it("calls a logical function no more often than main where the range is reached", () => {
    assert.deepEqual(answer("=SUM(A1:OFFSET(IF(NOT(FALSE),A1,A2),1,0))"), answer("=SUM(A1:A2)"));
    assert.equal(callsOf("NOT", "=SUM(A1:OFFSET(IF(NOT(FALSE),A1,A2),1,0))"), 1);
    assert.equal(callsOf("NOT", "=OFFSET(IF(NOT(FALSE),A1,A2),0,0)"), 1);
  });

  // Each answer is origin/main's: these computed references answer no reference, so OFFSET's own evaluation answers.
  it("is left to OFFSET's own evaluation where its permitted reference names none", () => {
    expectAnswers([
      ["=SUM(A1:OFFSET(IFS(FALSE,A1),0,0))", "#N/A"],
      ["=SUM(A1:OFFSET(SWITCH(1,2,A1),0,0))", "#N/A"],
      ["=SUM(A1:OFFSET(IF(TRUE,unknown),0,0))", "#NAME?"],
      ["=COUNTBLANK(OFFSET(IF(FALSE,A1),0,0))", 0],
      ["=OFFSET(IFS(FALSE,A1),0,0)", "#N/A"],
    ]);
  });

  it("is not resolved in a call refused for its argument count, which reads no argument", () => {
    const refused = "=ABS(1,ROWS(A1:OFFSET(IF(NOT(FALSE),A1),1,0)))";
    assert.deepEqual(answer(refused), "#ERROR!");
    assert.equal(callsOf("NOT", refused), 0);
  });

  it(`answers as its reference written out, over generated references (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: COMPUTED_OFFSET_TRIALS }).forEach(() => {
      const [computed, written] = computedOffsetCase(random);
      assert.deepEqual(answer(computed), answer(written), `seed ${SEED}: ${computed}`);
    });
  });
});

const COMPUTED_OFFSET_TRIALS = 60;
// Past Excel's limit on nested calls.
const DEEP_NESTING = 3000;

/** `formula` resolved as the cell's own formula, with how often the reader was asked for a reference. */
function readsOfResolving(formula: string): { resolved: string; reads: number } {
  const asked = { reads: 0 };
  const referenceOf = (): null => {
    asked.reads += 1;
    return null;
  };
  return { resolved: resolveReferenceCalls(formula, { ...readsNothing, rootFormula: formula }, referenceOf), reads: asked.reads };
}
const COMPUTED_DEPTH = 3;
const EVEN_CHANCE = 0.5;
const CELLS = ["A1", "B2", "C3", "A4", "F1", "B5", "$C$2", "D$4"];
const PLAIN_MOVES = ["0", "1", "2"];
const PLACES: readonly ((end: string) => string)[] = [
  (end) => `SUM(${end}:F10)`,
  (end) => `SUM(A1:${end})`,
  (end) => `ROWS(${end}:F10)`,
  (end) => `COUNT(B1:${end})`,
  (end) => `COUNTBLANK(${end}:F10)`,
  (end) => `COLUMNS(A1:${end})`,
];
// Calculations naming the cell `cell` that decide by written values alone, as computedOffsetRule.ts permits.
const COMPUTING: readonly ((cell: string) => string)[] = [
  (cell) => `IF(TRUE,${cell})`,
  (cell) => `IF(FALSE,A9,${cell})`,
  (cell) => `CHOOSE(2,A9,${cell})`,
  (cell) => `SWITCH(2,1,A9,2,${cell})`,
  (cell) => `IFS(FALSE,A9,NOT(FALSE),${cell})`,
  (cell) => `IF(AND(TRUE,1<2),${cell})`,
  (cell) => `OFFSET(IF(OR(FALSE),A9,${cell}),0,0)`,
];

/** `cell` computed by up to COMPUTED_DEPTH nested calculations, each answering it. */
const computedCell = (random: Random, cell: string): string =>
  Array.from({ length: 1 + Math.trunc(random() * COMPUTED_DEPTH) }).reduce<string>((text) => pick(random, COMPUTING)(text), cell);

/** A move written plainly and as a choice of it. */
const moveOf = (random: Random): [string, string] => {
  const move = pick(random, PLAIN_MOVES);
  return [random() < EVEN_CHANCE ? move : `IF(TRUE,${move})`, move];
};

/** `cell` moved `rows` down and `cols` right, written as a plain address. */
function movedAddress(cell: string, rows: number, cols: number): string {
  const [, letters = "", digits = ""] = /^\$?([A-Z]+)\$?(\d+)$/.exec(cell) ?? [];
  return `${indexToColumn(columnToIndex(letters) + cols)}${Number(digits) + rows}`;
}

/** A formula reading an OFFSET range end whose reference is computed, and the same with the moved reference written out
 *  as an address, so neither side passes through OFFSET. */
function computedOffsetCase(random: Random): [string, string] {
  const [cell, place] = [pick(random, CELLS), pick(random, PLACES)];
  const [[rows, plainRows], [cols, plainCols]] = [moveOf(random), moveOf(random)];
  const written = movedAddress(cell, Number(plainRows), Number(plainCols));
  return [`=${place(`OFFSET(${computedCell(random, cell)},${rows},${cols})`)}`, `=${place(written)}`];
}
