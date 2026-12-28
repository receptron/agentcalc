// A bracketed reference beside the range operator: Excel reads `(A1):B2` and `A1:(B2)` as `A1:B2`, and
// `(A1:B2):C3` as the smallest range holding both. Rerun the generated part with RANGE_BRACKETS_SEED=<seed>.

import { describe, it } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { errorCodeOf } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { withRangeOperandBracketsDropped } from "../../src/engine/rangeOperandBrackets.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { generatedBracketedRange } from "./rangeOperandBracketsGenerator.ts";
import { callChainFormula, chainFormula } from "./rangeChainFormulaGenerator.ts";
import { forTrials, pick, seededRandom, type Random } from "./seededRandom.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

const SEED = Number(process.env["RANGE_BRACKETS_SEED"] ?? Date.now() % 100000);
const FORMULA_COUNT = 200;
// Far more spaces than a formula holds, more than a recursive walk back over them would survive.
const LONG_SPACES = 100_000;
const LONG_CHAIN = 2000;
const MIXED_FORMULA_COUNT = 2000;
const MOST_DEPTH = 4;
// Operands enough that rereading the whole formula for each bracket in time cubic in its length took seconds.
const MANY_OPERANDS = 400;
// Far above the rewrite's time on a loaded machine, far below the cubic one it replaced.
const MANY_OPERANDS_BUDGET_MS = 4000;
// Levels enough that reading each level's chain again inside every level around it would take hours.
const NESTED_DEPTH = 60;
// Far above the child's start and rewrite on a loaded machine, far below the hours the exponential reading takes.
const NESTED_TIMEOUT_MS = 60_000;
const NESTED_CHILD = fileURLToPath(new URL("./nestedChainChild.ts", import.meta.url));
const GRID_ROWS = 4;
const GRID_COLUMNS = 3;
const ROW_STEP = 10;

describe("withRangeOperandBracketsDropped: brackets dropped", () => {
  const dropped: readonly (readonly [string, string])[] = [
    ["(A1):B2", "A1:B2"],
    ["A1:(B2)", "A1:B2"],
    ["(A1):(B2)", "A1:B2"],
    ["SUM((A1):B2)", "SUM(A1:B2)"],
    ["SUM((A1:B2):C3)", "SUM(A1:B2:C3)"],
    ["SUM(A1:(B2):C3)", "SUM(A1:B2:C3)"],
    ["((A1)):B2", "A1:B2"],
    ["(( A1 )):( (B2) )", "A1:B2"],
    ["($A$1):B$2", "$A$1:B$2"],
    ["(A:A):C", "A:A:C"],
    ["(1:3):5", "1:3:5"],
    ["-(A1):B2", "-A1:B2"],
    ["1+(A1):B2*2", "1+A1:B2*2"],
    ["(A1):INDEX(A1:C3,2,2)", "A1:INDEX(A1:C3,2,2)"],
    ["IF(TRUE,A1):(B2)", "IF(TRUE,A1):B2"],
    ['"x"&ROWS((A1):B2)', '"x"&ROWS(A1:B2)'],
    ["(A1+0):(B2)", "(A1+0):B2"],
    ["(5):(B2)", "(5):B2"],
    ["(A1):(5)", "A1:(5)"],
    ["ROWS(($A2):CHOOSE(1,A6,Sheet2!F4:F1))", "ROWS($A2:CHOOSE(1,A6,Sheet2!F4:F1))"],
    ["(A1):OFFSET(Sheet2!A1,0,0)", "A1:OFFSET(Sheet2!A1,0,0)"],
    ["IF(TRUE,A1,Sheet2!B1):(B2)", "IF(TRUE,A1,Sheet2!B1):B2"],
    ["(A1):B2:(C3*2)", "A1:B2:(C3*2)"],
    ["(IF(TRUE,A1:B2)):C3", "IF(TRUE,A1:B2):C3"],
    ["A1:((INDEX(A1:B2,0,0)))", "A1:INDEX(A1:B2,0,0)"],
    ["(SUM(A1)):B2", "SUM(A1):B2"],
    ["(IF(TRUE,A1)):Sheet2!B2", "IF(TRUE,A1):Sheet2!B2"],
    ["SUM((B2):IFNA(A11,Sheet2!A1))", "SUM(B2:IFNA(A11,Sheet2!A1))"],
    ["SUM((B2):IFERROR(A11,Sheet2!A1))", "SUM(B2:IFERROR(A11,Sheet2!A1))"],
    ["SUM(IFERROR(A11,Sheet2!A1):(B2))", "SUM(IFERROR(A11,Sheet2!A1):B2)"],
    ["ROWS((A1):IFNA(Sheet2!B2:C3,0))", "ROWS(A1:IFNA(Sheet2!B2:C3,0))"],
    ["ROWS((A1):IFERROR(Sheet2!E8,B2:C3))", "ROWS(A1:IFERROR(Sheet2!E8,B2:C3))"],
  ];
  dropped.forEach(([body, expected]) => {
    it(`${body} reads ${expected}`, () => assert.equal(withRangeOperandBracketsDropped(body), expected));
  });
});

describe("withRangeOperandBracketsDropped: brackets kept", () => {
  const kept: readonly string[] = [
    "",
    "A1:B2",
    "(A1)",
    "SUM((A1))",
    "(A1)+B2",
    "(A1)+B2:C3",
    "SUM((A1),B2:C3)",
    "SUM(A1):B2",
    "IF(TRUE,A1):B2",
    "(A1+0):B2",
    "(x):B2",
    "(A1,B2):C3",
    "(Sheet2!A1):B2",
    "(A1):Sheet2!B2",
    "Sheet2!A1:(B2)",
    "(A1):B2:Sheet2!C3",
    "(Sheet2!A1):IF(TRUE,B2)",
    "(A1):IF(TRUE,B2,Sheet2!B1):Sheet2!C3",
    "x:(B2):IF(TRUE,Sheet2!C3)",
    "2:(3:4):5:IF(TRUE,#N/A,Sheet2!C1)",
    "(2:3):CHOOSE(1,A2,Sheet2!C3)",
    "('Sheet2'!A1):IF(TRUE,B2,Sheet2!C3)",
    "(A:B):CHOOSE(1,A2,Sheet2!C3)",
    "(A1):CHOOSE(1,B2,Sheet2!C3):LAMBDA(y,y)(C3)",
    "LAMBDA(y,y)(C3):(A1):CHOOSE(1,B2,Sheet2!C3)",
    "LET(f,LAMBDA(z,A1),SUM(f(Sheet2!A1):(B2):C3))",
    "LET(CHOOSE,LAMBDA(z,A1),SUM(CHOOSE(Sheet2!A1):(B2):C3))",
    "f(Sheet2!A1):(B2):C3",
    "SUM((B2):CHOOSE(1,OFFSET(A11,0,0),Sheet2!B1))",
    '(B2):IF(TRUE,INDIRECT("A11"),Sheet2!B1)',
    "SUM((B2):IFERROR(A11,Sheet2!A1,1))",
    "SUM((B2):CHOOSE(1,OFFSET (A11,0,0),Sheet2!B1))",
    '(B2):IF(TRUE,INDIRECT ("A11"),Sheet2!B1)',
    "SUM(CHOOSE(1,A1,Sheet2!B1):(B12) A11:A12)",
    "SUM(A11:A12 (B12):CHOOSE(1,A1,Sheet2!B1))",
    "('My Sheet'!A1):B2",
    '"(A1):B2"',
    "(A1:B2",
    "A1):B2",
    "(A1)B2",
    "(A1) B2",
    "A1:(B2+1)",
    "(IF(TRUE,A1)+1):B2",
  ];
  kept.forEach((body) => {
    it(`${JSON.stringify(body)} is left as written`, () => assert.equal(withRangeOperandBracketsDropped(body), body));
  });
});

/** What `formula` (a body, no `=`) answers below a grid of numbers in A1:C4, errors by their code. */
function answerOf(formula: string): unknown {
  const rows = Array.from({ length: GRID_ROWS }, (_, row) => Array.from({ length: GRID_COLUMNS }, (_cell, col) => row * ROW_STEP + col + 1));
  const value = valueBelow(rows, `=${formula}`);
  return errorCodeOf(value) ?? value;
}

describe("the engine: a bracketed reference beside the range operator", () => {
  const answers: readonly (readonly [string, unknown])[] = [
    ["SUM((A1):B2)", 26],
    ["SUM(A1:(B2))", 26],
    ["SUM((A1):(B2))", 26],
    ["SUM(((A1)):B2)", 26],
    ["SUM((A1:B2):C3)", 108],
    ["SUM(A1:(B2):C3)", 108],
    ["ROWS((A1):B2)", 2],
    ["COLUMNS(A1:(C1))", 3],
    ["COUNTA((A1):(C4))", 12],
    ["SUM((A1):IF(TRUE,B2))", 26],
    ["(A1):B2", 1],
    ["SUM((A1):(5))", "#VALUE!"],
    ["SUM((IF(TRUE,A1)):B2)", 26],
    ["SUM((SUM(A1)):B2)", "#VALUE!"],
  ];
  answers.forEach(([formula, expected]) => {
    it(`=${formula} reads its range`, () => assert.equal(answerOf(formula), expected));
  });
});

describe(`rangeOperandBrackets: generated ranges (RANGE_BRACKETS_SEED=${SEED})`, () => {
  it("a range with bracketed reference ends answers as the range written without them", () => {
    const random = seededRandom(SEED);
    Array.from({ length: FORMULA_COUNT }, () => generatedBracketedRange(random)).forEach(({ formula, plain }) => {
      if (plain !== null) assert.deepEqual(answerOf(formula), answerOf(plain), `${formula} (RANGE_BRACKETS_SEED=${SEED})`);
    });
  });

  it("the reading leaves no bracket it would drop", () => {
    const random = seededRandom(SEED);
    Array.from({ length: FORMULA_COUNT }, () => generatedBracketedRange(random).formula).forEach((formula) => {
      const once = withRangeOperandBracketsDropped(formula);
      assert.equal(withRangeOperandBracketsDropped(once), once, `${formula} (RANGE_BRACKETS_SEED=${SEED})`);
    });
  });
});

// In the permitted two-operand shape, a sheet named among a call's arguments carries over to no neighbour of the call,
// so the chain keeps no bracket:
// `ROWS(($A2):CHOOSE(1,A6,Sheet2!F4:F1))` answered 1 where Excel, and the same formula without the brackets, answer 5.
const CALL_CHAIN_TRIALS = 150;
// A cell standing as an operand is a single cell: a bracketed range beside a call keeps main's reading.
const OWN_SHEET_CELLS = ["$A2", "A6", "B$3", "C4"];
const OWN_SHEET_REFERENCES = [...OWN_SHEET_CELLS, "A1:B2"];
const CALL_ARGUMENTS = ["Sheet2!F4:F1", "Sheet2!A1", "'Sheet2'!B2", "A3", "1"];
const FOREIGN_CELLS = ["Sheet2!A1", "'Sheet2'!B2"];

/** A chain operand drawn on its own: a cell, or a call answering a reference with perhaps a sheet among its arguments,
 *  which may answer another sheet's cell; written bare and, half the time, in brackets. */
function callChainOperand(random: Random): readonly [string, string] {
  const [reference, argument] = [pick(random, OWN_SHEET_REFERENCES), pick(random, CALL_ARGUMENTS)];
  const foreign = pick(random, FOREIGN_CELLS);
  const shapes = [
    pick(random, OWN_SHEET_CELLS),
    `CHOOSE(1,${reference},${argument})`,
    `IF(TRUE,${reference},${argument})`,
    `IF(TRUE,${foreign},${reference})`,
    `OFFSET(${reference},0,0)`,
    `OFFSET(${foreign},0,0)`,
  ];
  const bare = pick(random, shapes);
  return [random() < 0.5 ? `(${bare})` : bare, bare];
}

// Sheet2 holds the first sheet's numbers raised by this much, so a reference read on the wrong sheet shows; both sheets
// leave their last two rows blank.
const SHEET2_OFFSET = 1000;
const TWO_SHEET_ROWS = 12;
const FILLED_ROWS = 10;

const twoSheetGrid = (offset: number): { v: number | string }[][] =>
  Array.from({ length: TWO_SHEET_ROWS }, (_, row) =>
    Array.from({ length: 6 }, (_cell, col) => ({ v: row < FILLED_ROWS ? row * ROW_STEP + col + 1 + offset : "" })),
  );

/** What `formula` (with `=`) answers in the first of two sheets of numbers, errors by their code. */
function twoSheetAnswer(formula: string): unknown {
  const own = twoSheetGrid(0).map((row, at) => [...row, ...(at === 0 ? [{ v: formula }] : [])]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data: own },
    { name: "Sheet2", data: twoSheetGrid(SHEET2_OFFSET) },
  ]);
  const value = sheet?.data[0]?.[6];
  return errorCodeOf(value) ?? value;
}

describe(`a chain of cells and calls whose call names a sheet among its arguments (RANGE_BRACKETS_SEED=${SEED})`, () => {
  it("answers the issue's formula as it reads without the brackets", () => {
    assert.equal(twoSheetAnswer("=ROWS(($A2):CHOOSE(1,A6,Sheet2!F4:F1))"), 5);
    assert.equal(twoSheetAnswer("=ROWS((($A2)):CHOOSE(1,A6,Sheet2!F4:F1))"), 5);
    [
      "=ROWS((A2):IFS(TRUE,A6,FALSE,Sheet2!A1))",
      "=ROWS((A2):SWITCH(1,1,A6,Sheet2!A1))",
      "=ROWS((A2):INDEX(A6:A7,Sheet2!A1-1000))",
      '=ROWS((A2):INDIRECT("A6",Sheet2!A1>0))',
      "=ROWS((A2):IF(TRUE,A6,Sheet2!A1))",
      "=ROWS((A2):OFFSET(A6,0,0,Sheet2!A1-1000))",
    ].forEach((formula) => assert.equal(twoSheetAnswer(formula), 5, formula));
    ["=ROWS(($A2):IF(TRUE,Sheet2!A6))", "=ROWS($A2:IF(TRUE,Sheet2!A6))", "=SUM((A1):CHOOSE(1,Sheet2!B2))"].forEach((formula) =>
      assert.equal(twoSheetAnswer(formula), "#VALUE!", formula),
    );
    assert.equal(twoSheetAnswer("=SUM(OFFSET(Sheet2!A1,0,0):Sheet2!B2)"), 1 + 2 + 11 + 12 + 4 * SHEET2_OFFSET);
  });

  it("fails a chain whose call answers another sheet's cell on its left, as without the brackets", () => {
    ["=SUM(IF(TRUE,Sheet2!A6,A1):(B2))", "=SUM(IF(TRUE,Sheet2!A6,A1):B2)"].forEach((formula) => assert.equal(twoSheetAnswer(formula), "#VALUE!", formula));
  });

  it("reads a permitted chain in each function that reads its arguments at once, as without the brackets", () => {
    // A2:A6 holds 11, 21, 31, 41 and 51.
    const expected: readonly (readonly [string, number])[] = [
      ["COUNT", 5],
      ["COUNTA", 5],
      ["AVERAGE", 31],
      ["MIN", 11],
      ["MAX", 51],
    ];
    expected.forEach(([name, answer]) => {
      assert.equal(twoSheetAnswer(`=${name}((A2):CHOOSE(1,A6,Sheet2!A1))`), answer, name);
      assert.equal(twoSheetAnswer(`=${name}(A2:CHOOSE(1,A6,Sheet2!A1))`), answer, name);
    });
  });

  it("answers each generated chain as it reads without the brackets", () => {
    forTrials(SEED, CALL_CHAIN_TRIALS, (random) => {
      const operands = [callChainOperand(random), callChainOperand(random)];
      const outer = pick(random, ["ROWS", "COLUMNS", "SUM", "AREAS"]);
      const [written, bare] = [0, 1].map((at) => `=${outer}(${operands.map((operand) => operand[at]).join(":")})`);
      assert.deepEqual(twoSheetAnswer(written ?? ""), twoSheetAnswer(bare ?? ""), `${written} (RANGE_BRACKETS_SEED=${SEED})`);
    });
  });
});

// One row per call and argument count: the first mark is the call with every argument Sheet2!A1, then one mark per
// position holding A6:A7 instead; R is rewritten without the brackets, k keeps main's text. It is written out rather
// than derived, so a changed count or position rule fails here. An arity-1 call is checked without a range, since a
// range in place of its only sheet leaves no sheet, which main's rule already rewrites.
const ADMITTED: readonly (readonly [string, number, string])[] = [
  ["CHOOSE", 1, "k"],
  ["CHOOSE", 2, "RkR"],
  ["CHOOSE", 3, "RkRR"],
  ["CHOOSE", 4, "RkRRR"],
  ["CHOOSE", 255, "R"],
  ["CHOOSE", 256, "k"],
  ["IF", 1, "k"],
  ["IF", 2, "RkR"],
  ["IF", 3, "RkRR"],
  ["IF", 4, "kkkkk"],
  ["IFS", 1, "k"],
  ["IFS", 2, "RkR"],
  ["IFS", 3, "kkkk"],
  ["IFS", 4, "RkRkR"],
  ["IFS", 5, "kkkkkk"],
  ["IFS", 6, "RkRkRkR"],
  ["IFS", 254, "R"],
  ["IFS", 255, "k"],
  ["IFS", 256, "k"],
  ["SWITCH", 2, "kkk"],
  ["SWITCH", 3, "RkkR"],
  ["SWITCH", 4, "RkkRR"],
  ["SWITCH", 5, "RkkRkR"],
  ["SWITCH", 6, "RkkRkRR"],
  ["SWITCH", 254, "R"],
  ["SWITCH", 255, "k"],
  ["INDEX", 1, "k"],
  ["INDEX", 2, "RRk"],
  ["INDEX", 3, "RRkk"],
  ["INDEX", 4, "RRkkk"],
  ["INDEX", 5, "kkkkkk"],
  ["OFFSET", 2, "kkk"],
  ["OFFSET", 3, "RRkk"],
  ["OFFSET", 4, "RRkkk"],
  ["OFFSET", 5, "RRkkkk"],
  ["OFFSET", 6, "kkkkkkk"],
  ["INDIRECT", 1, "R"],
  ["INDIRECT", 2, "Rkk"],
  ["INDIRECT", 3, "kkkk"],
];
const written = (name: string, count: number, rangeAt: number): string =>
  `${name}(${Array.from({ length: count }, (_, at) => (at + 1 === rangeAt ? "A6:A7" : "Sheet2!A1")).join(",")})`;
const MARKS: ReadonlyMap<string, string> = new Map([
  ["SUM(B2:", "R"],
  ["SUM((B2):", "k"],
]);
// Anything but the bare or the kept text marks "?", so a corrupted rewrite fails the row.
const mark = (call: string): string => {
  const found = withRangeOperandBracketsDropped(`SUM((B2):${call})`);
  return [...MARKS].find(([start]) => found === `${start}${call})`)?.[1] ?? "?";
};

describe("which argument counts and range positions each chosen call admits", () => {
  it("reads each admitted token in an argument, and keeps a cell-shaped name off the grid", () => {
    const admitted = 'IF(1+2-3*4/5&"a"<1>0=TRUE^$A$1%,A6,Sheet2!A1+#N/A)';
    assert.equal(withRangeOperandBracketsDropped(`SUM((B2):${admitted})`), `SUM(B2:${admitted})`);
    assert.equal(twoSheetAnswer(`=SUM((B2):${admitted})`), twoSheetAnswer(`=SUM(B2:${admitted})`));
    assert.equal(mark("IF(1,A6,Sheet2!A1+XFD1048576)"), "R");
    ["XFE1", "A0", "XFD1048577"].forEach((name) => assert.equal(mark(`IF(1,A6,Sheet2!A1+${name})`), "k", name));
    assert.equal(mark("IF(1,A6,'Sheet2'!A1)"), "R");
    // A bare column is on the grid but no cell, so it stays a name here.
    assert.equal(mark("IF(1,A6,Sheet2!A1+A)"), "k");
  });

  it("reads a chain that ends before a comma, and keeps one with a space inside or an operator after it", () => {
    assert.equal(withRangeOperandBracketsDropped("SUM((B2):IF(1,A6,Sheet2!A1),1)"), "SUM(B2:IF(1,A6,Sheet2!A1),1)");
    assert.equal(twoSheetAnswer("=SUM((B2):IF(1,A6,Sheet2!A1),1)"), twoSheetAnswer("=SUM(B2:IF(1,A6,Sheet2!A1),1)"));
    ["SUM(( B2):IF(1,A6,Sheet2!A1))", "SUM((B2):IF(1,A6,Sheet2!A1)+0)"].forEach((formula) => assert.equal(withRangeOperandBracketsDropped(formula), formula));
  });

  it("keeps a group's other operands, checks the call that encloses the chain, and reads names in any case", () => {
    const rewrites: readonly (readonly [string, string])[] = [
      ["SUM((B2):(IF(1,A6,Sheet2!A1):A1))", "SUM((B2):IF(1,A6,Sheet2!A1):A1)"],
      ["SUM((B2):(1:2:IF(1,A6,Sheet2!A1)))", "SUM((B2):1:2:IF(1,A6,Sheet2!A1))"],
      ["SUM(ABS(1),(A2):CHOOSE(1,A6,Sheet2!A1))", "SUM(ABS(1),A2:CHOOSE(1,A6,Sheet2!A1))"],
      ["IFERROR(SUM(1),(A2):CHOOSE(1,A6,Sheet2!A1))", "IFERROR(SUM(1),(A2):CHOOSE(1,A6,Sheet2!A1))"],
      ["rows((a2):if(true,a6,Sheet2!F4:F1))", "rows(a2:if(true,a6,Sheet2!F4:F1))"],
      ["let(x,1,rows((a2):if(true,a6,Sheet2!F4:F1)))", "let(x,1,rows((a2):if(true,a6,Sheet2!F4:F1)))"],
      ["LAMBDA (x,ROWS((A2):CHOOSE(1,A6,Sheet2!A1)))(1)", "LAMBDA (x,ROWS((A2):CHOOSE(1,A6,Sheet2!A1)))(1)"],
      ["ROWS((A2):CHOOSE(1,A6,LET!A1))", "ROWS(A2:CHOOSE(1,A6,LET!A1))"],
    ];
    rewrites.forEach(([formula, expected]) => assert.equal(withRangeOperandBracketsDropped(formula), expected, formula));
    assert.equal(twoSheetAnswer("=rows((a2):if(true,a6,Sheet2!F4:F1))"), 5);
  });

  it("rewrites a chain only at an admitted count, with a range only where the call may answer it", () => {
    ADMITTED.forEach(([name, count, expected]) => {
      const positions = expected.length === 1 ? 0 : count;
      const found = Array.from({ length: positions + 1 }, (_, rangeAt) => mark(written(name, count, rangeAt))).join("");
      assert.equal(found, expected, `${name} with ${String(count)} arguments`);
    });
  });
});

describe("a chain whose call a range or an array decides, or which answers a range", () => {
  it("keeps a chain whose call a range decides, which may answer an array", () => {
    ["SUM((B2):IF(A1:A1,A6,Sheet2!A1))", "SUM((B2):SWITCH(1,A1:A1,A6,Sheet2!A1))", "SUM((B2):IFS(A1:A1,A6,1,Sheet2!A1))"].forEach((formula) => {
      assert.equal(withRangeOperandBracketsDropped(formula), formula);
      assert.equal(twoSheetAnswer(`=${formula}`), "#VALUE!", formula);
    });
  });

  // Each of IFS's and SWITCH's answering positions, SWITCH's default among them, may hold a range.
  it("reads a chain whose IFS or SWITCH answers a range, as without the brackets", () => {
    ["SWITCH(1,2,Sheet2!A1,A6:A7)", "SWITCH(1,1,A6:A7,Sheet2!A1)", "IFS(1,A6:A7,0,Sheet2!A1)"].forEach((call) => {
      const formula = `SUM((B2):${call})`;
      assert.equal(withRangeOperandBracketsDropped(formula), `SUM(B2:${call})`);
      assert.equal(twoSheetAnswer(`=${formula}`), twoSheetAnswer(`=SUM(B2:${call})`), formula);
    });
  });

  it("reads a permitted chain as the whole argument of COLUMNS and AREAS, as without the brackets", () => {
    assert.equal(twoSheetAnswer("=COLUMNS((B2):IF(1,A6,Sheet2!A1))"), 2);
    assert.equal(twoSheetAnswer("=AREAS((B2):IF(1,A6,Sheet2!A1))"), 1);
  });

  it("keeps a chain whose call an array decides, which no range can end", () => {
    [
      "=SUM((B2):IF({1},A6,Sheet2!A1))",
      "=SUM(IF({1},A6,Sheet2!A1):(B2))",
      "=SUM((B2):CHOOSE({1},A6,Sheet2!A1))",
      "=SUM((B2):IFS(0,Sheet2!A1,{1},A6))",
      "=SUM((B2):SWITCH(1,{1},A6,Sheet2!A1))",
    ].forEach((formula) => assert.equal(twoSheetAnswer(formula), "#VALUE!", formula));
  });
});

describe("a chain holding a name beside a call that names a sheet", () => {
  it("keeps its brackets, since the name's reference is bound only after they are read", () => {
    assert.equal(twoSheetAnswer("=LET(x,Sheet2!A1,SUM(x:(B2):IF(TRUE,Sheet2!C3)))"), "#VALUE!");
    assert.equal(twoSheetAnswer("=LET(x,A1,SUM(x:(B2)))"), 1 + 2 + 11 + 12);
  });
});

describe("a name bound to a reference on another sheet beside the range operator", () => {
  it("joins it to a cell of the formula's sheet as Excel does, #VALUE!, however the chain is written", () => {
    [
      "=LET(x,Sheet2!A1,SUM(x:B2))",
      "=LET(x,Sheet2!A1,SUM(x:(B2)))",
      "=LET(x,Sheet2!A1,ROWS(x:B2))",
      "=LET(x,Sheet2!A1,SUM(B2:x))",
      "=LET(x,Sheet2!A1, SUM(x : B2))",
      "=LET(x,'Sheet2'!B3,SUM(x:B2))",
      "=LET(x,INDEX(Sheet2!A1:A5,2),SUM(x:B2))",
      "=LET(x,IF(TRUE,Sheet2!C3),ROWS(x:B2))",
      "=SUM(MAP(Sheet2!A1:A2,LAMBDA(x,SUM(x:B2))))",
      "=SUM(BYROW(Sheet2!A1:B2,LAMBDA(x,SUM(INDEX(x,1,1):B2))))",
    ].forEach((formula) => assert.equal(twoSheetAnswer(formula), "#VALUE!", formula));
  });

  it("keeps a range within one sheet, and the name's reference used alone", () => {
    assert.equal(twoSheetAnswer("=LET(x,Sheet2!A1,SUM(x:OFFSET(Sheet2!B2,0,0)))"), 1001 + 1002 + 1011 + 1012);
    assert.equal(twoSheetAnswer("=LET(x,S!A1,SUM(x:B2))"), 1 + 2 + 11 + 12);
    assert.equal(twoSheetAnswer("=LET(x,Sheet2!A1,SUM(x)+ROWS(x))"), 1001 + 1);
  });

  it("answers a name bound to a missing sheet's reference as its bracketed form does", () => {
    ["ERROR.TYPE(x:B2)", "ERROR.TYPE(B2:x)"].forEach((use) =>
      assert.equal(twoSheetAnswer(`=LET(x,Absent!A1,${use})`), twoSheetAnswer(`=${use.replace("x", "(Absent!A1)")}`), use),
    );
  });
});

describe("a chain the relaxation does not reach", () => {
  it("keeps the group a row number would pair across", () => {
    assert.equal(twoSheetAnswer("=SUM(2:(3:4):5:IF(TRUE,#N/A,Sheet2!C1))"), "#VALUE!");
  });

  it("keeps a chain in a formula that binds names, with an invocation before a cell, or with a call inside a call, as on main", () => {
    assert.equal(twoSheetAnswer("=LET(f,LAMBDA(z,A1),SUM(f(Sheet2!A1):(B2):C3))"), "#VALUE!");
    assert.equal(twoSheetAnswer("=LET(CHOOSE,LAMBDA(z,A1),SUM(CHOOSE(Sheet2!A1):(B2):C3))"), "#VALUE!");
    assert.equal(twoSheetAnswer("=SUM(LAMBDA(y,y)(C3):(A1):CHOOSE(1,B2,Sheet2!C3))"), "#VALUE!");
    assert.equal(twoSheetAnswer("=SUM((B2):CHOOSE(1,OFFSET(A11,0,0),Sheet2!B1))"), "#VALUE!");
    assert.equal(twoSheetAnswer("=SUM((B2):CHOOSE(1,OFFSET (A11,0,0),Sheet2!B1))"), "#VALUE!");
    assert.equal(twoSheetAnswer('=SUM(IF(TRUE,INDIRECT ("A11"),Sheet2!A1):(B2))'), "#VALUE!");
  });

  it("keeps the permitted chain in a formula that binds names, as on main", () => {
    ["=LET(x,1,ROWS((A2):CHOOSE(1,A6,Sheet2!A1)))", "=LAMBDA(x,ROWS((A2):CHOOSE(1,A6,Sheet2!A1)))(1)"].forEach((formula) =>
      assert.equal(twoSheetAnswer(formula), 1, formula),
    );
  });

  it("keeps a chain whose call holds a bracket, such as INDEX over a union of areas on two sheets, as on main", () => {
    ["=SUM((B2):INDEX((A6,Sheet2!A1),1,1,1))", "=SUM(INDEX((A6,Sheet2!A1),1,1,1):(B2))", "=SUM((B2):INDEX((A6,Sheet2!A1),1,1))"].forEach((formula) =>
      assert.equal(twoSheetAnswer(formula), "#VALUE!", formula),
    );
  });

  // Only a two-operand chain standing alone as a whole argument is read as written: the rule names what is permitted
  // and keeps main's reading for everything else, safe chains included, rather than listing what may sit beside one.
  it("keeps a chain beside an intersection, grouped or not, as on main", () => {
    [
      "=SUM(CHOOSE(1,A1,Sheet2!B1):(B12) A11:A12)",
      "=SUM(A11:A12 (B12):CHOOSE(1,A1,Sheet2!B1))",
      "=SUM((CHOOSE(1,A1,Sheet2!B1):(B12)) A11:A12)",
      "=SUM(A11:A12 ((B12):CHOOSE(1,A1,Sheet2!B1)))",
    ].forEach((formula) => assert.equal(twoSheetAnswer(formula), 0, formula));
  });

  it("keeps a chain after a sheet mark, a spaced call, a group or a third operand, as on main", () => {
    assert.equal(twoSheetAnswer("=SUM(Sheet2!(A1):(B2))"), "#VALUE!");
    assert.equal(twoSheetAnswer("=ROWS(CHOOSE (1,A6,Sheet2!F4:F1):(A2))"), 1);
    assert.equal(twoSheetAnswer("=ROWS((CHOOSE(1,A6,Sheet2!F4:F1):(A2)))"), 1);
    assert.equal(twoSheetAnswer("=ROWS(($A2):(A1):CHOOSE(1,A6,Sheet2!A1))"), 1);
    assert.equal(twoSheetAnswer("=SUM(CHOOSE(1,A6,Sheet2!A1):(A2:(B3)))"), "#VALUE!");
    assert.equal(twoSheetAnswer("=SUM((A1:B3) (A1):B2)"), twoSheetAnswer("=SUM(A1:B3 A1:B2)"));
    assert.equal(withRangeOperandBracketsDropped("SUM((A1:B3) (A1):B2)"), "SUM((A1:B3) A1:B2)");
    assert.equal(withRangeOperandBracketsDropped("SUM(Sheet2!(A1):(B2))"), "SUM(Sheet2!A1:(B2))");
    ["ROWS(CHOOSE (1,A6,Sheet2!F4:F1):(A2))", "ROWS((CHOOSE(1,A6,Sheet2!F4:F1):(A2)))"].forEach((body) =>
      assert.equal(withRangeOperandBracketsDropped(body), body),
    );
  });

  it("reads the permitted chain on either side of the call, and as the whole formula", () => {
    assert.equal(twoSheetAnswer("=ROWS(CHOOSE(1,A6,Sheet2!F4:F1):(A2))"), 5);
    assert.equal(twoSheetAnswer("=SUM(1,(A2):CHOOSE(1,A6,Sheet2!F4:F1))"), 156);
    assert.equal(withRangeOperandBracketsDropped("SUM(1,(A2):CHOOSE(1,A6,Sheet2!F4:F1))"), "SUM(1,A2:CHOOSE(1,A6,Sheet2!F4:F1))");
    assert.equal(withRangeOperandBracketsDropped("(A2):CHOOSE(1,A6,Sheet2!F4:F1)"), "A2:CHOOSE(1,A6,Sheet2!F4:F1)");
  });
});

/** Whether `output` is `input` with only brackets and spaces left out, as many `(` as `)`. */
function onlyBracketsLeftOut(input: string, output: string): boolean {
  const left = { at: 0, opens: 0, closes: 0, other: 0 };
  [...input].forEach((char) => {
    if (output[left.at] === char) left.at += 1;
    else if (char === "(") left.opens += 1;
    else if (char === ")") left.closes += 1;
    else if (char !== " ") left.other += 1;
  });
  return left.at === output.length && left.other === 0 && left.opens === left.closes;
}

describe(`rangeOperandBrackets: generated mixed formulas (RANGE_BRACKETS_SEED=${SEED})`, () => {
  const random = seededRandom(SEED);
  const formulas = Array.from({ length: MIXED_FORMULA_COUNT }, (_, k) =>
    k % 2 === 0 ? chainFormula(random, 1 + Math.floor(random() * MOST_DEPTH)) : callChainFormula(random),
  );

  it("leaves out only brackets and the spaces inside them, a pair at a time", () => {
    formulas.forEach((formula) =>
      assert.ok(onlyBracketsLeftOut(formula, withRangeOperandBracketsDropped(formula)), `${formula} (RANGE_BRACKETS_SEED=${SEED})`),
    );
  });

  it("leaves no bracket it would drop", () => {
    formulas.forEach((formula) => {
      const once = withRangeOperandBracketsDropped(formula);
      assert.equal(withRangeOperandBracketsDropped(once), once, `${formula} (RANGE_BRACKETS_SEED=${SEED})`);
    });
  });
});

describe("a long formula of chains", () => {
  it("reads a long chain of bracketed calls naming a sheet, and many bracketed terms, in time far below cubic", () => {
    const calls = `SUM(${Array.from({ length: MANY_OPERANDS }, () => "(IF(1,A1,Sheet2!B1))").join(":")})`;
    const terms = Array.from({ length: MANY_OPERANDS }, () => "(A1):B2").join("+");
    const started_ms = performance.now();
    assert.equal(withRangeOperandBracketsDropped(calls), calls.replaceAll("(IF(1,A1,Sheet2!B1))", "IF(1,A1,Sheet2!B1)"));
    assert.equal(withRangeOperandBracketsDropped(terms), terms.replaceAll("(A1)", "A1"));
    // A timeout cannot fire while the rewrite holds the event loop, so the time is asserted after it returns.
    assert.ok(performance.now() - started_ms < MANY_OPERANDS_BUDGET_MS);
  });

  it("scans back from sibling chains naming a sheet no further than the chain before, whatever their number", () => {
    // Token 2 stands before every chain, so only a scan back past the chain before it reads it.
    const PREFIX_TOKEN = 2;
    const readsOfPrefix = (chainCount: number): number => {
      const body = `SUM(${"1+".repeat(64)}1,${Array.from({ length: chainCount }, () => "A1:IF(1,A1,S!B1)").join(",")})`;
      const reads = { count: 0 };
      const counted = new Proxy(formulaTokens(body, SPREADSHEET_ERRORS), {
        get: (target, key, receiver) => {
          if (key === String(PREFIX_TOKEN)) reads.count += 1;
          return Reflect.get(target, key, receiver);
        },
      });
      assert.equal(withRangeOperandBracketsDropped(body, counted), body);
      return reads.count;
    };
    const one = readsOfPrefix(1);
    assert.ok(readsOfPrefix(32) <= one * 2, `${readsOfPrefix(32)} reads of the prefix for 32 chains, ${one} for one`);
  });

  it("drops every bracket around a deeply grouped cell at once", () => {
    const grouped = `ROWS(${"(".repeat(LONG_CHAIN)}A1${")".repeat(LONG_CHAIN)}:IF(1,A2,Sheet2!A1))`;
    assert.equal(withRangeOperandBracketsDropped(grouped), "ROWS(A1:IF(1,A2,Sheet2!A1))");
  });

  it("keeps a chain a catcher defers, or a call written with an argument count it does not take, as on main", () => {
    ["=SUM(IFERROR((A2):CHOOSE(1,A6,Sheet2!F4:F1),99))", "=SUM(IFERROR((A2):IF(TRUE,A6,Sheet2!A1),99))", "=SUM((B2):IF(TRUE,A2,Sheet2!A1,0))"].forEach(
      (formula) => assert.equal(twoSheetAnswer(formula), "#VALUE!", formula),
    );
  });

  it("reads every permitted argument of a long formula as written", () => {
    const term = (k: number): string => `ROWS(${k % 2 === 0 ? "(A1):IF(1,A2,Sheet2!A1)" : "IF(1,A2,Sheet2!A1):(A1)"})`;
    const terms = Array.from({ length: LONG_CHAIN }, (_, k) => term(k));
    const bare = terms.map((text) => text.replace("(A1)", "A1"));
    assert.equal(withRangeOperandBracketsDropped(terms.join("+")), bare.join("+"));
  });

  it("keeps a long chain ending in a call naming a sheet, as on main", () => {
    const body = `SUM(${"(A1):".repeat(LONG_CHAIN)}CHOOSE(1,A1,Sheet2!B1))`;
    assert.equal(withRangeOperandBracketsDropped(body), body);
  });

  it("reads a bracket after a long run of spaces", () => {
    assert.equal(withRangeOperandBracketsDropped(`ROWS(${" ".repeat(LONG_SPACES)}(A1):B2)`), `ROWS(${" ".repeat(LONG_SPACES)}A1:B2)`);
  });

  it("keeps whole rows and columns, and a chain ending in an invocation, as on main", () => {
    assert.equal(twoSheetAnswer("=ROWS((2:3):CHOOSE(1,A2,Sheet2!C3))"), 2);
    assert.equal(twoSheetAnswer("=COLUMNS((A:B):CHOOSE(1,A2,Sheet2!C3))"), 2);
    assert.equal(twoSheetAnswer("=ROWS(IF(TRUE,A2,Sheet2!C3):(2:3))"), 2);
    assert.equal(twoSheetAnswer("=SUM((A1):CHOOSE(1,B2,Sheet2!C3):LAMBDA(y,y)(C3))"), "#VALUE!");
  });
});

describe("a chain nested in a bracketed operand", () => {
  const nested = (depth: number, wrap: (inner: string) => string, innermost: string): string =>
    Array.from({ length: depth }).reduce<string>((inner) => wrap(inner), innermost);

  // In a child stopped at a deadline: a synchronous rewrite holds the event loop, so no timer here could stop it.
  const rewrittenInChild = (innermost: string): string => {
    const child = spawnSync(process.execPath, ["--import", "tsx", NESTED_CHILD, String(NESTED_DEPTH), innermost], {
      encoding: "utf8",
      timeout: NESTED_TIMEOUT_MS,
    });
    assert.equal(child.error, undefined, `the rewrite did not finish within ${NESTED_TIMEOUT_MS} ms`);
    return child.stdout;
  };

  it("drops the brackets of a deep left-nested chain in time far below exponential", () => {
    assert.equal(rewrittenInChild("A1"), `A1${":B2".repeat(NESTED_DEPTH)}`);
  });

  it("drops the brackets of a deep right-nested chain", () => {
    assert.equal(withRangeOperandBracketsDropped(nested(NESTED_DEPTH, (inner) => `A1:(${inner})`, "B2")), `${"A1:".repeat(NESTED_DEPTH)}B2`);
  });

  it("keeps the brackets of a nested chain naming a sheet, at every level", () => {
    assert.equal(
      rewrittenInChild("Sheet2!A1"),
      nested(NESTED_DEPTH, (inner) => `(${inner}):B2`, "Sheet2!A1"),
    );
  });
});

describe("the argument counts a listed call is permitted with", () => {
  it("keeps a chain whose call holds an array constant, which may decide it by an array", () => {
    ["ROWS((A2):IF(TRUE,A6,Sheet2!A1+{1,2}))", "SUM((B2):IFS(TRUE,A6,Sheet2!A1+{1,2}))"].forEach((formula) =>
      assert.equal(withRangeOperandBracketsDropped(formula), formula),
    );
    assert.equal(twoSheetAnswer("=SUM((B2):IFS(TRUE,A6,Sheet2!A1+{1,2}))"), "#VALUE!");
  });

  it("takes CHOOSE with up to 254 values and IFS with up to 127 pairs, as Excel does", () => {
    const choose = (values: number): string => `CHOOSE(1,A6,Sheet2!A1${",1".repeat(values - 2)})`;
    const ifs = (pairs: number): string => `IFS(TRUE,A6,FALSE,Sheet2!A1${",FALSE,1".repeat(pairs - 2)})`;
    assert.equal(twoSheetAnswer(`=ROWS((A2):${choose(254)})`), twoSheetAnswer(`=ROWS(A2:${choose(254)})`));
    assert.equal(twoSheetAnswer(`=ROWS((A2):${ifs(127)})`), twoSheetAnswer(`=ROWS(A2:${ifs(127)})`));
    assert.equal(withRangeOperandBracketsDropped(`ROWS((A2):${ifs(128)})`), `ROWS((A2):${ifs(128)})`);
    assert.equal(withRangeOperandBracketsDropped(`ROWS((A2):${choose(255)})`), `ROWS((A2):${choose(255)})`);
  });
});
