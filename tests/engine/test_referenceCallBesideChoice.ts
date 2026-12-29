// A range ending in OFFSET, INDIRECT or INDEX answers its reference when the call's own arguments hold a choosing call
// or LET (#346). The generated check: such a range answers as its spelling with each choosing call written as the value
// it answers. Rerun with CHOICE_ARGUMENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { closingBracket, closingBrackets, referenceCallAnswer, resolveReferenceCalls } from "../../src/engine/referenceCalls.ts";
import { codeUnits } from "../../src/engine/codeUnits.ts";
import { resolveChoiceRanges } from "../../src/engine/choiceRanges.ts";
import { cellAt } from "./cellAccess.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { columnToIndex, indexToColumn } from "../../src/engine/parser.ts";
import { B2_A11, GRID, answer, expectAnswers } from "./passedReferenceSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const DRAWS = 4;
const DRAW_TOLERANCE = 1e-9;
// main's answer, with the choosing call in place: RANDBETWEEN handed to REDUCE draws in written order.
const DRAWN_BY_NAME = 130;
const TRIALS = 400;
const SEED = Number(process.env["CHOICE_ARGUMENT_SEED"] ?? Date.now() % 1_000_000);
const BRACKET_PIECES = ["(", ")", "A", ","];
const BRACKET_TEXT_LENGTH = 24;
const SEPARATOR = "|";

/** The first draws of a formula's calculation, in order. */
const draws = (): number[] =>
  String(answer(`=${Array.from({ length: DRAWS }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`))
    .split(SEPARATOR)
    .map(Number);

/** For each formula, how many draws its calculation takes before a RAND() written after it. */
function expectDrawsBefore(cases: readonly (readonly [string, number])[]): void {
  const sequence = draws();
  cases.forEach(([formula, count]) => {
    const next = Number(
      String(answer(`=${formula}&"${SEPARATOR}"&RAND()`))
        .split(SEPARATOR)
        .at(-1),
    );
    assert.equal(sequence.indexOf(next), count, formula);
  });
}

describe("a reference call whose arguments hold a choosing call, beside the range operator", () => {
  it("answers the range its spelling without the choosing call answers", () => {
    expectAnswers([
      ["=ROWS((S!A1):OFFSET(A1,IF(TRUE,11),0))", 12],
      ["=ROWS(S!A1:OFFSET(A1,IF(TRUE,11),0))", 12],
      ["=ROWS((A1):OFFSET(A1,IF(TRUE,11),0))", 12],
      ["=ROWS(A1:OFFSET(A1,IF(TRUE,9),0))", 10],
      ["=ROWS(OFFSET(A1,IF(TRUE,11),0):(S!A1))", 12],
      ["=ROWS((S!A1):OFFSET(A1,ROWS(A1:IFERROR(A11,1)),0))", 12],
      ["=ROWS((S!A1):OFFSET(A1,ROWS(A1:IFERROR(B2,1)),0))", 3],
      ["=SUM(A1:OFFSET(A1,IF(TRUE,1),0))", 12],
      ["=SUM(A1:OFFSET(A1,LET(y,1,y),0))", 12],
      ["=SUM(A1:INDEX(A1:A12,IF(TRUE,2)))", 12],
      ['=ROWS(A1:INDIRECT(IF(TRUE,"A10")))', 10],
      ['=ROWS((S!A1):INDIRECT(CHOOSE(1,"A12")))', 12],
      ["=COLUMNS((S!A1):OFFSET(A1,0,IF(TRUE,3)))", 4],
      ["=AREAS((S!A1):OFFSET(A1,IF(TRUE,11),0))", 1],
      ["=ROWS((Sheet2!A1):OFFSET(Sheet2!A1,IF(TRUE,1),0))", 2],
      ["=SUM(A1:OFFSET(A1,IF(TRUE,1),0))+IF(TRUE,0,1)", 12],
    ]);
  });

  it("is still resolved inside a branch only when that branch is taken", () => {
    expectAnswers([
      ["=IF(TRUE,ROWS(A1:OFFSET(A1,IF(TRUE,11),0)),0)", 12],
      ["=IF(FALSE,ROWS(A1:OFFSET(A1,1/0,0)),5)", 5],
      ['=IF(FALSE,INDIRECT("Z"&1/0),1)', 1],
    ]);
  });
});

describe("a reference call a choosing call answers, beside the range operator", () => {
  it("answers the reference the call names, a blank cell included, as the cell written in its place", () => {
    expectAnswers([
      ["=SUM(B2:CHOOSE(1,OFFSET(A11,0,0),B1))", B2_A11],
      ['=SUM(B2:IF(TRUE,INDIRECT("A11"),B1))', B2_A11],
      ["=SUM(B2:CHOOSE(1,OFFSET(A10,0,0),B1))", B2_A11],
      ['=SUM(B2:IF(TRUE,INDIRECT("A10"),B1))', B2_A11],
      ["=SUM(CHOOSE(2,B1,OFFSET(A11,0,0)):B2)", B2_A11],
      ["=SUM(B2:IF(TRUE,IF(TRUE,offset(a11,0,0))))", B2_A11],
      ["=SUM((B2):SWITCH(1,1,OFFSET(A11,0,0)))", B2_A11],
      ["=COUNTBLANK(A11:IFS(TRUE,OFFSET(A11,0,0,2,2)))", 4],
      ['=ROWS(B2:IF(FALSE,B1,INDIRECT("A11")))', 10],
      ["=SUM(B2:IF(TRUE,OFFSET(INDEX(A1:A12,11),0,0)))", B2_A11],
    ]);
  });

  it("answers the error the call answers, and #VALUE! for a reference on another sheet", () => {
    expectAnswers([
      ["=SUM(B2:CHOOSE(1,OFFSET(A1,-5,0),B1))", "#REF!"],
      ['=SUM(B2:IF(TRUE,INDIRECT("ZZ"),B1))', "#REF!"],
      ["=SUM(A1:IF(TRUE,OFFSET(IF(TRUE,1/0),0,0)))", "#DIV/0!"],
      ['=SUM(A1:IF(TRUE,OFFSET(INDIRECT("ZZ"),0,0)))', "#REF!"],
      ['=SUM(A1:IF(TRUE,INDIRECT("Missing!A1")))', "#REF!"],
      ['=SUM(IF(TRUE,INDIRECT("Missing!A1")):A1)', "#REF!"],
      ['=SUM(IF(TRUE,INDIRECT("Sheet2!A1")):A1)', "#VALUE!"],
      ['=SUM(B2:IF(TRUE,INDIRECT("Sheet2!A1"),B1))', "#VALUE!"],
      ["=SUM(B2:CHOOSE(1,OFFSET(Sheet2!A1,0,0),B1))", "#VALUE!"],
      ["=SUM(B2:CHOOSE(1,OFFSET(A11,0,0)+0,B1))", "#VALUE!"],
    ]);
  });

  it("reads only a whole OFFSET or INDIRECT call as one naming a reference", () => {
    const valueOf = (text: string): number | string => (text.startsWith('"') ? text.slice(1, -1) : Number(text));
    const context = { getCellValue: () => 0, getRangeValues: () => [], evaluateFormula: valueOf };
    assert.equal(referenceCallAnswer("OFFSET(A1,1,0)", context), "A2");
    assert.equal(referenceCallAnswer('indirect("B3")', context), "B3");
    assert.equal(referenceCallAnswer('INDIRECT("Missing!A1")', { ...context, sheetNames: ["S"] }), "#REF!");
    assert.equal(referenceCallAnswer("OFFSET(A1,RAND(),0)", context), null);
    ["OFFSET(A1,1,0)+0", "OFFSET(A1,1,0):B2", "A1", "SUM(A1)", "INDEX(A1:A3,2)", "(OFFSET(A1,1,0))", "OFFSET(A1,1,0", ""].forEach((text) =>
      assert.equal(referenceCallAnswer(text, context), null, text),
    );
  });

  it("leaves a call that draws to its written turn, as on main, and takes no draw from a fallback left unused", () => {
    expectAnswers([
      ["=SUM(B2:IF(TRUE,OFFSET(A1,INT(RAND()*2)+9,0)))", "#VALUE!"],
      ["=SUM(B2:CHOOSE(1,OFFSET(A1,9,0),OFFSET(A1,RAND(),0)))", "#VALUE!"],
    ]);
    expectDrawsBefore([
      ["XLOOKUP(1,A1:A2,B1:B2,SUM(A1:IF(TRUE,OFFSET(A1,INT(RAND()*10),0))))", 0],
      ['SUM(FILTER(A1:A2,A1:A2>0,SUM(A1:IF(TRUE,INDIRECT("A"&RANDBETWEEN(1,9))))))', 0],
      ["XLOOKUP(1,A1:A2,B1:B2,SUM(A1:IF(TRUE,OFFSET(A1,REDUCE(1,{9},RANDBETWEEN),0))))", 0],
      ['SUM(FILTER(A1:A2,A1:A2>0,SUM(A1:IF(TRUE,INDIRECT("A"&REDUCE(1,{9},RANDBETWEEN))))))', 0],
    ]);
    const [first, second, third] = draws();
    const rows = Math.trunc((second ?? 0) * 10) + 1;
    assert.equal(answer('=RAND()&"|"&ROWS(A1:IF(TRUE,OFFSET(A1,INT(RAND()*10),0)))&"|"&RAND()'), `${first}|${rows}|${third}`);
  });
});

describe("a chosen reference call handing a draw to a helper by name", () => {
  it("leaves a call handing a draw to a helper by name to its written turn, so a RAND before it takes the first draw", () => {
    const [first] = draws();
    ["OFFSET(A1,REDUCE(1,{9},RANDBETWEEN),0)", 'INDIRECT("A"&REDUCE(1,{9},RANDBETWEEN))'].forEach((call) => {
      const leading = String(answer(`=RAND()&"|"&ROWS(A1:IF(TRUE,${call}))`)).split(SEPARATOR)[0];
      assert.equal(Number(leading), first, call);
    });
  });
});

describe("a chosen reference call in an argument read only when needed", () => {
  it("reads nothing of a fallback left unused, the formula's own cell included, and resolves one that is used", () => {
    expectAnswers([
      ['=XLOOKUP(1,A1:A2,B1:B2,SUM(A1:IF(TRUE,OFFSET(A1,INDIRECT("A13"),0))))', 2],
      ["=XLOOKUP(1,A1:A2,B1:B2,SUM(A1:IF(RAND()>0,INDIRECT(A13),A2)))", 2],
      ["=SUM(FILTER(A1:A2,A1:A2>0,SUM(A1:IF(TRUE,INDIRECT(A13)))))", 12],
      ["=ISOMITTED(ROWS(A1:IF(TRUE,INDIRECT(A13))))", false],
      ["=XLOOKUP(99,A1:A2,B1:B2,SUM(A1:IF(TRUE,OFFSET(A1,1,0))))", 12],
    ]);
  });

  it("reads nothing of another reference call in a fallback left unused, the choosing call taken or not", () => {
    const chooser = "ROWS(A1:IF(TRUE,OFFSET(A1,0,0)))";
    const fallbacks = ["SUM(OFFSET(A1,A13,0))", "SUM(A1:INDIRECT(A13))", "SUM(A1:INDEX(A1:A2,A13))", "SUM(TRIMRANGE(A1:A2,A13))"];
    expectAnswers([
      ...fallbacks.map((fallback): [string, number] => [`=XLOOKUP(${chooser},A1:A2,B1:B2,${fallback})`, 2]),
      [`=SUM(FILTER(A1:A2,A1:A2>=${chooser},SUM(OFFSET(A1,A13,0))))`, 12],
    ]);
  });
});

describe("a chosen reference call beside other reference calls the choosing call kept in their turn", () => {
  const chosen = "ROWS(A1:IF(TRUE,OFFSET(A1,0,0)))";

  it("leaves another call that draws, used or not, to its written turn", () => {
    const [first] = draws();
    const sum = Number(answer(`=SUM(${chosen},RAND(),OFFSET(A1,INT(RAND()*2),0))`));
    assert.ok(Math.abs(sum - Math.trunc(sum) - (first ?? 0)) < DRAW_TOLERANCE, String(sum));
    expectDrawsBefore(
      ["OFFSET(A1,RAND(),0)", 'INDIRECT("A"&RANDBETWEEN(1,9))', "OFFSET(A1,REDUCE(1,{9},RANDBETWEEN),0)"].map(
        (fallback) => [`XLOOKUP(${chosen},A1:A2,B1:B2,${fallback})`, 0] as const,
      ),
    );
  });

  it("leaves a choosing call that draws to its written turn, with the calls beside it", () => {
    const context = { getCellValue: () => 0, getRangeValues: () => [], evaluateFormula: (text: string) => (text.startsWith('"') ? text.slice(1, -1) : true) };
    ["OFFSET(A2,0,0)", 'INDIRECT("A2")'].forEach((call) => {
      const drawn = `SUM(ROWS(A1:IF(RAND()>0,${call},A3)))`;
      assert.equal(resolveChoiceRanges(drawn, context), drawn, call);
      assert.notEqual(resolveChoiceRanges(drawn.replace("RAND()>0", "TRUE"), context), drawn.replace("RAND()>0", "TRUE"), call);
    });
  });

  it("leaves an outer OFFSET whose reference a call computes to answer its error", () => {
    expectAnswers([
      [`=OFFSET(INDEX(1/0,1),${chosen},0)`, "#DIV/0!"],
      [`=OFFSET(INDEX({1,2},1,3),${chosen},0)`, "#REF!"],
      [`=OFFSET(INDEX(NA(),1),${chosen},0)`, "#N/A"],
      [`=SUM(A1:OFFSET(INDEX(1/0,1),${chosen},0))`, "#DIV/0!"],
    ]);
  });
});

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

// A context any read of which fails the test.
const readsNothing = {
  getCellValue: () => assert.fail("read"),
  getRangeValues: () => assert.fail("read"),
  evaluateFormula: () => assert.fail("evaluated"),
};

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

  it("answers as written out beside a choice ending in a cell", () => {
    expectAnswers([
      ["=SUM(A1:OFFSET(IF(TRUE,A3),0,0),A1:IF(TRUE,A2))", answer("=SUM(A1:A3,A1:IF(TRUE,A2))")],
      ["=SUM(OFFSET(IF(TRUE,A3),0,0):CHOOSE(1,A4))", answer("=SUM(A3:CHOOSE(1,A4))")],
    ]);
  });

  it("keeps main's answer for a call spelled outside ASCII, and leaves a deeply nested formula as written", () => {
    expectAnswers([["=SUM(A1:OFFSET(IF(TRUE,A2,ıF(TRUE,A13)),0,0))", "#VALUE!"]]);
    const deep = `SUM(A1:OFFSET(IF(TRUE,A2,${"(".repeat(DEEP_NESTING)}A1${")".repeat(DEEP_NESTING)}),0,0))`;
    assert.equal(
      resolveReferenceCalls(deep, readsNothing, () => null),
      deep,
    );
  });
});

describe("an OFFSET whose computed reference computedOffsetRule.ts permits (#638)", () => {
  it("reads the formula's own cell (A13) as a reference only, as written out", () => {
    assert.deepEqual(answer("=ROWS(OFFSET(IF(TRUE,A13),0,0):A13)"), answer("=ROWS(A13:A13)"));
  });

  it("calls a logical function no more often than main where the range is reached", () => {
    const twice = "=SUM(A1:OFFSET(IF(NOT(FALSE),A1,A2),1,0))+SUM(A1:OFFSET(IF(NOT(FALSE),A1,A2),1,0))";
    assert.deepEqual(answer(twice), answer("=SUM(A1:A2)+SUM(A1:A2)"));
    assert.equal(callsOf("NOT", twice), 2);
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

  it("runs what follows a corrected range as the formula written out does", () => {
    const [computed, written] = ["=SUM(A1:OFFSET(IF(TRUE,A1),1,0))+SUM(REDUCE(1,A1,LHS))", "=SUM(A1:A2)+SUM(REDUCE(1,A1,LHS))"];
    assert.equal(callsOf("LHS", computed), callsOf("LHS", written));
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
const COMPUTED_DEPTH = 3;
const EVEN_CHANCE = 0.5;
const CELLS = ["A1", "B2", "C3", "A4", "F1", "B5", "$C$2", "D$4"];
const PLAIN_MOVES = ["0", "1", "2"];
const PLACES: readonly ((end: string) => string)[] = [
  (end) => `SUM(${end}:F10)`,
  (end) => `SUM(A1:${end})`,
  (end) => `ROWS(${end}:F10)`,
  (end) => `COUNT(B1:${end})`,
  (end) => `SUM(${end}:F10)+IF(TRUE,0)`,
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

describe("a reference call left for the piece holding it, or for its own evaluation", () => {
  it("leaves an OFFSET whose reference a call computes to OFFSET's own evaluation, as on main", () => {
    expectAnswers([
      ["=OFFSET(INDEX(1/0,1),IF(TRUE,0),0)", "#DIV/0!"],
      ["=OFFSET(INDEX({1,2},1,3),IF(TRUE,0),0)", "#REF!"],
      ["=SUM(A1:OFFSET(INDEX(1/0,1),IF(TRUE,0),0))", "#DIV/0!"],
      ["=SUM(OFFSET(INDEX(1/0,1),OFFSET(A1,IF(TRUE,0),0),0))", "#DIV/0!"],
      ["=SUM(OFFSET(INDEX(1/0,1),SUM(A1:INDEX(A1:A3,IF(TRUE,1))),0))", "#DIV/0!"],
      ['=SUM(OFFSET(INDEX(1/0,1),INDIRECT(IF(TRUE,"A1")),0))', "#DIV/0!"],
      ['=SUM(A1:OFFSET(INDIRECT("A1"),IF(TRUE,1),0))', "#VALUE!"],
      ["=OFFSET(IF(TRUE,1/0),0,0)", "#DIV/0!"],
      ["=OFFSET(LET(x,#DIV/0!,x),0,0)", "#DIV/0!"],
      ["=SUM(A1:OFFSET(IF(TRUE,1/0),0,0))", "#DIV/0!"],
      ["=OFFSET(SWITCH(1,1,#N/A),0,0)", "#N/A"],
      ["=OFFSET(IF(TRUE,5),0,0)", "#VALUE!"],
      ['=OFFSET(LET(x,"a",x),0,0)', "#VALUE!"],
      ["=OFFSET(INDEX(IF(TRUE,A1:A3),2),1,0)", "#VALUE!"],
      ["=OFFSET(IF(TRUE,A1),1,0)", 11],
      ["=ROWS(A1:OFFSET(IF(TRUE,A1),1,0))", 2],
      ["=OFFSET(IF(TRUE,A1),0,0,IF(RAND()<0.5,0,0))", "#REF!"],
      ["=OFFSET(IF(RAND()<0.5,5,A1),0,0)", "#VALUE!"],
    ]);
  });

  it("is resolved ahead, its choosing call evaluated, where it stands inside none", () => {
    const evaluated: string[] = [];
    const context = {
      getCellValue: () => 0,
      getRangeValues: () => [],
      evaluateFormula: (text: string) => {
        evaluated.push(text);
        return text === "IF(TRUE,1)" ? 1 : Number(text);
      },
    };
    assert.equal(resolveReferenceCalls("SUM(A1:OFFSET(A1,IF(TRUE,1),0))", context), "SUM(A1:A2)");
    assert.deepEqual(evaluated, ["IF(TRUE,1)", "0"]);
  });
});

describe("text the resolver leaves unread beside a choosing call", () => {
  it("reads nothing for a call an argument read only when needed holds, in either pass", () => {
    [
      "IF(FALSE,SUM(A1:INDEX(A1:A3,2)),1)",
      "IF(FALSE,A1:OFFSET(A1,1,0),1)",
      "IFS(FALSE,A1:INDIRECT(A9),TRUE,1)",
      "LET(x,A1,ROWS(A1:OFFSET(x,1,0)))",
      "SUM(MAP(A1:A2,LAMBDA(r,ROWS(A1:OFFSET(r,1,0)))))",
      "XLOOKUP(1,A1:A2,A1:A2,A1:INDEX(A1:A3,2))+IF(TRUE,0)",
      "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,1,0))+IF(TRUE,0)",
      "SUM(FILTER(A1:A2,A1:A2>0,A1:INDEX(A1:A3,2)))+IF(TRUE,0)",
      "ROWS(A1:OFFSET(IF(TRUE,A1),1,0))",
      "ROWS(A1:OFFSET(LET(x,A1,x),1,0))",
      "SUM(REDUCE(1,{100},RANDBETWEEN),OFFSET(A1,REDUCE(1,{9},RANDBETWEEN),IF(TRUE,0)))",
      "SUM(MAP({1},NOW),A1:OFFSET(A1,IF(TRUE,1),0))",
      "SUM(LET(f,RANDBETWEEN,REDUCE(1,{100},f)),A1:OFFSET(A1,IF(TRUE,1),0))",
      "SUM(REDUCE(1,{100},(RANDBETWEEN)),A1:OFFSET(A1,IF(TRUE,1),0))",
    ].forEach((formula) => assert.equal(resolveReferenceCalls(formula, readsNothing), formula, formula));
  });
});

describe("the resolver's two passes", () => {
  const answersOne = { getCellValue: () => 0, getRangeValues: () => [], evaluateFormula: () => 1 };

  it("holds a lazy argument in the second pass once the first has taken the formula's only choosing call", () => {
    const formula = "XLOOKUP(ROWS(A1:INDEX(A1:A3,IF(TRUE,1))),A1:A2,A1:A2,OFFSET(A1,1,0))";
    assert.equal(resolveReferenceCalls(formula, answersOne), "XLOOKUP(ROWS(A1:A1),A1:A2,A1:A2,OFFSET(A1,1,0))");
  });

  it(`finds each call's closing bracket as closingBracket does, at every position (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const texts = Array.from({ length: TRIALS }, () =>
      Array.from({ length: 1 + Math.trunc(random() * BRACKET_TEXT_LENGTH) }, () => pick(random, BRACKET_PIECES)).join(""),
    );
    texts.forEach((text) => {
      const closes = closingBrackets(text);
      codeUnits(text).forEach((char, at) => assert.equal(closes[at], char === "(" ? closingBracket(text, at) : -1, `${text} at ${at}`));
    });
  });
});

describe("draws read by a reference call beside a choosing call", () => {
  it("reads no draw ahead: an unused if_empty, if_not_found or ISOMITTED argument, or one behind a failing base", () => {
    expectDrawsBefore([
      ["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,IF(TRUE,RAND()),0))", 0],
      ["XLOOKUP(1,{1,2},{1,2},OFFSET(A1,IF(TRUE,RAND()),0))", 0],
      ["SUM(FILTER(A1:A2,A1:A2>0,OFFSET(A1,IF(TRUE,RAND()),0)))", 0],
      ["SUM(FILTER({1,2},{TRUE,TRUE},OFFSET(A1,IF(TRUE,RAND()),0)))", 0],
      ["XLOOKUP(1,A1:A2,A1:A2,A1:INDEX(A1:A3,IF(TRUE,RAND()*3)))", 0],
      ['XLOOKUP(1,A1:A2,A1:A2,INDIRECT(IF(TRUE,"A"&RANDBETWEEN(1,3))))', 0],
      ["ISERROR(OFFSET(IF(TRUE,1/0),1,0,OFFSET(A1,RAND(),0)))", 0],
      ["ISERROR(INDIRECT(IF(TRUE,1/0),OFFSET(A1,RAND(),0)))", 0],
      ["ISOMITTED(OFFSET(A1,IF(TRUE,RAND()),0))", 0],
      ["ISOMITTED(A1:INDEX(A1:A3,IF(TRUE,RAND()*0+1)))", 0],
      ["ROWS(A1:INDEX((A1:A3),IF(RAND()<0.5,0,2)))", 1],
      ["XLOOKUP(ROWS(A1:INDEX(A1:A3,IF(TRUE,1))),A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 0],
    ]);
  });

  it("reads a draw in a reference call in its written order", () => {
    const [first, second] = draws();
    const picked = Math.trunc(second * 2) === 1 ? 11 : 1;
    assert.equal(answer("=SUM(RAND(),OFFSET(A1,IF(TRUE,INT(RAND()*2)),0))"), first + picked);
    assert.equal(answer("=(SUM(A1:INDEX(A1:A3,IF(TRUE,1)),RAND(),OFFSET(A1,INT(RAND()*2),0)))"), 1 + first + picked);
    assert.equal(answer("=SUM(REDUCE(1,{100},RANDBETWEEN),OFFSET(A1,REDUCE(1,{9},RANDBETWEEN),IF(TRUE,0)))"), DRAWN_BY_NAME);
    [
      "=SUM(REDUCE(1,{100},RANDBETWEEN),OFFSET(A1,REDUCE(1,{9},RANDBETWEEN),IF(TRUE,0,LET(randbetween,0,randbetween))))",
      "=SUM(LET(randbetween,REDUCE(1,{100},RANDBETWEEN),randbetween),OFFSET(A1,LET(randbetween,REDUCE(1,{9},RANDBETWEEN),randbetween),IF(TRUE,0)))",
    ].forEach((formula) => assert.equal(answer(formula), DRAWN_BY_NAME, formula));
  });
});

// Each argument spelling with the value it answers; INDEX's positions skip LET, which may answer an array there.
const WRAPS: readonly ((value: string) => string)[] = [
  (value) => value,
  (value) => `IF(TRUE,${value})`,
  (value) => `IF(FALSE,0,${value})`,
  (value) => `CHOOSE(1,${value})`,
  (value) => `IFERROR(${value},0)`,
  (value) => `IFNA(${value},0)`,
  (value) => `SWITCH(1,1,${value})`,
  (value) => `IFS(TRUE,${value})`,
  (value) => `LET(y,${value},y)`,
];
const INDEX_WRAPS = WRAPS.slice(0, -1);
const LEFT_ENDS = ["A1", "(A1)", "S!A1", "(S!A1)", "B2", "$A$1", "A1:B2", "(S!B2)"];
const CONSUMERS = ["ROWS", "COLUMNS", "SUM", "AREAS", "COUNTA", "COUNTBLANK", "ISREF", "MAX"];
const [STEPS, ROW_PLACES, HEIGHTS] = [
  ["0", "1", "2"],
  ["0", "1", "2", "9", "11"],
  ["1", "2", "3"],
];

interface Spelling {
  readonly written: string;
  readonly plain: string;
}

const spelled = (random: Random, value: string, wraps = WRAPS): Spelling => ({ written: pick(random, wraps)(value), plain: value });
const joined = (name: string, args: readonly Spelling[]): Spelling => ({
  written: `${name}(${args.map((arg) => arg.written).join(",")})`,
  plain: `${name}(${args.map((arg) => arg.plain).join(",")})`,
});
const fixed = (text: string): Spelling => ({ written: text, plain: text });

function referenceCall(random: Random): Spelling {
  const kind = pick(random, ["OFFSET", "INDEX", "INDIRECT"]);
  if (kind === "INDIRECT") return joined(kind, [spelled(random, `"${pick(random, ["A10", "A12", "B3", "C1"])}"`)]);
  if (kind === "INDEX")
    return joined(kind, [fixed("A1:C12"), spelled(random, pick(random, ROW_PLACES), INDEX_WRAPS), spelled(random, pick(random, STEPS), INDEX_WRAPS)]);
  const base = fixed(pick(random, ["A1", "B2", "S!A1"]));
  return joined(kind, [base, spelled(random, pick(random, ROW_PLACES)), spelled(random, pick(random, STEPS)), spelled(random, pick(random, HEIGHTS))]);
}

function rangeFormula(random: Random): Spelling {
  const [left, call, consumer] = [pick(random, LEFT_ENDS), referenceCall(random), pick(random, CONSUMERS)];
  const callFirst = random() < 1 / 2;
  const range = (text: string): string => (callFirst ? `${text}:${left}` : `${left}:${text}`);
  return { written: `=${consumer}(${range(call.written)})`, plain: `=${consumer}(${range(call.plain)})` };
}

const FORMULA_COLUMN = 9;

/** What each formula answers on sheet S, written in a column no reference here reaches, beside a Sheet2. */
function answers(formulas: readonly string[]): CellValue[] {
  const rows = Math.max(GRID.length, formulas.length);
  const data = Array.from({ length: rows }, (_, row) => [
    ...Array.from({ length: FORMULA_COLUMN }, (_cell, col) => GRID[row]?.[col] ?? { v: "" }),
    { v: formulas[row] ?? "" },
  ]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data },
    { name: "Sheet2", data: [[{ v: 5 }]] },
  ]);
  assert.ok(sheet, "the sheet is calculated");
  return formulas.map((_, row) => cellAt(sheet.data, row, FORMULA_COLUMN));
}

describe("generated: a range ending in a reference call with choosing calls in its arguments", () => {
  const seed = SEED;
  it(`answers as its spelling without them (seed ${seed})`, () => {
    const random = seededRandom(seed);
    const cases = Array.from({ length: TRIALS }, () => rangeFormula(random));
    const values = answers(cases.flatMap(({ written, plain }) => [written, plain]));
    cases.forEach(({ written }, at) => assert.deepEqual(values[2 * at], values[2 * at + 1], `seed ${seed}: ${written}`));
  });
});
