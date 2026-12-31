// A cell whose formula is one LET, every INDIRECT in it naming a literal reference on its own sheet in a piece that
// draws nothing, binds a drawn choice or catcher as the reference it picks, as with that reference written in place
// of the INDIRECT (#990).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import type { ErrorPosition } from "../../src/engine/errorPositions.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { mayHoldDecisions, mayHoldLetDecisions } from "../../src/engine/heldDecisionVeto.ts";
import { pick, runSeededChecks } from "./seededRandom.ts";

// A1:A4 = 1, 2, blank, 4 and B1 the text "A1": the formula is written in A5. The issue's sheet holds 3 in A3.
const FORMULA_ROW = 4;
const BLANK_A3 = "";
const ISSUE_A3 = 3;
const FAILING_DRAW = 0.2;
const PASSING_DRAW = 0.7;
const LOW_DRAW = 0.1;
const SCRIPTS = [
  [FAILING_DRAW, PASSING_DRAW, LOW_DRAW],
  [PASSING_DRAW, FAILING_DRAW, PASSING_DRAW],
];

/** What a formula in A5 leaves from row 5 on (its spill included), the errors there by position, and its draws. */
interface Outcome {
  readonly rows: CellValue[][];
  readonly errors: ErrorPosition[];
  readonly draws: number;
}

/** The `Outcome` of `formula` in A5 while RAND answers `script` in turn. */
function answered(formula: string, script: readonly number[], a3: number | string = BLANK_A3): Outcome {
  return outcomeOf([[{ v: 1 }, { v: "A1" }], [{ v: 2 }], [{ v: a3 }], [{ v: 4 }], [{ v: formula }]], script);
}

/** The `Outcome` of the sheet `data` from row 5 on while RAND answers `script` in turn. */
function outcomeOf(data: { v: number | string }[][], script: readonly number[]): Outcome {
  const { answer, draws } = withScriptedDraws(script, () => new SpreadsheetEngine().calculate({ name: "S", data }));
  return { rows: answer.data.slice(FORMULA_ROW), errors: (answer.errorPositions ?? []).filter((at) => at.row >= FORMULA_ROW), draws };
}

/** The outcome of a formula answering #VALUE! alone in A5 after `draws` draws. */
const valueErrorAfter = (draws: number): Outcome => ({ rows: [["#VALUE!"]], errors: [{ row: FORMULA_ROW, col: 0, code: "#VALUE!" }], draws });

/** `[mayHoldDecisions(), mayHoldLetDecisions()]` at each draw while the sheet `data` calculates, RAND answering the
 *  failing draw. */
function flagsAtEachDraw(data: { v: number | string }[][]): boolean[][] {
  const held: boolean[][] = [];
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  functionRegistry.register({ ...rand, handler: () => (held.push([mayHoldDecisions(), mayHoldLetDecisions()]), FAILING_DRAW) });
  try {
    new SpreadsheetEngine().calculate({ name: "S", data });
  } finally {
    functionRegistry.register(rand);
  }
  return held;
}

/** `formula` with each `INDIRECT("ref")` written as `ref`. */
const writtenInPlace = (formula: string): string => formula.replace(/INDIRECT\("([$A-Z0-9:]+)"\)/g, "$1");

/** Asserts `formula` answers, spills, fails and draws as `expected` does, under each script. */
const answersAs = (formula: string, expected: string, where = formula): void =>
  SCRIPTS.forEach((script) => assert.deepEqual(answered(formula, script), answered(expected, script), `${where} under ${script.join(",")}`));

describe("a LET binding a drawn choice beside a literal INDIRECT", () => {
  const ISSUE_FORMULA = '=LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A1"))';
  // The calculator widens only the LET gates for a permitted cell; every other reader in it keeps the veto.
  it("draws with decisions held in LET bindings only", () => {
    assert.deepEqual(flagsAtEachDraw([[{ v: 1 }], [{ v: 2 }], [{ v: "" }], [{ v: 4 }], [{ v: ISSUE_FORMULA }]]), [[false, true]]);
  });

  it("reads an ASCII INDIRECT in any case", () => {
    const formula = '=LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+indirect("a1"))';
    answersAs(formula, "=LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+a1)");
    assert.deepEqual(answered(formula, [FAILING_DRAW]), { rows: [[7]], errors: [], draws: 1 });
  });

  it("answers the issue's rows", () =>
    [
      ['=LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A1"))', 1],
      ['=SUM(IFERROR(1/(RAND()>0.5),A2):A4)+INDIRECT("A1")', 1],
      ['=LET(d,A2,SUM(d:A4)+INDIRECT("A1"))', 0],
      ["=LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDEX(A1:A2,1))", 1],
    ].forEach(([formula = "", draws]) =>
      assert.deepEqual(answered(String(formula), [FAILING_DRAW], ISSUE_A3), { rows: [[10]], errors: [], draws }, String(formula)),
    ));

  it("binds IF, CHOOSE and catchers as with the reference written in place", () =>
    [
      'LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,CHOOSE(1+(RAND()>0.5),A2,A3),ROWS(d:A4)+INDIRECT("$A$1"))',
      'LET(d,IFNA(IF(RAND()<0.5,NA(),A2),A3),ISBLANK(d)+SUM(0+INDIRECT("A2")))',
      'LET(d,IFNA(IF(RAND()<0.5,NA(),A2),A3),SUM(d:A4)+INDIRECT("A1"))',
      'LET(e,0+INDIRECT("A1"),d,IFERROR(1/(RAND()>0.5),A2),SUM(A1:d)+e)',
      '(LET(d,IF(RAND()<0.5,A3,A1),COUNTBLANK(d)+INDIRECT("A2")))',
      'LET(d,IF(RAND()<0.5,A1,A2),TRANSPOSE(d:A4)*INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A2,LOG10),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IFNA(IF(RAND()<0.5,#N/A,A2),A3),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A1,A2),d:A4-INDIRECT("A4"))',
      'LET(d,IF(RAND()<0.5,(A1,A2),A3),SUM(d)+INDIRECT("A1"))',
      'LET(e,1*INDIRECT("A1"),d,IF(RAND()<0.5,A2,A3),f,A1,SUM(d:A4)+e+f)',
      'LET(d,IF(RAND()<0.5,A2,A1),SUM(d:A4)+INDIRECT("A1")+("\\"="x"))',
      // Spaces next to a LET or choice argument's separator, which the argument split trims, and two literal calls.
      'LET(d,IF(RAND()<0.5, A2,A3),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IFERROR(1/(RAND()>0.5), A2),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d, IF(RAND()<0.5,A2,A3) ,SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+INDIRECT("A1"))',
      // Each arithmetic operator after a call, and `#N/A` as a left operand, kept in COUNT so a lost binding still shows.
      'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")*2-INDIRECT("A2")/2+INDIRECT("A4")-1)',
      'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+COUNT(#N/A+INDIRECT("A1")))',
      'LET(_d.x,IF(RAND()^2<25%,A2,A3),SUM(_d.x:A4)+INDIRECT("A1")+("a"&"b"="ab"))',
      'LET(d,IF(RAND()+FALSE<0.5,A2,A3),SUM(d:A4)+false+INDIRECT("A1"))',
    ].forEach((formula) => answersAs(`=${formula}`, `=${writtenInPlace(formula)}`)));
});

describe("a formula outside the permit", () => {
  // Each reads as before: the LET binds the drawn choice's value, so its range end answers #VALUE! after as many draws.
  const OUTSIDE: readonly (readonly [string, number])[] = [
    ['LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4))+INDIRECT("A1")', 1],
    ['LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A"&1))', 1],
    ["LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT(B1))", 1],
    ['LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("Nope!A1"))', 1],
    ['LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT ("A1"))', 1],
    ['LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A1",TRUE))', 1],
    ['LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A1")+INDIRECT(B1))', 1],
    ['IF(RAND()<0.5,A1,A2)+LET(d,IF(RAND()<0.5,A3,A1),SUM(d:A4))+INDIRECT("A1")', 2],
    // A calculation or a second bound value that draws: the formula keeps the veto, so its draws would come otherwise.
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+SUM(RAND(),IF(RAND()<0.5,A1,A2))+INDIRECT("A1"))', 1],
    ['LET(e,INDIRECT("A1"),d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+SUM(RAND(),IF(RAND()<0.5,A1,A2))+e)', 1],
    ['LET(r,RAND(),d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+r+INDIRECT("A1"))', 2],
    // An INDIRECT in the drawing value: that piece keeps the veto.
    ['LET(d,IF(RAND()<0.5,A1,INDIRECT("A2")),SUM(d:A4))', 1],
    ['LET(d,IFERROR(1/(RAND()>0.5),INDIRECT("A2")),SUM(d:A4))', 1],
    // Arithmetic outside the permitted shape: a left operand ending in `%`, or spaces around the operator.
    ['LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+1%+INDIRECT("A1"))', 1],
    ['LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4) + INDIRECT("A1"))', 1],
    // A space inside a value or the calculation that no argument split trims, such as after a nested call's separator.
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4, 0)+INDIRECT("A1"))', 1],
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+SUM( A1))', 1],
    // An INDIRECT read otherwise than by arithmetic: beside `:`, a space, `@` or a reader, or bound alone.
    ['LET(e,INDIRECT("A1"):A2,d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+ISREF(e))', 1],
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+ISREF(@INDIRECT("A1")))', 1],
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+SUM(INDIRECT("A1:A3") A2:A4))', 1],
    // A draw handed to a helper by name in the calculation.
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+LET(g,IF(REDUCE(1,{100},RANDBETWEEN)<50,A1,A2),SUM(g:A4))+INDIRECT("A1"))', 4],
    ['LET(f,RANDBETWEEN,d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+LET(g,IF(REDUCE(1,{100},f)<50,A1,A2),SUM(g:A4))+INDIRECT("A1"))', 4],
    ['LET(NA,RAND,d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+SUM(NA(),IF(NA()<0.5,A1,A2))+INDIRECT("A1"))', 1],
    // A calculation calling a function outside the plain pieces: a reader of the veto, a sampler handed on.
    ['LET(d,IF(RAND()<0.5,A2,A4),SUM(d:A4)+IFNA(SUM(NA(),SORT(S!A1/0)),0)+INDIRECT("A1"))', 1],
    ['LET(d,IF(RAND()<1,A2,A4),SUM(d:A4)+REDUCE(1,{1},SAMPLE)+INDIRECT("A1"))', 1],
    // A name bound later aliasing a drawing call, and an error literal whose `!` reaches a reader of the veto.
    ['LET(d,IF(RAND()<0.5,A2,A3),COUNT,RAND,RAND,1,ROWS,IF,IF,1,SUM(d:A4)+SUM(COUNT(),ROWS(COUNT()<0.5,A2,A3))+INDIRECT("A1"))', 1],
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+COUNT(TRANSPOSE(1/0+#NUM!)))', 1],
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+SUM(#N/A,TRANSPOSE(1/0+#NUM!)))', 1],
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+#SPILL!+INDIRECT("A1"))', 1],
    ['LET(d,IF(RAND()<1,A2,#NAME?),SUM(d:A4)+INDIRECT("A1"))', 1],
    // A one-cell range named in text, and a draw the choice defers.
    ['LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+COUNTIF(0+INDIRECT("A1:A1"),1))', 1],
    ['LET(d,IF(IF(TRUE,IFERROR(SUM(RAND(),IF(RAND()<0.5,A1,A2)),A3),1)>2,A1,A2),SUM(d:A4)+INDIRECT("A1"))', 2],
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+ISREF(+INDIRECT("A1")))', 1],
    ['LET(e,INDIRECT("A1"),d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+e)', 1],
    // A nested LET or a function chosen in the drawing value.
    ['LET(z,LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+SUM(RAND(),IF(RAND()<0.5,A1,A2))),SUM(z)+INDIRECT("A1"))', 1],
    ['LET(z,LET(f,IF(RAND()<0.5,ABS,SIGN),d,IF(RAND()<0.5,A1,A2),SUM(d:A4)),SUM(z)+INDIRECT("A1"))', 1],
    // A spelling that folds to INDIRECT but is no call of it.
    ['LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+IFERROR(ıNDIRECT("A1"),0))', 1],
  ];

  it("binds a chosen function unread, as before", () =>
    [
      'LET(f,IF(RAND()<0.5,ABS,SIGN),1+INDIRECT("A1"))',
      'LET(f,ABS,z,IF(RAND()<0.5,f,A1),1+INDIRECT("A1"))',
      'LET(f,LAMBDA(x,x),z,IF(RAND()<0.5,f,A1),1+INDIRECT("A1"))',
    ].forEach((formula) => SCRIPTS.forEach((script) => assert.deepEqual(answered(`=${formula}`, script), { rows: [[2]], errors: [], draws: 0 }, formula))));

  it("binds the choice's value as before", () =>
    OUTSIDE.forEach(([formula, draws]) => SCRIPTS.forEach((script) => assert.deepEqual(answered(`=${formula}`, script), valueErrorAfter(draws), formula))));
});

describe("a cell read while a LET is bound", () => {
  // A5 keeps the veto (INDIRECT of a cell); B6, read for its first binding, is permitted. B6's scope must not outlive it.
  it("leaves the reading cell its own veto", () =>
    SCRIPTS.forEach((script) => {
      const data = [
        [{ v: 1 }, { v: "A1" }],
        [{ v: 2 }],
        [{ v: BLANK_A3 }],
        [{ v: 4 }],
        [{ v: "=LET(z,B6+0,d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT(B1)+z)" }],
        [{ v: "" }, { v: '=LET(q,A1,q+INDIRECT("A1"))' }],
      ];
      assert.deepEqual(outcomeOf(data, script).rows[0]?.[0], "#VALUE!", script.join(","));
    }));
  // A5 is permitted and reads B6, a drawing cell holding its decisions; A5's LET gate must survive B6's scope.
  it("leaves a permitted reading cell its LET gate", () => {
    const a5 = (calculation: string): { v: number | string }[][] => [
      [{ v: 1 }],
      [{ v: 2 }],
      [{ v: BLANK_A3 }],
      [{ v: 4 }],
      [{ v: `=LET(z,B6+0,d,IF(RAND()<0.5,A2,A3),${calculation}+z)` }],
      [{ v: "" }, { v: "=RAND()" }],
    ];
    const permitted = a5('SUM(d:A4)+INDIRECT("A1")');
    assert.deepEqual(flagsAtEachDraw(permitted), [
      [true, true],
      [false, true],
    ]);
    SCRIPTS.forEach((script) => assert.deepEqual(outcomeOf(permitted, script), outcomeOf(a5("SUM(d:A4)+A1"), script), script.join(",")));
  });
});

// Drawn choices and catchers a LET binds, the bodies reading them, and literal INDIRECT calls beside them.
const BINDINGS = [
  "IFERROR(1/(RAND()>0.5),A2)",
  "IFNA(IF(RAND()<0.5,NA(),A2),A3)",
  "IF(RAND()<0.5,A1,A2)",
  "CHOOSE(RANDBETWEEN(1,2),A2,A3)",
  "IFS(RAND()<0.5,A1,TRUE,A2)",
  "SWITCH(RANDBETWEEN(1,2),1,A1,A2)",
  "IF(RAND()<0.5,A3,A1)",
  "IFERROR(IF(RAND()<0.5,1/0,A1),A2)",
  "IF(RAND()<0.5,A2)",
];
const BODIES = ["SUM(d:A4)", "ROWS(d:A4)", "SUM(A1:d)", "ISBLANK(d)", "COUNT(d)", "ISREF(d)", "COUNTBLANK(d)", "SUM(d:A4,d)"];
const INDIRECTS = ['0+INDIRECT("A1")', '1*INDIRECT("$A$1")', 'SUM(0+INDIRECT("A2"))', '2*INDIRECT("A3")'];
const SHAPES: readonly ((binding: string, body: string, indirect: string) => string)[] = [
  (binding, body, indirect) => `LET(d,${binding},${body}+${indirect})`,
  (binding, body, indirect) => `LET(e,${indirect},d,${binding},${body}+e)`,
  (binding, body, indirect) => `LET(d,${binding},${body}-${indirect})`,
  (binding, body, indirect) => `LET(d,${binding},e,${indirect},f,A1,${body}+e+f)`,
  (binding, body, indirect) => `(LET(d,${binding},${body}*${indirect}))`,
];
const GENERATED_BASE_SEED = 990;
const GENERATED_SEEDS = 60;

describe("generated LETs beside a literal INDIRECT", () => {
  it("answer and draw as with each reference written in place", () =>
    runSeededChecks(GENERATED_BASE_SEED, GENERATED_SEEDS, [
      function writtenInPlaceAlike(random, where) {
        const formula = pick(random, SHAPES)(pick(random, BINDINGS), pick(random, BODIES), pick(random, INDIRECTS));
        answersAs(`=${formula}`, `=${writtenInPlace(formula)}`, `${where}: ${formula}`);
      },
    ]));
});
