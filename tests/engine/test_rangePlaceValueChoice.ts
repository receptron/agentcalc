// A choice at a range place answering only values written in it is calculated as often as the same value written with
// `+0`: looking for the reference it names would decide it once more than the call does.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

// A1:A2 hold 1 and 2, B1:B2 the answers 10 and 20.
const STORED_ROWS = [
  [{ v: 1 }, { v: 10 }],
  [{ v: 2 }, { v: 20 }],
];

type StoredRows = { v: number | string }[][];

/** What `formula` answers below `rows`, and how many times the functions `counted` are called while it is calculated. */
function calculatedCounting(formula: string, counted: readonly string[], rows: StoredRows): { answer: CellValue; calls: number } {
  const definitions = counted.map((name) => functionRegistry.get(name));
  const calls: number[] = [];
  definitions.forEach((definition) => {
    assert.ok(definition);
    functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  });
  try {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...rows, [{ v: formula }]] }]);
    return { answer: sheet?.data[rows.length]?.[0] ?? null, calls: calls.length };
  } finally {
    definitions.forEach((definition) => definition && functionRegistry.register(definition));
  }
}

/** What `formula` answers below the stored rows, and how many times SPARKLINE is called while it is calculated. */
const calculated = (formula: string): { answer: CellValue; calls: number } => calculatedCounting(formula, ["SPARKLINE"], STORED_ROWS);

// A condition the evaluator decides only by calculating it; SPARKLINE's text is "", so LEN of it is 0.
const COUNTED_LENGTH = "LEN(SPARKLINE({1,2}))";

describe("the choices the issue found calculated twice", () => {
  it("are calculated once, answering what the same value written with +0 answers", () => {
    const choice = `IF(${COUNTED_LENGTH}=0,1,2)`;
    ["COUNTIF(%,1)", "XMATCH(1,%)", "XLOOKUP(1,%,B1,99)"].forEach((call) => {
      const [bare, plusZero] = [calculated(`=${call.replace("%", choice)}`), calculated(`=${call.replace("%", `${choice}+0`)}`)];
      assert.deepEqual([bare.calls, bare.answer], [1, plusZero.answer], call);
    });
  });

  it("leaves a choice answering a reference calculated once", () => {
    assert.deepEqual(calculated(`=COUNTIF(IF(${COUNTED_LENGTH}=0,A1,A2),1)`), { answer: 1, calls: 1 });
  });
});

const CALLS = [
  "COUNTIF(%,1)",
  'SUMIF(%,"<5")',
  'AVERAGEIF(%,">0",B1)',
  "COUNTIFS(%,1)",
  "SUMIFS(B1,%,1)",
  "MAXIFS(B1,%,1)",
  "MATCH(1,%,0)",
  "XMATCH(1,%)",
  "XLOOKUP(1,%,B1,99)",
  'XLOOKUP("a",B1:B2,%,99)',
  "LOOKUP(1,%)",
  "VLOOKUP(1,%,1,0)",
  "HLOOKUP(1,%,1,0)",
  "INDEX(%,1)",
];
// A choice answering an error is still asked for the error it names, so only numbers are listed.
const ANSWERS = ["1", "-2.5", "0"];
const CONDITIONS = [`${COUNTED_LENGTH}=0`, `${COUNTED_LENGTH}=1`];

/** Every IF and CHOOSE over the conditions and two different answers; an IFS, a SWITCH and a nested choice decide by
 *  several deciders and are read as before. */
const CHOICES = CONDITIONS.flatMap((condition) =>
  ANSWERS.flatMap((first) =>
    ANSWERS.filter((second) => second !== first).flatMap((second) => [
      `IF(${condition},${first},${second})`,
      `CHOOSE(${COUNTED_LENGTH}+1,${first},${second})`,
      `(IF((${condition}),(${first}),${second}))`,
    ]),
  ),
);

describe("a choice answering only written numbers at a criteria or lookup range place", () => {
  it("is calculated no more often than the same value written with +0, and answers alike", () => {
    CALLS.forEach((call) =>
      CHOICES.forEach((choice) => {
        const [bare, plusZero] = [calculated(`=${call.replace("%", choice)}`), calculated(`=${call.replace("%", `${choice}+0`)}`)];
        assert.ok(bare.calls <= plusZero.calls, `${call} over ${choice}: ${bare.calls} against ${plusZero.calls}`);
        assert.deepEqual(bare.answer, plusZero.answer, `${call} over ${choice}`);
      }),
    );
  });
});

// A1:A2 hold 1 and 2, B1 the 100 a callback draws up to.
const DRAWING_ROWS = [[{ v: 1 }, { v: 100 }], [{ v: 2 }]];

describe("a choice whose decider hands a draw on by name", () => {
  // Each answer and draw count is main's: the reference probe draws too, so it is kept.
  it("is still probed for a reference, its draws and answer as before", () => {
    const pinned: readonly (readonly [string, CellValue, number])[] = [
      ["=XMATCH(1,IF(REDUCE(A1,{100},RANDBETWEEN)<50,1,2))", "#N/A", 5],
      ["=XMATCH(1,IF(REDUCE(A1,{100},RANDBETWEEN)+0*OFFSET(IF(TRUE,A1,A2),0,0)<50,1,2))", "#N/A", 3],
      ["=XMATCH(1,IF(SUM(MAP(A1,B1,RANDBETWEEN))<20,IF(REDUCE(A1,{100,100,100},RANDBETWEEN)>0,1,2),22))", "#N/A", 7],
      ["=XMATCH(1,IF(SUM(MAP(A1,B1,RANDBETWEEN))<20,#DIV/0!,22))", "#DIV/0!", 2],
      ["=LEN(IF(REDUCE(A1,{100},RANDBETWEEN)<50,IF(TRUE,1,2),22))", 2, 4],
    ];
    pinned.forEach(([formula, answer, draws]) =>
      assert.deepEqual(calculatedCounting(formula, ["RAND", "RANDBETWEEN"], DRAWING_ROWS), { answer, calls: draws }, formula),
    );
  });
});

// A1 names a missing sheet, A2 holds 2.
const MISSING_ROWS = [[{ v: "Missing!A1" }], [{ v: 2 }]];

describe("a choice whose value is an error", () => {
  // Each answer and draw count is main's: the error it names is still checked against its value's, once it has one. A
  // decider failing with an engine failure is calculated once more than on main, unseen in the answer and diagnostic.
  it("answers and draws as before, an engine failure and a missing sheet behind the chosen error included", () => {
    const pinned: readonly (readonly [string, CellValue, number, StoredRows])[] = [
      ["=XMATCH(NA(),IF(ABS(),1,2))", "#ERROR!", 0, DRAWING_ROWS],
      ["=XMATCH(NA(),IF(AVERAGE.WEIGHTED(1,1,1),1,2))", "#ERROR!", 0, DRAWING_ROWS],
      ["=XMATCH(NA(),IF(ABS()+0*OFFSET(IF(TRUE,A1,A2),0,0),1,2))", "#ERROR!", 0, DRAWING_ROWS],
      ["=ROWS(IFS(TRUE,#DIV/0!,INDIRECT(A1),1))", "#DIV/0!", 0, MISSING_ROWS],
      ["=COUNTIFS(SWITCH(1,1,#DIV/0!,INDIRECT(A1),2),1,#N/A,1)", "#N/A", 0, MISSING_ROWS],
      ['=XLOOKUP(1,IFS(TRUE,#DIV/0!,A2:INDIRECT("Missing!A1"),1),#N/A)', "#N/A", 0, MISSING_ROWS],
      ["=IFERROR(COUNTBLANK(SWITCH(1,1,#DIV/0!,INDIRECT(A1),2)),RAND())", 0, 0, MISSING_ROWS],
    ];
    pinned.forEach(([formula, answer, draws, rows]) =>
      assert.deepEqual(calculatedCounting(formula, ["RAND", "RANDBETWEEN"], rows), { answer, calls: draws }, formula),
    );
    assert.equal(calculatedCounting("=IFERROR(XMATCH(RAND(),IF(ABS(),1,2)),RAND())", ["RAND"], DRAWING_ROWS).calls, 1);
  });
});

describe("a decider failing with an engine failure", () => {
  it("reports the failure main reports", () => {
    [
      ["=XMATCH(NA(),IF(ABS(),1,2))", "ABS requires at least 1 argument"],
      ["=XMATCH(NA(),IF(AVERAGE.WEIGHTED(1,1,1),1,2))", "AVERAGE.WEIGHTED requires values and weights in pairs"],
    ].forEach(([formula, diagnostic]) => {
      const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula ?? "" }]] }]);
      assert.deepEqual(
        sheet?.errors?.map(({ error }) => error),
        [diagnostic],
        formula,
      );
    });
  });
});

// Deep enough that a doubling at each range call would show many times over.
const CHAIN_DEPTH = 8;

/** `decider` wrapped `depth` times as the decider of a choice read by `call`, `%` standing for the choice. */
const chainedThrough = (call: string, decider: string, depth: number): string =>
  Array.from({ length: depth }).reduce<string>((inner) => call.replace("%", `IF(${inner},1,2)`), decider);

// Main calculates a failing innermost decider once, and an answering one twice for each range call around it, each
// call probing its choice; a failing decider is calculated once more here (its value, then the probe).
const MAIN_FAILING_CALLS = 1;
const mainAnsweringCalls = (depth: number): number => 2 ** depth;

describe("range calls chained through the deciders of choices", () => {
  it("calculate a failing innermost decider once more than main, however deep, and an answering one no more often", () => {
    ["XMATCH(1,%)", "COUNTIF(%,1)"].forEach((call) => {
      [1, CHAIN_DEPTH].forEach((depth) => {
        const failing = calculatedCounting(`=${chainedThrough(call, "LEN(SPARKLINE({1,2}))+ABS()", depth)}`, ["SPARKLINE"], DRAWING_ROWS);
        assert.deepEqual(failing, { answer: "#ERROR!", calls: MAIN_FAILING_CALLS + 1 }, `${call} ${depth}`);
        const answering = calculatedCounting(`=${chainedThrough(call, "LEN(SPARKLINE({1,2}))", depth)}`, ["SPARKLINE"], DRAWING_ROWS);
        assert.ok(answering.calls < mainAnsweringCalls(depth), `${call} ${depth}: ${answering.calls}`);
      });
    });
  });
});

describe("a choice deciding by several deciders, one failing", () => {
  it("calculates the deciders before the failing one as often as main does", () => {
    [
      "=XMATCH(NA(),IFS(LEN(SPARKLINE({1,2}))=1,1,ABS(),2))",
      "=XMATCH(NA(),SWITCH(LEN(SPARKLINE({1,2})),1,1,ABS(),2))",
      "=COUNTIF(IFS(LEN(SPARKLINE({1,2}))=1,1,ABS(),2),1)",
      "=ROWS(SWITCH(LEN(SPARKLINE({1,2})),1,1,ABS(),2))",
      "=XMATCH(NA(),IF(LEN(SPARKLINE({1,2}))=1,1,IF(ABS(),1,2)))",
    ].forEach((formula) => assert.deepEqual(calculatedCounting(formula, ["SPARKLINE"], DRAWING_ROWS), { answer: "#ERROR!", calls: 1 }, formula));
  });
});

// Main calculates the failing decider each time the choice is read, three times here as IFERROR catches its failure
// and the outer call reads on; each read calculates it once more, so twice main's count.
const CAUGHT_MAIN_CALLS = 3;

describe("a failing choice whose failure is caught and read again", () => {
  it("calculates the failing decider once more for each read, answering as main does", () => {
    [
      ["=XMATCH(1,IF(IFERROR(XMATCH(1,IF(LEN(SPARKLINE({1,2}))+ABS(),1,2)),1),1,2))", 1],
      ["=COUNTIF(IF(IFERROR(XMATCH(1,IF(LEN(SPARKLINE({1,2}))+ABS(),1,2)),1),1,2),1)", 0],
    ].forEach(([formula, answer]) =>
      assert.deepEqual(calculatedCounting(String(formula), ["SPARKLINE"], DRAWING_ROWS), { answer, calls: 2 * CAUGHT_MAIN_CALLS }, String(formula)),
    );
  });
});

// A database over A1:B4 whose criteria C1:C2 hold a draw: n, v, c, then records (1,10), (2,20), (3,30).
const DATABASE_ROWS = [
  [{ v: "n" }, { v: "v" }, { v: "c" }],
  [{ v: 1 }, { v: 10 }, { v: "=RAND()<0.7" }],
  [{ v: 2 }, { v: 20 }],
  [{ v: 3 }, { v: 30 }],
];
const DATABASE_SUM = 'DSUM(INDIRECT("A1:B4"),2,INDIRECT("C1:C2"))';

describe("a choice deciding by a database function", () => {
  // Each answer and draw count is main's: the criteria cells' draw is in the decider, so the choice is probed as before.
  it("answers and draws as before", () => {
    [
      [`=XMATCH(1,IF(${DATABASE_SUM}>30,1,#DIV/0!))`, 1, 7],
      [`=XMATCH(1,IF(${DATABASE_SUM}+ABS(),1,#DIV/0!))`, "#ERROR!", 4],
      [`=XMATCH(1,CHOOSE((${DATABASE_SUM}>30)+1,1,#DIV/0!))`, "#DIV/0!", 7],
    ].forEach(([formula, answer, draws]) =>
      assert.deepEqual(calculatedCounting(String(formula), ["RAND"], DATABASE_ROWS), { answer, calls: draws }, String(formula)),
    );
  });
});
