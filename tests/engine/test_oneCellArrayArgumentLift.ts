// A call taking one value in an argument is lifted over a one-cell array there wherever it is read, as the same array
// bound by LET is (#979): `=SEQUENCE({2})` answers 1, as Excel lifts it, not the two cells `=SEQUENCE(2)` spills.
// The generated check: a direct form answers as its LET form. Rerun with ONE_CELL_LIFT_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { calculateWith, loadCustomFunctions } from "../../src/engine/customFunctions.ts";
import { cellFormulaDepth, enterCellFormula, leaveCellFormulas } from "../../src/engine/drawingOffsetBase.ts";
import { beginReplayedFormula, endReplayedFormula, enterOneCellLiftFormula, permitsOneCellLift } from "../../src/engine/oneCellLiftPermitted.ts";
import type { CellValue, DefinedNameSpec } from "../../src/engine/types.ts";
import { spilledBlockBeside, spilledColumnBeside, valueBelow } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const FORMULA_ROW = 0;
const FORMULA_COLUMN = 2;
const READ_ROWS = 3;

/** The sheet's rows with `formula` in C1, A1 = 1, A3 = 3, and C2 holding `below` (blank when null). */
function calculated(formula: string, below: number | null): CellValue[][] {
  const data = [
    [{ v: 1 }, null, { v: formula }],
    [null, null, below === null ? null : { v: below }],
    [{ v: 3 }, null, null],
  ];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data ?? [];
}

/** Column C from row 1 down (`calculated`). */
function columnC(formula: string, below: number | null = null): CellValue[] {
  const rows = calculated(formula, below);
  return Array.from({ length: READ_ROWS }, (_, row) => rows[FORMULA_ROW + row]?.[FORMULA_COLUMN] ?? null);
}

/** Row 1 from C across (`calculated`). */
function rowOne(formula: string): CellValue[] {
  const rows = calculated(formula, null);
  return Array.from({ length: READ_ROWS }, (_, column) => rows[FORMULA_ROW]?.[FORMULA_COLUMN + column] ?? null);
}

const BELOW = 99;
const MAKEARRAY_DRAWS = [0.4, 0.7, 0.2, 0.9, 0.3, 0.5];
const DRAWS = [0.4, 0.7, 0.2, 0.9];

describe("a one-cell array argument", () => {
  it("answers the issue's table alike written directly and bound by LET", () => {
    const rows: readonly (readonly [string, string])[] = [
      ["=SEQUENCE(SORT(0.8)*2+1)", "=LET(h,SORT(0.8),SEQUENCE(h*2+1))"],
      ["=INDEX(A1:A3,SORT(0.8)<0.5)", "=LET(h,SORT(0.8),INDEX(A1:A3,h<0.5))"],
    ];
    rows.forEach(([direct, bound]) => {
      assert.deepEqual(columnC(direct), [1, null, null], direct);
      assert.deepEqual(columnC(direct, BELOW), [1, BELOW, null], direct);
      assert.deepEqual(columnC(direct), columnC(bound), bound);
    });
  });

  it("lifts a call in the cell's own formula and under an aggregate", () => {
    ["=SEQUENCE({2})", "=SEQUENCE({2},2)", "=SEQUENCE(LET(h,{2},h))", "=SUM(SEQUENCE({2}))"].forEach((formula) =>
      assert.deepEqual(columnC(formula), [1, null, null], formula),
    );
    assert.deepEqual(columnC("=SUM(IFERROR(SEQUENCE({2}),0))"), [1, null, null]);
    assert.deepEqual(columnC("=AVERAGE(SEQUENCE(5,1,2+{5}))"), [7, null, null]);
  });

  it("is lifted over a catcher answering its one-cell array argument, as its LET form", () => {
    assert.deepEqual(columnC("=SEQUENCE(IFERROR({2},0))"), [1, null, null]);
    assert.deepEqual(columnC("=SEQUENCE(IFNA(SORT(2),0))"), [1, null, null]);
    assert.deepEqual(columnC("=SEQUENCE(IFERROR({2}+0,0))"), [1, null, null]);
    assert.deepEqual(columnC("=SEQUENCE(IFNA(SORT(2)+0,0))", BELOW), [1, BELOW, null]);
    assert.deepEqual(columnC("=SEQUENCE(IFERROR(2,{3}))"), columnC("=LET(h,IFERROR(2,{3}),SEQUENCE(h))"));
    assert.deepEqual(columnC("=SEQUENCE(IFERROR(2+0,0))"), [1, 2, null]);
  });

  it("is lifted over a call that was itself lifted over a one-cell array, as its LET form", () => {
    ["=SEQUENCE(INDEX(A3:A3,{0}))", "=SEQUENCE(INDEX(A3:A3,{0}+0))", "=SEQUENCE(INDEX(A3:A3,SORT(2)-2))", "=SEQUENCE(IFERROR(INDEX(A3:A3,{0})+0,0))"].forEach(
      (formula) => assert.deepEqual(columnC(formula), [1, null, null], formula),
    );
    assert.deepEqual(columnC("=SEQUENCE(INDEX(A3:A3,0))"), [1, 2, 3]);
    assert.deepEqual(columnC("=SEQUENCE(ABS({2}))"), [1, null, null]);
  });
});

describe("a one-cell array argument beside other arguments and directions", () => {
  it("lifts only over an operand that answered an array, as its LET form", () => {
    const operands = [
      ['REGEXEXTRACT("2","2")', [1, 2, null]],
      ["IFERROR(SEQUENCE(0),2)", [1, 2, null]],
      ["IF(INDEX(A1,1),2,SEQUENCE(4))", [1, 2, null]],
      ["CHOOSE(INDEX(A1,1),2,SORT(4))", [1, 2, null]],
      ["ABS(LET(t,2,t))", [1, 2, null]],
      ["IFERROR(LET(t,{2},t),0)", [1, null, null]],
      ["ABS(LET(t,{2},t))", [1, null, null]],
    ] as const;
    operands.forEach(([operand, answer]) => {
      const direct = `=SEQUENCE(${operand})`;
      assert.deepEqual(columnC(direct), answer, direct);
      assert.deepEqual(columnC(direct), columnC(`=LET(h,${operand},SEQUENCE(h))`), direct);
    });
  });

  it("reads a lookup's table and its other arguments as its LET form does", () => {
    const pairs: readonly (readonly [string, string])[] = [
      [
        '=IFERROR(VLOOKUP(1,SORT(IF(RAND()<0.5,{1;2},{3;4})),SORT(RAND())/0,FALSE),99)&"|"&RAND()',
        '=LET(t,SORT(IF(RAND()<0.5,{1;2},{3;4})),h,SORT(RAND()),IFERROR(VLOOKUP(1,t,h/0,FALSE),99)&"|"&RAND())',
      ],
      [
        '=IFERROR(HLOOKUP(1,SORT(IF(RAND()<0.5,{1,2},{3,4})),SORT(RAND())/0,FALSE),99)&"|"&RAND()',
        '=LET(t,SORT(IF(RAND()<0.5,{1,2},{3,4})),h,SORT(RAND()),IFERROR(HLOOKUP(1,t,h/0,FALSE),99)&"|"&RAND())',
      ],
    ];
    pairs.forEach(([direct, bound]) =>
      assert.deepEqual(
        withScriptedDraws(DRAWS, () => valueBelow([], direct)),
        withScriptedDraws(DRAWS, () => valueBelow([], bound)),
        direct,
      ),
    );
  });

  it("answers one cell across as well as down", () => {
    assert.deepEqual(rowOne("=SEQUENCE({2},2)"), [1, null, null]);
    assert.deepEqual(rowOne("=SEQUENCE(1,{2})"), [1, null, null]);
    assert.deepEqual(rowOne("=SEQUENCE(1,2)"), [1, 2, null]);
  });

  it("reads a value, a reference and a call answering one value as before", () => {
    assert.deepEqual(columnC("=SEQUENCE(2)"), [1, 2, null]);
    assert.deepEqual(columnC("=SEQUENCE(A3)"), [1, 2, 3]);
    assert.deepEqual(columnC("=SEQUENCE(INDEX(A1:A3,3))"), [1, 2, 3]);
    assert.deepEqual(columnC("=SEQUENCE(MAX(A1:A3))"), [1, 2, 3]);
    assert.deepEqual(columnC("=INDEX(A1:A3,0)"), [1, 0, 3]);
    assert.deepEqual(columnC("=SEQUENCE(2)", BELOW), ["#SPILL!", BELOW, null]);
  });

  it("keeps the type of the one-cell answer an array", () => {
    assert.deepEqual(columnC("=TYPE(SEQUENCE({2}))"), [64, null, null]);
    assert.deepEqual(columnC("=TYPE(SEQUENCE(SORT(2)))"), [64, null, null]);
  });
});

const SEED = Number(process.env["ONE_CELL_LIFT_SEED"] ?? Date.now());
const CASES = 60;
const ARRAYS = [
  "{2}",
  "SORT(2)",
  "{0.8}*2+1",
  "SORT(0.8)*2+1",
  "{TRUE}",
  "SORT(3)-1",
  "{3}",
  "TOCOL(2)",
  "IFERROR({2},0)",
  "IFNA(SORT(0.8),0)*2+1",
  "IFERROR({0.8}*2+1,0)",
];
const CALLS = ["SEQUENCE(_)", "SEQUENCE(_,2)", "SEQUENCE(2,_)", "INDEX(A1:A3,_)", "INDEX(A1:A3,_-1)", "RANDARRAY(_)*0+5"];
const READERS = ["=_", "=SUM(_)", "=IF(TRUE,_)", "=ROWS(_)", "=IFERROR(_,0)", "=_+0"];

describe(`a direct form answers as its LET form (seed ${SEED})`, () => {
  it("over generated arrays, calls and readers", () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }, () => [pick(random, ARRAYS), pick(random, CALLS), pick(random, READERS)] as const).forEach(([array, call, reader]) => {
      const direct = reader.replace("_", call.replace("_", array));
      const bound = `=LET(h,${array},${reader.slice(1).replace("_", call.replace("_", "h"))})`;
      assert.deepEqual(columnC(direct), columnC(bound), `${direct} vs ${bound} (seed ${SEED})`);
    });
  });
});

describe("a call lifted over a one-cell array beside ranges (#979)", () => {
  it("ends a range at a choice decided over a one-cell array, as main and its LET form", () => {
    const column = [[1], [2], [3]];
    assert.deepEqual(valueBelow(column, "=SUM(IF(ABS({1}),A1,A2):A3)"), 6);
    assert.deepEqual(valueBelow(column, "=SUM(A1:IF(ABS({1}),A3,A2))"), 6);
    assert.deepEqual(valueBelow(column, "=COUNTIF(CHOOSE(ABS({1}),A1,A2):A3,1)"), 1);
    const direct = "=SUM(IF(ABS({1}*RAND()),A1,A2):A3)";
    const bound = "=LET(h,ABS({1}*RAND()),SUM(IF(h,A1,A2):A3))";
    assert.deepEqual(
      withScriptedDraws(DRAWS, () => valueBelow(column, direct)),
      { answer: 6, draws: 1 },
    );
    assert.deepEqual(
      withScriptedDraws(DRAWS, () => valueBelow(column, bound)),
      { answer: 6, draws: 1 },
    );
  });

  it("lifts over a one-cell array beside a one-cell range", () => {
    ["IFERROR({2}+A1:A1,0)", "ABS({2}+A1:A1)", "ROUND({2},A1:A1)"].forEach((operand) => {
      assert.deepEqual(columnC(`=SEQUENCE(${operand})`), [1, null, null], operand);
      assert.deepEqual(columnC(`=LET(h,${operand},SEQUENCE(h))`), [1, null, null], operand);
    });
    assert.deepEqual(columnC("=SEQUENCE(ABS(A3:A3))"), [1, 2, 3]);
  });

  it("keeps the lift where the call answers through a rewrite or a blank element", () => {
    const operands = [
      ["IFERROR({2},INDEX(A3,1))", [1, null, null]],
      ["MATCH({3},A1:A3,0+0)", [1, null, null]],
      ["INDEX(B1:B2,{1})+2", [1, null, null]],
      ["IFERROR(2,INDEX(A3,1))", [1, 2, null]],
      ["SUM(ABS({2}))", [1, 2, null]],
      ["INDEX(B1:B2,1)+2", [1, 2, null]],
    ] as const;
    operands.forEach(([operand, answer]) => {
      assert.deepEqual(columnC(`=SEQUENCE(${operand})`), answer, operand);
      assert.deepEqual(columnC(`=LET(h,${operand},SEQUENCE(h))`), answer, operand);
    });
  });

  it("leaves a choice decided on one value unlifted, whatever its unused arms hold", () => {
    ["IFERROR(LET(t,2,t),{4})", "IF(LET(t,1,t),2,{4})", "CHOOSE(LET(t,1,t),2,{4})", "SWITCH(LET(t,1,t),1,2,{4})"].forEach((operand) =>
      assert.deepEqual(columnC(`=SEQUENCE(${operand})`), [1, 2, null], operand),
    );
    assert.deepEqual(columnC("=SEQUENCE(IF(ABS({1}),3,0))"), [1, null, null]);
  });
});

describe("a call lifted over a one-cell array beside a draw (#979)", () => {
  it("reads a drawing MAKEARRAY under a catcher as it always did", () => {
    const formula = "=SUM(IFERROR(MAKEARRAY(SORT(2+0*RAND()),1,LAMBDA(i,j,IF(i=1,RAND(),0))),9))";
    assert.deepEqual(
      withScriptedDraws(MAKEARRAY_DRAWS, () => valueBelow([], formula)),
      { answer: 0.3, draws: 5 },
    );
  });

  it("reads a cell formula naming a draw, a sample or the clock as it always did", () => {
    const script = [0.2, 0.7, 0.4];
    const drawn = (formula: string): { answer: CellValue[]; draws: number } => withScriptedDraws(script, () => columnC(formula));
    assert.deepEqual(drawn("=ABS(SEQUENCE({2},1,RAND())+0)"), { answer: [0.2, 1.2, null], draws: 1 });
    assert.deepEqual(drawn("=IFERROR(SEQUENCE({2},1,RAND())+0,0)"), { answer: [0.2, 1.2, null], draws: 1 });
    assert.deepEqual(drawn("=ABS(SEQUENCE({2})+SORT(RAND()))"), { answer: [1.2, 2.2, null], draws: 1 });
    ["=SEQUENCE(ABS(RANDARRAY(1,1,2,2,TRUE)+0))", "=SEQUENCE({2},1,IF(NOW()>0,A1,A3))", "=SEQUENCE({2},1,SUM(SAMPLE(A1:A3,1,42)))"].forEach((formula) =>
      assert.deepEqual(columnC(formula), [1, 2, null], formula),
    );
  });

  it("lifts in a cell formula that only reads a drawing cell", () => {
    const column = [["=RAND()"], [""], [""]];
    assert.deepEqual(spilledColumnBeside("=SEQUENCE({2})+0*A1", column), [1]);
    assert.deepEqual(spilledColumnBeside("=SEQUENCE(2)+0*A1", column), [1, 2]);
  });
});

const ALWAYS_DRAWN = 0.2;
const DRAWS_SCRIPTED = 12;
const CONSTANT_DRAWS = Array<number>(DRAWS_SCRIPTED).fill(ALWAYS_DRAWN);
const SPLIT_DRAWS = [0.2, 0.2, 0.2, 0.9, 0.9, 0.9, 0.9];

interface DatabaseSheet {
  criterion: string;
  caller: string;
  draws?: readonly number[];
  names?: DefinedNameSpec[];
}

/** B2's own answer and C1's and C2's under `caller` over the records in A1:A3, B1:B2 its criteria, with draws scripted. */
function criterionAndDatabase({ criterion, caller, draws = CONSTANT_DRAWS, names = [] }: DatabaseSheet): { answer: CellValue[]; draws: number } {
  const data = [
    [{ v: "Field" }, { v: "Test" }, { v: caller }],
    [{ v: 2 }, { v: criterion }, { v: "" }],
    [{ v: 3 }, { v: "" }, { v: "" }],
  ];
  return withScriptedDraws(draws, () => {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, ...(names.length === 0 ? {} : { names }) }]);
    return [sheet?.data[1]?.[1] ?? null, sheet?.data[0]?.[2] ?? null, sheet?.data[1]?.[2] ?? null];
  });
}

const DSUM_CALL = "=DSUM(A1:A3,1,B1:B2)";

describe("a database criterion replayed per record (#979)", () => {
  it("replays a criterion as it always did, whatever the calling cell holds", () => {
    const lifted = "=SUM(SEQUENCE({2}))=1";
    const drawing = "=SUM(ABS(SEQUENCE({2},1,RAND())+0))>1";
    const answered = (criterion: string, caller: string): { answer: CellValue[]; draws: number } => criterionAndDatabase({ criterion, caller });
    assert.deepEqual(answered(lifted, DSUM_CALL), { answer: [true, 0, ""], draws: 0 });
    assert.deepEqual(answered(lifted, `${DSUM_CALL}+0*RAND()`), { answer: [true, 0, ""], draws: 1 });
    ['=SUM(SEQUENCE({2}))+0*LEN("a")=1', "=SUM(SEQUENCE({2}))+0*A$2=1", "=SUM(SEQUENCE({2}))+0*$A$2=1"].forEach((criterion) =>
      assert.deepEqual(answered(criterion, DSUM_CALL), { answer: [true, 0, ""], draws: 0 }, criterion),
    );
    assert.deepEqual(answered(drawing, DSUM_CALL), { answer: [true, 5, ""], draws: 3 });
    assert.deepEqual(answered(drawing, `${DSUM_CALL}+0*RAND()`), { answer: [true, 5, ""], draws: 4 });
  });

  it("reads a call holding a database function as it always did, since it replays its criteria", () => {
    const answered = (caller: string): { answer: CellValue[]; draws: number } => criterionAndDatabase({ criterion: "=RAND()<0.5", caller, draws: SPLIT_DRAWS });
    assert.deepEqual(answered("=ABS(SEQUENCE({2},1,DSUM(A1:A3,1,B1:B2))+0)"), { answer: [true, 5, 6], draws: 3 });
    assert.deepEqual(answered("=ABS(SEQUENCE({2})+DSUM(A1:A3,1,B1:B2))"), { answer: [true, 6, 2], draws: 5 });
  });

  it("replays a criterion naming a defined name as it always did", () => {
    const named = (criterion: string, refersTo: string): { answer: CellValue[]; draws: number } =>
      criterionAndDatabase({ criterion, caller: DSUM_CALL, names: [{ name: "Tax", refersTo }] });
    assert.deepEqual(named("=SUM(SEQUENCE({2}))+Tax=3", "=0"), { answer: [true, 5, ""], draws: 0 });
    assert.deepEqual(named("=SUM(ABS(SEQUENCE({2},1,Tax)+0))>1", "=RAND()"), { answer: [true, 5, ""], draws: 3 });
    const offGrid = [
      { name: "XFE1", refersTo: "=RAND()" },
      { name: "XFE2", refersTo: "=RAND()" },
    ];
    assert.deepEqual(criterionAndDatabase({ criterion: "=SUM(ABS(SEQUENCE({2},1,XFE1)+0))>1", caller: DSUM_CALL, names: offGrid }), {
      answer: [true, 5, ""],
      draws: 3,
    });
  });
});

describe("a one-cell lift beside what reads as it always did (#979)", () => {
  it("answers a lift whose first cell fails as before", () => {
    const column = [[1], [2], [3]];
    [
      ["=MAX(SEQUENCE(IFERROR(INDEX({#N/A;3},{0}),2)))", 1],
      ["=MAX(SEQUENCE(IFNA(INDEX({#N/A;3},{0}),2)))", 1],
      ["=MAX(SEQUENCE(ISERROR(INDEX({#N/A;3},{0}))+1))", 1],
      ["=MAX(SEQUENCE(IFERROR(SEQUENCE(0),2)))", 2],
    ].forEach(([formula, answer]) => assert.equal(valueBelow(column, String(formula)), answer, String(formula)));
  });

  it("reads a cell formula handing on a workbook function bare as it always did", async () => {
    const functions = [{ name: "LIFTADD", params: ["x", "y"], body: "return Number(x)+Number(y);" }];
    const set = await loadCustomFunctions([{ functions }]);
    const spilled = (formula: string): CellValue[] => {
      const sheet = {
        name: "S",
        functions,
        data: [
          [{ v: 2 }, { v: formula }],
          [{ v: 3 }, { v: "" }],
          [{ v: "" }, { v: "" }],
        ],
      };
      return calculateWith(set, () => new SpreadsheetEngine().calculate(sheet, [sheet])).data.map((row) => row[1] ?? null);
    };
    try {
      assert.deepEqual(spilled("=SEQUENCE({2},1,REDUCE(1,A1:A2,LIFTADD))"), [6, 7, ""]);
      assert.deepEqual(spilled("=SEQUENCE({2},1,REDUCE(1,A1:A2,LAMBDA(x,y,LIFTADD(x,y))))"), [6, 7, ""]);
    } finally {
      set.dispose();
    }
  });

  it("refuses the lift inside a database criterion replay and restores the calling cell's decision", () => {
    const depth = cellFormulaDepth();
    enterCellFormula(true);
    enterOneCellLiftFormula(["SEQUENCE({2})", "SEQUENCE({2})"]);
    try {
      assert.equal(permitsOneCellLift(), true);
      const replayed = beginReplayedFormula();
      assert.equal(permitsOneCellLift(), false);
      endReplayedFormula(replayed);
      assert.equal(permitsOneCellLift(), true);
    } finally {
      leaveCellFormulas(depth);
    }
  });
});

describe("a call lifted over a one-cell array, read by a slice or a choice (#979)", () => {
  recordedCases("one-cell-lift-owner-excel.json").forEach((recorded) => {
    it(`${recorded.id}: ${recorded.formula} (owner-observed in Excel)`, () => assertRecordedCase(recorded));
  });

  it("answers its whole answer to a reader that passes it on, as on main", () => {
    [
      "=MAX(SEQUENCE(TAKE(SEQUENCE({2},1,2),2)))",
      "=MAX(SEQUENCE(DROP(SEQUENCE({2},1,2),0)))",
      "=MAX(SEQUENCE(CHOOSECOLS(SEQUENCE({2},1,2),1)))",
      "=MAX(SEQUENCE(CHOOSEROWS(SEQUENCE(1,{2},2),1)))",
      "=MAX(SEQUENCE(IF(TRUE,SEQUENCE({2},1,2))))",
      "=MAX(SEQUENCE(CHOOSE(1,SEQUENCE({2},1,2))))",
      "=MAX(SEQUENCE(IFS(TRUE,SEQUENCE({2},1,2))))",
      "=MAX(SEQUENCE(SWITCH(1,1,SEQUENCE({2},1,2))))",
      "=MAX(SEQUENCE(IFERROR(1/0,SEQUENCE({2},1,2))))",
      "=MAX(SEQUENCE(IFNA(NA(),SEQUENCE({2},1,2))))",
      "=MAX(SEQUENCE(INDEX(SEQUENCE({2},1,2),0)))",
    ].forEach((formula) => assert.equal(valueBelow([], formula), 1, formula));
    ["=TYPE(TAKE(SEQUENCE({2},1,2),2))", "=TYPE(IF(TRUE,SEQUENCE({2})))"].forEach((formula) => assert.equal(valueBelow([], formula), 64, formula));
    assert.deepEqual(columnC("=IF(TRUE,SEQUENCE({2}))"), [1, 2, null]);
    assert.deepEqual(columnC("=ROWS(SEQUENCE({3}))"), [3, null, null]);
  });
});

describe("a lift read through a wrapper, a rewrite or brackets (#979)", () => {
  const A1_TO_A3 = [[1], [2], [3]];

  it("passes a wrapper's whole answer to a slice or a choice, as on main", () => {
    [
      "=MAX(SEQUENCE(TAKE(SEQUENCE({2},1,2)+0,2)))",
      "=MAX(SEQUENCE(TAKE(ABS(SEQUENCE({2},1,2)),2)))",
      "=MAX(SEQUENCE(IF(TRUE,SEQUENCE({2},1,2)+0)))",
      "=MAX(SEQUENCE(IFERROR(1/0,SEQUENCE({2},1,2)+0)))",
      "=MAX(SEQUENCE(INDEX(SEQUENCE({2},1,2)+0,0)))",
    ].forEach((formula) => assert.equal(valueBelow([], formula), 1, formula));
    ["=TYPE(TAKE(SEQUENCE({2},1,2)+0,2))", "=TYPE(TAKE(ABS(SEQUENCE({2},1,2)),2))"].forEach((formula) => assert.equal(valueBelow([], formula), 64, formula));
  });

  it("answers the owner's case and its LET form alike", () => {
    ["=MAX(SEQUENCE(TAKE(SEQUENCE({2},1,2),2)))", "=LET(h,SEQUENCE({2},1,2),MAX(SEQUENCE(TAKE(h,2))))", "=LET(h,{2},SUM(SEQUENCE(h,2)))"].forEach((formula) =>
      assert.equal(valueBelow([], formula), 1, formula),
    );
  });

  it("lifts under an aggregate inside the cell's own expression, and reads a shape whole", () => {
    assert.equal(valueBelow([], "=SUM(SEQUENCE({2}))+0"), 1);
    assert.equal(valueBelow([], "=SUM(SEQUENCE({2}))=1"), true);
    ["=ROWS(MAKEARRAY({3},1,LAMBDA(r,c,r)))", "=LET(h,{3},ROWS(MAKEARRAY(h,1,LAMBDA(r,c,r))))"].forEach((formula) =>
      assert.equal(valueBelow([], formula), 3, formula),
    );
  });

  it("lifts a wrapper read where every argument is one value", () => {
    ["=MAX(SEQUENCE(SEQUENCE({2},1,2)+0))", "=MAX(SEQUENCE(1+SEQUENCE({2},1,2)))", "=SUM(SEQUENCE(SEQUENCE({2},1,2)+0))"].forEach((formula) =>
      assert.equal(valueBelow([], formula), 1, formula),
    );
  });

  it("reads an argument after a rewritten one as it reads it in either order", () => {
    [
      ["=SUM(MATCH({3},A1:A3,0+0),SEQUENCE({2}))", "=SUM(SEQUENCE({2}),MATCH({3},A1:A3,0+0))"],
      ["=SUM(IFERROR({2},INDEX(A3,1)),SEQUENCE({2}))", "=SUM(SEQUENCE({2}),IFERROR({2},INDEX(A3,1)))"],
    ].forEach(([written, reversed = ""]) => {
      assert.equal(valueBelow(A1_TO_A3, written), valueBelow(A1_TO_A3, reversed), written);
    });
    assert.equal(valueBelow(A1_TO_A3, "=SUM(MATCH({3},A1:A3,0+0),SEQUENCE({2}))"), 4);
    assert.equal(valueBelow(A1_TO_A3, "=SUM(IFERROR({2},INDEX(A3,1)),SEQUENCE({2}))"), 5);
  });

  it("answers the cell's own call in brackets or rewritten as it answers it bare", () => {
    ["=(SEQUENCE({2}))", "=((SEQUENCE({2})))", "=(INDEX(A1:A3,{0}))", "=SEQUENCE({2},1,IF(A1>0,INDEX(A1,1),3))", "=INDEX((A1:A2,A2:A3),{0},1,1+0)"].forEach(
      (formula) => assert.deepEqual(spilledBlockBeside(formula, A1_TO_A3), [[1]], formula),
    );
  });
});

describe("a lift a handler reads again, a choice's arm and an operator's rewrite (#979)", () => {
  const TWO_TO_FOUR = [[2], [3], [4]];
  const answersAsLetForm = (direct: string, letForm: string, expected: CellValue[][]): void => {
    assert.deepEqual(spilledBlockBeside(direct, TWO_TO_FOUR), expected, direct);
    assert.deepEqual(spilledBlockBeside(letForm, TWO_TO_FOUR), expected, letForm);
  };

  it("reads a place a handler takes as one value as the lift read it", () => {
    answersAsLetForm("=INDEX(A1:A3,SEQUENCE({2})+0)", "=LET(h,{2},INDEX(A1:A3,SEQUENCE(h)+0))", [[2]]);
    answersAsLetForm("=XLOOKUP(SEQUENCE({2})+1,A1:A3,A1:A3)", "=LET(h,{2},XLOOKUP(SEQUENCE(h)+1,A1:A3,A1:A3))", [[2]]);
    assert.deepEqual(spilledBlockBeside("=INDEX(SEQUENCE({2},1,2)+0,0)", TWO_TO_FOUR), [[2], [3]]);
  });

  it("reads a choice's arms at the size of a decision lifted over one cell", () => {
    answersAsLetForm("=IF(SEQUENCE({2})=1,SEQUENCE(SORT(2),1,7),0)", "=LET(h,{2},IF(SEQUENCE(h)=1,SEQUENCE(h,1,7),0))", [[7]]);
    answersAsLetForm("=IFERROR(SEQUENCE({2}),SEQUENCE(SORT(2),1,7))", "=LET(h,{2},IFERROR(SEQUENCE(h),SEQUENCE(h,1,7)))", [[1]]);
    ["=CHOOSE(SEQUENCE({2}),SEQUENCE(SORT(2),1,7),0)"].forEach((formula) => assert.deepEqual(spilledBlockBeside(formula, TWO_TO_FOUR), [[7]], formula));
    assert.deepEqual(spilledBlockBeside("=IFNA(SEQUENCE({2}),SEQUENCE(SORT(2),1,7))", TWO_TO_FOUR), [[1]]);
    ["=IF(TRUE,SEQUENCE({2}))", "=IF(A1>0,SEQUENCE({2}),0)"].forEach((formula) =>
      assert.deepEqual(spilledBlockBeside(formula, TWO_TO_FOUR), [[1], [2]], formula),
    );
  });

  it("reads an expression whose references are read first as the expression", () => {
    answersAsLetForm("=SEQUENCE({2})+INDEX(A1,1)", "=LET(h,{2},SEQUENCE(h)+INDEX(A1,1))", [[3]]);
    assert.deepEqual(spilledBlockBeside("=SUM(SEQUENCE({2})+INDEX(A1,1))", TWO_TO_FOUR), [[3]]);
    assert.deepEqual(spilledBlockBeside("=MAX(SEQUENCE(TAKE(SEQUENCE({2})+INDEX(A1,1),2)))", TWO_TO_FOUR), [[1]]);
  });
});

describe("a formula outside the narrowed lift reads as main (#979)", () => {
  const TWO_TO_FOUR = [[2], [3], [4]];
  const MAIN_ANSWERS: readonly (readonly [string, CellValue[][]])[] = [
    ["=INDEX(SEQUENCE({2}),SEQUENCE({2}))", [[1], [2]]],
    ["=XLOOKUP(SEQUENCE({2}),SEQUENCE({2}),A1:A2)", [[2], [3]]],
    ["=IF(SEQUENCE({2})=1,SEQUENCE({2},1,7),0)", [[7], [0]]],
    ["=MAKEARRAY(SEQUENCE({2}),1,LAMBDA(i,j,i))", [[1], [1]]],
    ["=MAKEARRAY(SEQUENCE({2},1,INDEX(A1,1)),1,LAMBDA(i,j,7))", [[7], [7]]],
    ["=IFS(FALSE,SEQUENCE({2},1,9),SEQUENCE({2})=1,7,TRUE,8)", [[7], [8]]],
    ["=SWITCH(2,1,SEQUENCE({2},1,9),SEQUENCE({2}),4,7)", [[7], [4]]],
    ["=IFS(TRUE,SEQUENCE({2}))", [[1], [2]]],
    ["=BYROW(SEQUENCE({2}),LAMBDA(r,r))", [[1]]],
    ["=IF(SEQUENCE({2})=1,SEQUENCE(SORT(2),1,7),SEQUENCE(SORT(2),1,8))", [[7], [9]]],
    ['=SEQUENCE({2},1,SUM(RESAMPLE(A1:A3,A1:A3,"D",SUM)))', [[18], [19]]],
    ["=SEQUENCE({2},1,COUNT(ROLLING2(A1:A3,A1:A3,2,CORREL)))", [[2], [3]]],
    ['=SEQUENCE({2},1,COUNT(BOOTSTRAP.CI(A1:A3,AVERAGE,0.8,50,42,"basic")))', [[2], [3]]],
  ];

  it("where an operand is written twice, or a choice or callback helper reads it", () => {
    MAIN_ANSWERS.forEach(([formula, answer]) => assert.deepEqual(spilledBlockBeside(formula, TWO_TO_FOUR), answer, formula));
  });

  it("whether or not a string literal spells an operand", () => {
    ['"SORT(2)"', '"x"'].forEach((text) =>
      assert.deepEqual(spilledBlockBeside(`=IF(SEQUENCE({2})=1,SEQUENCE(SORT(2),1,7),0)+0*LEN(${text})`, TWO_TO_FOUR), [[7]], text),
    );
    assert.equal(valueBelow(TWO_TO_FOUR, "=SUM(SEQUENCE({2}),SEQUENCE({2}),SEQUENCE({3}))"), 12);
  });
});
