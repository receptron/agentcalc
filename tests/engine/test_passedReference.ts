// IFERROR, IFNA and LET beside the range operator answer the reference they pass through, as IF, IFS,
// CHOOSE and SWITCH do (#277). The generated check: a nest of passing calls around a cell, beside `:`,
// answers as the cell written directly. Rerun with PASSED_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { passedArgument, passedThrough, type PassingReader } from "../../src/engine/passedReference.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { isPlainReference, plainLetReference } from "../../src/engine/plainLetReference.ts";
import { answersAgree, holdsNoError } from "../../src/engine/answersAgree.ts";
import { mayBeFollowed } from "../../src/engine/followableText.ts";
import { answersAnew } from "../../src/engine/answersAlike.ts";
import { callParts } from "../../src/engine/unionCalls.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { NA_ERROR, DIV_ZERO_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const [FILLED_ROWS, ROWS, COLUMNS] = [10, 12, 6];
const ROW_STEP = 10;
const GRID = Array.from({ length: ROWS }, (_, row) =>
  Array.from({ length: COLUMNS }, (_cell, col) => ({ v: row < FILLED_ROWS ? row * ROW_STEP + col + 1 : "" })),
);
const SHEET2 = [
  [{ v: 5 }, { v: 6 }],
  [{ v: 7 }, { v: 8 }],
];

/** What `formula` answers on sheet S below a grid of numbers in A1:F10, A11:F12 blank, beside a Sheet2. */
function answer(formula: string): CellValue {
  const data = [...GRID.map((row) => [...row]), [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data },
    { name: "Sheet2", data: SHEET2 },
  ]);
  assert.ok(sheet, "the sheet is calculated");
  return cellAt(sheet.data, ROWS, 0);
}

const expectAnswers = (cases: readonly (readonly [string, CellValue])[]): void =>
  cases.forEach(([formula, expected]) => assert.deepEqual(answer(formula), expected, formula));

// A1:B2 and A1:C3 summed, and B2:A11 (A2:B11) summed.
const [A1_B2, A1_C3, B2_A11] = [1 + 2 + 11 + 12, 1 + 2 + 3 + 11 + 12 + 13 + 21 + 22 + 23, 927];

const LET_MOST_ARGUMENTS = functionRegistry.get("LET")?.maxArgs ?? 0;
// Each pair is a name and its value; the last argument is the calculation.
const LET_MOST_PAIRS = (LET_MOST_ARGUMENTS - 1) / 2;
const pairsOf = (count: number): string => Array.from({ length: count }, (_, at) => `var_${at},1`).join(",");

const STUB_VALUES: Record<string, FormulaValue> = { B2: 12, A11: 0, "1/0": DIV_ZERO_ERROR, "NA()": NA_ERROR, "B2:C3": [[12, 13]] };
const stubEvaluate = (text: string): FormulaValue => STUB_VALUES[text] ?? (text === "TRUE" ? true : 0);
// The choosers' reading turns a table into #VALUE!, as the evaluation loop's does; the first argument's keeps it.
const STUB_READER: PassingReader = {
  evaluate: (text) => (text === "B2:C3" ? VALUE_ERROR : stubEvaluate(text)),
  evaluateKeepingTables: stubEvaluate,
  mayBeFollowed: (text) => mayBeFollowed(text, (name) => name !== "DRAW" && name !== "RAND"),
  mayAnswerTable: (text) => text.startsWith("{"),
  takesLetArguments: (count) => count <= LET_MOST_ARGUMENTS,
  agrees: (call) => !call.includes("DISAGREE"),
};

describe("passedArgument", () => {
  const reader = STUB_READER;
  const evaluate = stubEvaluate;

  it("passes IFERROR's and IFNA's first argument unless its value is the error caught", () => {
    assert.equal(passedArgument("IFERROR(B2,1)", reader), "B2");
    assert.equal(passedArgument("IFNA(B2,1)", reader), "B2");
    assert.equal(passedArgument("IFERROR(A11,C3)", reader), "A11");
    assert.equal(passedArgument("IFERROR(1/0,C3)", reader), "C3");
    assert.equal(passedArgument("IFNA(NA(),C3)", reader), "C3");
    assert.equal(passedArgument("IFNA(1/0,C3)", reader), null);
  });

  it("passes LET's calculation as written in, and what IF, IFS, CHOOSE and SWITCH choose", () => {
    assert.equal(passedArgument("LET(x,B2,x)", reader), "B2");
    assert.equal(passedArgument("LET(x,1,x+1)", reader), null);
    assert.equal(passedArgument("IF(TRUE,B2,C3)", reader), "B2");
    assert.equal(passedArgument("(IF(TRUE,B2,C3))", reader), "B2");
  });

  it("passes an IFERROR or IFNA only when the argument passed holds no error, a LET when the call agrees, and IF as on main", () => {
    assert.equal(passedArgument("IFERROR(1/0,NA())", reader), null);
    assert.equal(
      passedArgument("IFERROR({1/0},C3)", { ...reader, evaluateKeepingTables: (text) => (text === "{1/0}" ? DIV_ZERO_ERROR : evaluate(text)) }),
      null,
    );
    assert.equal(passedArgument("IFNA(NA(),1/0)", reader), null);
    assert.equal(passedArgument("LET(DISAGREE,1,B2)", reader), null);
    assert.equal(passedArgument("IF(TRUE,B2,DISAGREE)", reader), "B2");
  });

  it("passes nothing for a table first, a malformed call, an undecided LET or any other text", () => {
    assert.equal(passedArgument("IFERROR(B2:C3,1)", reader), null);
    assert.equal(passedArgument("IFNA(B2:C3,1)", reader), null);
    assert.equal(passedArgument("IFERROR(IF(DRAW()<0.5,B2,C3),1)", reader), null);
    assert.equal(passedArgument("IFNA(DRAW(),C3)", reader), null);
    assert.equal(passedArgument("IFERROR(B2)", reader), null);
    assert.equal(passedArgument("IFNA(B2,1,2)", reader), null);
    assert.equal(passedArgument("LET(x,RAND(),x)", reader), null);
    assert.equal(passedArgument("B2", reader), null);
    assert.equal(passedArgument("SUM(B2)", reader), null);
    assert.equal(passedArgument("", reader), null);
  });

  it("follows every passing call to what it reaches, and reaches nothing written empty", () => {
    assert.equal(passedThrough("IF(TRUE,IFERROR(LET(x,B2,x),1))", reader), "B2");
    assert.equal(passedThrough("IFERROR(1/0,IFNA(NA(),C3))", reader), "C3");
    assert.equal(passedThrough("IFERROR(1/0,SUM(C3))", reader), "SUM(C3)");
    assert.equal(passedThrough("IFERROR(1/0,)", reader), null);
    assert.equal(passedThrough("B2", reader), null);
  });
});

describe("a chooser reached through a passing call", () => {
  it("decides a chooser reached through IFERROR, IFNA or LET only on a single value, and passes nothing when it cannot", () => {
    const arrayCondition: PassingReader = {
      ...STUB_READER,
      evaluate: (text) => (text === "{TRUE}" ? true : STUB_READER.evaluate(text)),
      evaluateKeepingTables: (text) => (text === "{TRUE}" ? [[true]] : stubEvaluate(text)),
    };
    assert.equal(passedThrough("IF({TRUE},B2,0)", arrayCondition), "B2");
    assert.equal(passedThrough("IFERROR(1/0,IF({TRUE},B2,0))", arrayCondition), null);
    assert.equal(passedThrough("IFERROR(1/0,IF(TRUE,B2,0))", arrayCondition), "B2");
    assert.equal(passedThrough("LET(x,B2,IF({TRUE},x,0))", arrayCondition), null);
    assert.equal(passedThrough("IFERROR(1/0,IF(TRUE,IF({TRUE},B2,0),0))", arrayCondition), null);
    assert.equal(passedThrough("IFERROR(1/0,IF(TRUE,IF(TRUE,IF({TRUE},B2,0),0),0))", arrayCondition), null);
    assert.equal(passedThrough("IF(TRUE,IF({TRUE},B2,0),0)", arrayCondition), "B2");
  });
});

describe("plainLetReference", () => {
  const takes = (count: number): boolean => count <= LET_MOST_ARGUMENTS;

  it("passes a plain reference through names bound to names, nested LETs and shadowing", () => {
    assert.equal(plainLetReference("LET(x,B2,x)", takes), "B2");
    assert.equal(plainLetReference("LET(x, Sheet2!B2:C3 ,y,x,y)", takes), "Sheet2!B2:C3");
    assert.equal(plainLetReference("LET(x,B2,LET(x,C3,x))", takes), "C3");
    assert.equal(plainLetReference("LET(x,C3,LET(y,B2,x))", takes), "C3");
    assert.equal(plainLetReference("LET(X,B2,x)", takes), "B2");
    assert.equal(plainLetReference("LET(x,7,B2)", takes), "B2");
    assert.equal(plainLetReference("(LET(x,B2,x))", takes), "B2");
  });

  it("declines a reference with an end spelled as a bound name, and a LET named by an enclosing binding", () => {
    assert.equal(plainLetReference("LET(x,B2,x:x)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,y,x:x,y)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,y,Sheet2!$x:B9,y)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,X1:X13)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,B:B)", takes), "B:B");
    assert.equal(plainLetReference("LET(x,B2,X5)", takes), "X5");
    assert.equal(plainLetReference("LET(b,1,B2:C3)", takes), "B2:C3");
    assert.equal(plainLetReference("LET(b,1,$B$2:C3)", takes), "$B$2:C3");
    assert.equal(plainLetReference("LET(c,1,B2:C3)", takes), "B2:C3");
    assert.equal(plainLetReference("LET(b,1,B1:B13)", takes), null);
    assert.equal(plainLetReference("LET(c,1,B1:C13)", takes), null);
    assert.equal(plainLetReference("LET(LET,B2,LET(y,C3,y))", takes), null);
    assert.equal(plainLetReference("LET(let,LAMBDA(a,b,d,B2),LET(y,C3,y))", takes), null);
    assert.equal(plainLetReference("LET(x,B2,LET(y,C3,y))", takes), "C3");
  });

  it("declines a value or calculation that is not plain, a bad name, a bad count and any other text", () => {
    assert.equal(plainLetReference("LET(x,(B2),x)", takes), null);
    assert.equal(plainLetReference("LET(x,,x)", takes), null);
    assert.equal(plainLetReference("LET(x,7,x)", takes), null);
    assert.equal(plainLetReference("LET(x,INDEX(A1:B2,1,1),x)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,IF(TRUE,x))", takes), null);
    assert.equal(plainLetReference("LET(x,B2,x+1)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,(x))", takes), null);
    assert.equal(plainLetReference("LET(B3,B2,B3)", takes), null);
    assert.equal(plainLetReference("LET(x,B2)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,y,C3)", takes), null);
    assert.equal(
      plainLetReference("LET(x,B2,x)", () => false),
      null,
    );
    assert.equal(
      plainLetReference("LET(y,B2,LET(x,1,y))", (count) => count > 3),
      null,
    );
    assert.equal(plainLetReference("IF(TRUE,B2)", takes), null);
    assert.equal(plainLetReference("", takes), null);
  });

  it("reads a plain reference as one with no call, operator or bracket", () => {
    assert.equal(isPlainReference("B2"), true);
    assert.equal(isPlainReference("'My Sheet'!A1:B3"), true);
    assert.equal(isPlainReference("'Q(1)'!A1"), true);
    ["(B2)", "B2+1", "B2,C3", "SUM(B2)", "x", "", "7"].forEach((text) => assert.equal(isPlainReference(text), false, text));
  });
});

describe("the issue's formulas", () => {
  it("answer as their IF spelling", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(B2,1))", A1_B2],
      ["=SUM(A1:IFNA(B2,1))", A1_B2],
      ["=SUM(A1:LET(x,B2,x))", A1_B2],
      ["=COUNTBLANK(A11:LET(x,B12,x))", 4],
      ["=SUM(A1:IF(TRUE,B2))", A1_B2],
      ["=COUNTBLANK(A11:IF(TRUE,B12))", 4],
    ]);
  });

  it("read a blank cell IFERROR or IFNA reaches as its reference, not as a time", () => {
    expectAnswers([
      ["=SUM(B2:IFNA(A11,Sheet2!A1))", B2_A11],
      ["=SUM(B2:IFERROR(A11,Sheet2!A1))", B2_A11],
      ["=COUNTBLANK(A11:IFERROR(B12,1))", 4],
    ]);
  });
});

describe("IFERROR and IFNA beside the range operator", () => {
  it("take the second argument's reference when the first is the error caught, as IF's false branch does", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(1/0,B2))", A1_B2],
      ["=SUM(A1:IF(ISERROR(1/0),B2))", A1_B2],
      ["=SUM(A1:IFNA(NA(),B2))", A1_B2],
      ["=SUM(A1:IFERROR(#REF!,B2))", A1_B2],
      ["=SUM(IFERROR(B2,1):A1)", A1_B2],
    ]);
  });

  it("answer the error an uncaught first argument is, and #VALUE! for a value", () => {
    expectAnswers([
      ["=ROWS(A1:IFERROR(B2:C3,D5))", "#VALUE!"],
      ["=COLUMNS(A1:IFNA(B2:C3,1))", "#VALUE!"],
      ["=SUM(A1:IFNA(1/0,B2))", "#DIV/0!"],
      ["=SUM(A1:IFERROR(1/0,1/0))", "#DIV/0!"],
      ["=SUM(A1:IFERROR(5,B2))", "#VALUE!"],
      ["=SUM(A1:IFERROR(1/0,5))", "#VALUE!"],
      ["=SUM(A1:IFERROR(B2:C3,1))", "#VALUE!"],
    ]);
  });
});

describe("answersAgree", () => {
  const blank = BLANK_ELEMENT;
  it("agrees on one value, or a table of the same shape, cell by cell", () => {
    assert.equal(answersAgree(12, 12), true);
    assert.equal(answersAgree("t", "t"), true);
    assert.equal(answersAgree(blank, blank), true);
    assert.equal(
      answersAgree(
        [
          [1, 2],
          [3, 4],
        ],
        [
          [1, 2],
          [3, 4],
        ],
      ),
      true,
    );
  });

  it("disagrees on another value, shape or kind, any error, and no answer", () => {
    assert.equal(answersAgree(12, 13), false);
    assert.equal(answersAgree(0, -0), false);
    assert.equal(answersAgree(0, ""), false);
    assert.equal(answersAgree([[12]], 12), false);
    assert.equal(answersAgree(12, [[12]]), false);
    assert.equal(answersAgree([[1, 2]], [[1], [2]]), false);
    assert.equal(
      answersAgree(
        [[1, 2]],
        [
          [1, 2],
          [3, 4],
        ],
      ),
      false,
    );
    assert.equal(answersAgree([[1, 2]], [[1, 3]]), false);
    assert.equal(answersAgree(NA_ERROR, NA_ERROR), false);
    assert.equal(answersAgree([[NA_ERROR]], [[NA_ERROR]]), false);
    assert.equal(answersAgree(null, 12), false);
    assert.equal(answersAgree(12, null), false);
  });
});

describe("mayBeFollowed", () => {
  const steady = (name: string): boolean => !["RAND", "RANDBETWEEN", "NOW", "MYFUNC"].includes(name);
  it("follows steady built-ins over cells, columns, logicals, sheets, literals and names a LET binds", () => {
    [
      "IFERROR(B2,1)",
      "IFNA($B$2:C3,Sheet2!A1)",
      "IFERROR(SUM(B:B)+1E3,'Q(1)'!A1)",
      'IFERROR(LEN("RAND()"),{TRUE,#N/A})',
      "LET(x,B2,y,x,LET(z,y,z))",
      "LET(x , B2 , x)",
      "IF(TRUE,B2,FALSE)",
    ].forEach((text) => assert.equal(mayBeFollowed(text, steady), true, text));
  });

  it("declines a draw, a bare function name, a function-taking call, an unbound or out-of-scope name, and a user's function", () => {
    [
      "IFERROR(RAND(),B2)",
      "IFERROR(IF(SUM(MAP(1,10,RANDBETWEEN))<5,B2,C3),D5)",
      "LET(x,SUM(MAP(1,10,RANDBETWEEN)),B2)",
      "LET(f,RANDBETWEEN,B2)",
      "LET(x,LAMBDA(a,a),B2)",
      "IFERROR(BYROW(B2:C3,SUM),1)",
      "IFERROR(total,B2)",
      "LET(x,x,B2)",
      "IFERROR(LET(x,1,x)+x,B2)",
      "IFERROR(MYFUNC(B2),C3)",
      "IFERROR(NOW(),B2)",
    ].forEach((text) => assert.equal(mayBeFollowed(text, steady), false, text));
  });
});

describe("a volatile call", () => {
  const refusing = (): never => assert.fail("a volatile call is evaluated before it is declined");
  const reader: PassingReader = {
    evaluate: refusing,
    evaluateKeepingTables: refusing,
    mayBeFollowed: (text) => mayBeFollowed(text, (name) => functionRegistry.isBuiltIn(name) && !["RAND", "RANDBETWEEN"].includes(name)),
    mayAnswerTable: refusing,
    takesLetArguments: () => true,
    agrees: refusing,
  };
  it("is declined from its text before anything is evaluated", () => {
    ["IFERROR(RAND(),B2)", "IFNA(IF(RAND()<0.5,B2,C3),D5)", "IFERROR(1/0,IF(SUM(MAP(1,10,RANDBETWEEN))<5,B2,C3))", "LET(x,RAND(),B2)"].forEach((text) =>
      assert.equal(passedThrough(text, reader), null, text),
    );
  });

  it("draws once beside `:`, as where it is evaluated on its own", () => {
    const drawnOnce = answer("=IFERROR(RAND()/0,RAND())");
    assert.equal(answer("=IFERROR(ROWS(A1:LET(x,RAND(),B2)),RAND())"), drawnOnce);
    const mappedOnce = answer("=IFERROR(SUM(MAP(1,10,RANDBETWEEN))/0,RAND())");
    assert.equal(answer("=IFERROR(SUM(A1:IFERROR(IF(SUM(MAP(1,10,RANDBETWEEN))<5,B2,C3),D5)),RAND())"), mappedOnce);
    assert.equal(answer("=IFERROR(SUM(A1:LET(x,SUM(MAP(1,10,RANDBETWEEN)),B2)),RAND())"), mappedOnce);
  });

  it("passes nothing for a function handed by name, as on main", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(IF(SUM(MAP(1,10,RANDBETWEEN))<5,B2,C3),D5))", "#VALUE!"],
      ["=SUM(A1:IFNA(IF(SUM(MAP(1,10,RANDBETWEEN))<5,B2,C3),D5))", "#VALUE!"],
      ["=SUM(A1:LET(x,SUM(MAP(1,10,RANDBETWEEN)),B2))", "#VALUE!"],
    ]);
  });
});

describe("evaluations through a nest", () => {
  const nestOf = (depth: number): string => (depth === 0 ? "B2" : `IFERROR(SUM(A1:${nestOf(depth - 1)})+NA(),B2)`);
  const directNestOf = (depth: number): string => (depth === 0 ? "B2" : `IFERROR(${directNestOf(depth - 1)},0)`);
  const INNER_RANGE = /^SUM\(A1:(.*)\)\+NA\(\)$/;
  // A text evaluated as the engine would: the range inside resolved first, IFERROR read as it is defined.
  function countingReader(): { reader: PassingReader; counted: { evaluations: number } } {
    const counted = { evaluations: 0 };
    const evaluateText = (text: string): FormulaValue => {
      counted.evaluations += 1;
      const inner = INNER_RANGE.exec(text)?.[1];
      if (inner !== undefined) passedThrough(inner, reader);
      const call = callParts(text);
      if (call?.name !== "IFERROR") return inner === undefined ? 12 : NA_ERROR;
      const first = evaluateText(call.args[0] ?? "");
      return holdsNoError(first) ? first : evaluateText(call.args[1] ?? "");
    };
    const reader: PassingReader = {
      evaluate: evaluateText,
      evaluateKeepingTables: evaluateText,
      mayBeFollowed: () => true,
      mayAnswerTable: () => false,
      takesLetArguments: () => true,
      agrees: (call, passed) => answersAgree(evaluateText(call), evaluateText(passed)),
    };
    return { reader, counted };
  }
  // Deep enough to need the nest resolved at every level, shallow enough to stay quick if it doubles.
  const ENGINE_NEST_DEPTH = 6;
  // The first argument and the argument passed, read once at each level.
  const EVALUATIONS_PER_LEVEL = 2;

  it("grows by a fixed count per level, not by doubling", () => {
    [1, 4, 8, 12, 16].forEach((depth) => {
      const { reader, counted } = countingReader();
      assert.equal(passedThrough(nestOf(depth), reader), "B2");
      assert.ok(counted.evaluations <= EVALUATIONS_PER_LEVEL * depth, `${counted.evaluations} evaluations at depth ${depth}`);
    });
  });

  it("grows by a fixed count per level for IFERRORs nested directly", () => {
    [4, 8, 16, 32].forEach((depth) => {
      const { reader, counted } = countingReader();
      assert.equal(passedThrough(directNestOf(depth), reader), "B2");
      assert.ok(counted.evaluations <= EVALUATIONS_PER_LEVEL * depth, `${counted.evaluations} evaluations at depth ${depth}`);
    });
  });

  it("answers a deep nest in the engine", () => {
    assert.equal(answer(`=SUM(A1:${directNestOf(ENGINE_NEST_DEPTH)})`), A1_B2);
    assert.equal(answer(`=SUM(A1:${nestOf(ENGINE_NEST_DEPTH)})`), A1_B2);
  });
});

describe("an array condition reached through IFERROR or IFNA", () => {
  it("passes nothing, as on main, while the condition standing alone is read as on main", () => {
    expectAnswers([
      ["=ROWS(A1:IFERROR(1/0,IF(TRUE,IF({TRUE},B2:C3,0),0)))", "#VALUE!"],
      ["=ROWS(A1:IFERROR(1/0,IF(TRUE,IF(TRUE,IF({TRUE},B2:C3,0),0),0)))", "#VALUE!"],
      ["=ROWS(A1:IFNA(NA(),IF(TRUE,IF({TRUE},B2:C3,0),0)))", "#VALUE!"],
      ["=ROWS(A1:IFERROR(1/0,IF(TRUE,IF({TRUE},OFFSET(C3,0,0),0),0)))", "#VALUE!"],
      ["=SUM(A1:IFERROR(1/0,IF(TRUE,IF({TRUE},B2:C3,0),0)))", "#VALUE!"],
      ["=ROWS(A1:IF(TRUE,IF({TRUE},B2:C3,0),0))", 3],
      ["=SUM(A1:IFERROR(1/0,IF({TRUE},B2:C3,0)))", "#VALUE!"],
      ["=ROWS(A1:IFNA(NA(),IF({TRUE},OFFSET(B2,0,0,2,2),0)))", "#VALUE!"],
      ["=SUM(A1:IF({TRUE},B2:C3,0))", A1_C3],
      ["=SUM(A1:IFERROR(1/0,IF(TRUE,B2:C3,0)))", A1_C3],
    ]);
  });
});

describe("a caught first argument with a range on a branch not taken", () => {
  it("passes nothing, as on main, since the text may answer a table", () => {
    expectAnswers([
      ["=SUM(A1:IFNA(IF(TRUE,NA(),B1:B3),B2))", "#VALUE!"],
      ["=SUM(A1:IFNA(IF(TRUE,NA(),B1),B2))", A1_B2],
    ]);
  });
});

// Each draws from the cell's stream, its seed left out where it takes one; the probe for every function
// registered in a file that reads the stream, so one added there needs a probe and a classification.
const STREAM_PROBES: Readonly<Record<string, string>> = {
  RAND: "RAND()",
  RANDBETWEEN: "RANDBETWEEN(1,9)",
  RANDARRAY: "SUM(RANDARRAY(1,1))",
  SAMPLE: "SUM(SAMPLE(A1:A9,1))",
  LHS: "SUM(LHS(1,1))",
  "RANDOM.DRAW": 'SUM(RANDOM.DRAW("uniform",{0,1},1))',
  SOBOL: "SUM(SOBOL(1,1))",
  HALTON: "SUM(HALTON(1,1))",
};
// A call to the stream itself, or an import of the seed argument that draws from it when left out.
const STREAM_READS = /\bnextStream\(|from "\.\/seed-arg"/;
const REGISTERED_NAME = /\bname: "([A-Z][A-Z0-9.]*)"/g;

/** The functions registered in the engine's source files that read the cell's random stream. */
function functionsBesideStreamReads(): string[] {
  const root = new URL("../../src/engine/", import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
  return files
    .map((file) => readFileSync(new URL(file, root), "utf8"))
    .filter((source) => STREAM_READS.test(source))
    .flatMap((source) => Array.from(source.matchAll(REGISTERED_NAME), (match) => match[1] ?? ""));
}

describe("functions reading the cell's random stream", () => {
  it("each have a probe", () => {
    assert.deepEqual(functionsBesideStreamReads().sort(), Object.keys(STREAM_PROBES).sort());
  });

  it("answer anew exactly when evaluating them shifts the next draw", () => {
    const control = answer("=IFERROR(1/0,RAND())");
    Object.entries(STREAM_PROBES).forEach(([name, probe]) => {
      const shifts = answer(`=IFERROR(${probe}/0,RAND())`) !== control;
      assert.equal(answersAnew(name), shifts, name);
    });
  });

  it("are not read ahead beside `:`, so the next draw is the one it is on its own", () => {
    ["SUM(LHS(1,1))", "SUM(SAMPLE(A1:A9,1))", 'SUM(RANDOM.DRAW("uniform",{0,1},1))'].forEach((probe) => {
      const drawnOnce = answer(`=IFERROR(${probe}/0,RAND())`);
      assert.equal(answer(`=IFERROR(SUM(A1:IFERROR(${probe},B2)),RAND())`), drawnOnce, probe);
      assert.equal(answer(`=IFERROR(SUM(A1:IFNA(${probe},B2)),RAND())`), drawnOnce, probe);
      assert.equal(answer(`=IFERROR(ROWS(A1:LET(x,${probe},B2)),RAND())`), drawnOnce, probe);
    });
    expectAnswers([
      ["=ROWS(A1:LET(x,SUM(LHS(1,1)),B2))", "#VALUE!"],
      ["=SUM(A1:IFERROR(SUM(SAMPLE(A1:A9,1)),B2))", "#VALUE!"],
    ]);
  });
});

describe("a LET binding a name spelled as a column", () => {
  it("passes an ordinary range, and declines a whole column read as the name", () => {
    expectAnswers([
      ["=SUM(A1:LET(b,1,B2:C3))", A1_C3],
      ["=SUM(A1:LET(x,1,B2:C3))", A1_C3],
      ["=COLUMNS(A1:LET(x,B2,x:x))", "#VALUE!"],
      ["=COLUMNS(A1:LET(b,B2,b:b))", "#VALUE!"],
    ]);
  });
});

describe("a call whose own answer disagrees with the reference passed", () => {
  it("passes nothing, as on main", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR({#N/A},B2))", "#VALUE!"],
      ["=SUM(A1:IFNA({#N/A},B2))", "#VALUE!"],
      ["=SUM(A1:IFERROR(SEQUENCE(1)/0,B2))", "#VALUE!"],
      ["=ROWS(A1:IFERROR({#N/A},OFFSET(D5,0,0)))", "#VALUE!"],
      ["=ROWS(A1:IFNA({#N/A},OFFSET(D5,0,0)))", "#VALUE!"],
      ["=SUM(A1:LET(x,LAMBDA(B1,B1),B2))", "#NAME?"],
      ["=SUM(A1:IFNA(IF(TRUE,B2,1,2),D5))", "#ERROR!"],
      ["=SUM(A1:IFERROR(1/0,IF(TRUE,B2,1,2)))", "#ERROR!"],
      ["=SUM(A1:IFNA(NA(),IFS(TRUE,B2,1)))", "#ERROR!"],
      ["=SUM(A1:LET(let,LAMBDA(a,b,d,B2),LET(y,C3,y)))", "#VALUE!"],
      ["=SUM(A1:LET(LET,B2,LET(y,C3,y)))", "#REF!"],
      ["=COLUMNS(A1:LET(x,B2,x:x))", "#VALUE!"],
      ["=COLUMNS(A1:LET(x,B2,y,x:x,y))", "#VALUE!"],
    ]);
  });
});

describe("a malformed first argument IFERROR catches", () => {
  it("passes the second, as the call alone answers it", () => {
    expectAnswers([["=COUNT(A12:IFERROR(IF(TRUE,1,1,2),LET(x,C3,x)))", 24]]);
  });
});

describe("a first argument that may answer anew", () => {
  it("is not followed, so neither draw decides the reference, as on main", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(IF(RAND()<0.5,B2,C3),D5))", "#VALUE!"],
      ["=SUM(A1:IFERROR(IF(RAND()<0.5,B2,1/0),C3))", "#VALUE!"],
      ["=SUM(A1:IFNA(IF(RAND()<0.5,B2,C3),D5))", "#VALUE!"],
    ]);
  });
});

describe("LET beside the range operator", () => {
  it("answers the reference its calculation reaches, through names bound to names and shadowed", () => {
    expectAnswers([
      ["=SUM(A1:LET(x,B2,y,x,y))", A1_B2],
      ["=SUM(A1:LET(x,B2,LET(x,C3,x)))", A1_C3],
      ["=SUM(A1:LET(x,C3,LET(y,B2,x)))", A1_C3],
      ["=SUM(A1:LET(x,B2:C3,x))", A1_C3],
    ]);
  });

  it("passes a reference only at LET's registered argument count, nested LETs included", () => {
    expectAnswers([
      [`=SUM(A1:LET(${pairsOf(LET_MOST_PAIRS)},B2))`, A1_B2],
      [`=SUM(A1:LET(${pairsOf(LET_MOST_PAIRS + 1)},B2))`, "#ERROR!"],
      [`=SUM(A1:LET(y,B2,LET(${pairsOf(LET_MOST_PAIRS + 1)},y)))`, "#ERROR!"],
    ]);
  });

  // Deliberately narrower than Excel: a calculation deciding on a bound value, or calling anything, is left to LET
  // itself (main's #VALUE!) rather than read by a second copy of LET's binding, which these would read wrongly.
  it("declines a calculation that is no plain reference or bound name, as main does", () => {
    expectAnswers([
      ["=SUM(A1:LET(x,,IF(ISBLANK(x),B2,C3)))", "#VALUE!"],
      ["=ROWS(A1:LET(x,,IF(ISBLANK(x),OFFSET(B2,0,0),OFFSET(C3,0,0))))", "#VALUE!"],
      ['=SUM(A1:LET(x,"1",IF(SUM(x)=0,B2,C3)))', "#VALUE!"],
      ['=ROWS(A1:LET(x,"1",IF(SUM(x)=0,OFFSET(B2,0,0),OFFSET(C3,0,0))))', "#VALUE!"],
      ["=SUM(A1:LET(x,(B2),IF(ISREF(x),C3,B2)))", "#VALUE!"],
      ["=ROWS(A1:LET(x,(B2),IF(ISREF(x),OFFSET(C3,0,0),OFFSET(B2,0,0))))", "#VALUE!"],
      ["=ROWS(A1:LET(x,1,OFFSET(C3,0,0)))", "#VALUE!"],
      ["=SUM(A1:LET(x,CHOOSE(2,B1,B2),x))", "#VALUE!"],
      ["=SUM(A1:LET(x,XLOOKUP(1,A1,B2),x))", "#VALUE!"],
    ]);
  });

  it("answers #VALUE! for a calculation that is no reference, and a bound error as it is", () => {
    expectAnswers([
      ["=SUM(A1:LET(x,RAND(),B2))", "#VALUE!"],
      ["=SUM(A1:LET(x,B2,x+1))", "#VALUE!"],
      ['=SUM(A1:LET(x,B2,"t"))', "#VALUE!"],
      ["=SUM(A1:LET(x,1/0,x))", "#DIV/0!"],
    ]);
  });
});

describe("passing calls nested and on sheets", () => {
  it("nest with IF and CHOOSE either way round", () => {
    expectAnswers([
      ["=SUM(A1:IF(TRUE,IFERROR(B2,1)))", A1_B2],
      ["=SUM(A1:CHOOSE(2,B1,LET(x,B2,x)))", A1_B2],
      ["=SUM(A1:IFERROR(IF(FALSE,1,C3),B2))", A1_C3],
      ["=IF(TRUE,SUM(A1:IFNA(B2,1)))", A1_B2],
    ]);
  });

  it("reach a reference call as IF does where the chain is read as the formula is evaluated", () => {
    expectAnswers([
      ["=ROWS(A1:IF(TRUE,OFFSET(C3,0,0)))", 3],
      ["=ROWS(A1:IFERROR(1/0,OFFSET(C3,0,0)))", 3],
      ['=COLUMNS(IFNA(INDIRECT("C3"),E1):A1)', 3],
    ]);
  });

  it("keep a chain on one sheet, and answer #VALUE! across two", () => {
    expectAnswers([
      ["=SUM(S!A1:IFERROR(S!B2,1))", A1_B2],
      ["=SUM(Sheet2!A1:IFNA(Sheet2!B2,1))", 5 + 6 + 7 + 8],
      ["=SUM(Sheet2!A1:LET(x,Sheet2!B2,x))", 5 + 6 + 7 + 8],
      ["=SUM(A1:IFERROR(Sheet2!B2,1))", "#VALUE!"],
      ["=SUM(Sheet2!A1:LET(x,B2,x))", "#VALUE!"],
    ]);
  });
});

const baseSeed = Number(process.env["PASSED_REFERENCE_SEED"] ?? Date.now() % 1_000_000);
const DECOYS = ["B1", "F9", "7", "1/0"];
const TARGETS = ["B2", "C3", "E5", "A11", "B12", "F12"];

// A LET passes only a plain reference its calculation reaches through bound names, so a LET wraps only the cell.
const LET_DECOYS = ["B1", "F9", "7", "1/0"];

/** A passing call that answers `inner`, a decoy in each argument it does not pass. */
function wrapped(inner: string, random: Random): string {
  const decoy = pick(random, DECOYS);
  const letDecoy = pick(random, LET_DECOYS);
  const lets = !isPlainReference(inner) ? [] : [`LET(x,${inner},x)`, `LET(x,${letDecoy},y,${inner},y)`, `LET(x,${inner},LET(y,x,y))`];
  return pick(random, [
    `IF(TRUE,${inner},${decoy})`,
    `CHOOSE(2,${decoy},${inner})`,
    `IFERROR(${inner},${decoy})`,
    `IFNA(${inner},${decoy})`,
    `IFERROR(1/0,${inner})`,
    `IFNA(NA(),${inner})`,
    ...lets,
  ]);
}

const READERS = ["SUM(A1:#)", "SUM(#:A1)", "COUNTBLANK(A1:#)", "ROWS(B3:#)", "COLUMNS(#:F1)"];

describe(`a reference passed through generated calls beside the range operator (seed ${baseSeed})`, () => {
  it("answers as the cell written directly", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 120 }).forEach(() => {
      const target = pick(random, TARGETS);
      const reader = pick(random, READERS);
      const nested = Array.from({ length: 1 + Math.floor(random() * 3) }).reduce<string>((inner) => wrapped(inner, random), target);
      const [through, direct] = [reader.replace("#", nested), reader.replace("#", target)];
      assert.deepEqual(answer(`=${through}`), answer(`=${direct}`), `seed ${baseSeed}: ${through}`);
    });
  });
});
