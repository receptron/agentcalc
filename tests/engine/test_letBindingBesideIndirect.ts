// A cell whose formula is one LET, every INDIRECT in it naming a literal reference on its own sheet, binds a drawn
// choice or catcher as the reference it picks, as with that reference written in place of the INDIRECT (#990).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, runSeededChecks } from "./seededRandom.ts";

// A1:A4 = 1, 2, blank, 4 and B1 the text "A1": the formula is written in A5. The issue's sheet holds 3 in A3.
const FORMULA_ROW = 4;
const BLANK_A3 = "";
const ISSUE_A3 = 3;
const FAILING_DRAW = 0.2;
const PASSING_DRAW = 0.7;
const SCRIPTS = [
  [FAILING_DRAW, PASSING_DRAW, FAILING_DRAW],
  [PASSING_DRAW, FAILING_DRAW, PASSING_DRAW],
];

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue | undefined): CellValue | undefined => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** What `formula` in A5 answers, and how many draws it takes, while RAND answers `script` in turn. */
function answered(formula: string, script: readonly number[], a3: number | string = BLANK_A3): { answer: CellValue | undefined; draws: number } {
  const data = [[{ v: 1 }, { v: "A1" }], [{ v: 2 }], [{ v: a3 }], [{ v: 4 }], [{ v: formula }]];
  return withScriptedDraws(script, () => shown(new SpreadsheetEngine().calculate({ name: "S", data }).data[FORMULA_ROW]?.[0]));
}

/** `formula` with each `INDIRECT("ref")` written as `ref`. */
const writtenInPlace = (formula: string): string => formula.replace(/INDIRECT\("([$A-Z0-9:]+)"\)/g, "$1");

/** Asserts `formula` answers and draws as `expected` does, under each script. */
const answersAs = (formula: string, expected: string, where = formula): void =>
  SCRIPTS.forEach((script) => assert.deepEqual(answered(formula, script), answered(expected, script), `${where} under ${script.join(",")}`));

describe("a LET binding a drawn choice beside a literal INDIRECT", () => {
  it("answers the issue's rows", () =>
    [
      ['=LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A1"))', 1],
      ['=SUM(IFERROR(1/(RAND()>0.5),A2):A4)+INDIRECT("A1")', 1],
      ['=LET(d,A2,SUM(d:A4)+INDIRECT("A1"))', 0],
      ["=LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDEX(A1:A2,1))", 1],
    ].forEach(([formula = "", draws]) => assert.deepEqual(answered(String(formula), [FAILING_DRAW], ISSUE_A3), { answer: 10, draws }, String(formula))));

  it("binds IF, CHOOSE and catchers as with the reference written in place", () =>
    [
      'LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,CHOOSE(1+(RAND()>0.5),A2,A3),ROWS(d:A4)+INDIRECT("$A$1"))',
      'LET(d,IFNA(IF(RAND()<0.5,NA(),A2),A3),ISBLANK(d)+SUM(INDIRECT("A1:A2")))',
      'LET(e,INDIRECT("A1"),d,IFERROR(1/(RAND()>0.5),A2),SUM(A1:d)+e)',
      '(LET(d,IF(RAND()<0.5,A3,A1),COUNTBLANK(d)+INDIRECT("A2")))',
    ].forEach((formula) => answersAs(`=${formula}`, `=${writtenInPlace(formula)}`)));
});

describe("a formula outside the permit", () => {
  // Each reads as before: the LET binds the drawn choice's value, so its range end answers #VALUE!.
  const OUTSIDE = [
    'LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4))+INDIRECT("A1")',
    'LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A"&1))',
    "LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT(B1))",
    'LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("Nope!A1"))',
    'LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT ("A1"))',
    'LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A1",TRUE))',
    'LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A1")+INDIRECT(B1))',
    'IF(RAND()<0.5,A1,A2)+LET(d,IF(RAND()<0.5,A3,A1),SUM(d:A4))+INDIRECT("A1")',
  ];

  it("binds the choice's value as before", () =>
    OUTSIDE.forEach((formula) => SCRIPTS.forEach((script) => assert.equal(answered(`=${formula}`, script).answer, "#VALUE!", formula))));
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
  "IFERROR(1/(RAND()>0.5),A2:A3)",
  "IF(RAND()<0.5,A1:A2,A3)",
];
const BODIES = ["SUM(d:A4)", "ROWS(d:A4)", "SUM(A1:d)", "ISBLANK(d)", "COUNT(d)", "ISREF(d)", "COUNTBLANK(d)", "SUM(d:A4,d)"];
const INDIRECTS = ['INDIRECT("A1")', 'INDIRECT("$A$1")', 'SUM(INDIRECT("A1:A2"))', 'ISBLANK(INDIRECT("A3"))'];
const SHAPES: readonly ((binding: string, body: string, indirect: string) => string)[] = [
  (binding, body, indirect) => `LET(d,${binding},${body}+${indirect})`,
  (binding, body, indirect) => `LET(r,RAND(),d,${binding},${body}+r+${indirect})`,
  (binding, body, indirect) => `LET(d,${binding},e,IF(RAND()<0.5,A1,A2),${body}+SUM(d:e)+${indirect})`,
  (binding, body, indirect) => `LET(d,${binding},IF(RAND()<0.5,1,2)+${body}+${indirect})`,
  (binding, body, indirect) => `LET(e,${indirect},d,${binding},${body}+e)`,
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
