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

type StoredRows = { v: number }[][];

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
const ANSWERS = ["1", "-2.5", "#N/A"];
const CONDITIONS = [`${COUNTED_LENGTH}=0`, `${COUNTED_LENGTH}=1`];

/** Every choice of each kind over the conditions and two different answers, a nested one too. */
const CHOICES = CONDITIONS.flatMap((condition) =>
  ANSWERS.flatMap((first) =>
    ANSWERS.filter((second) => second !== first).flatMap((second) => [
      `IF(${condition},${first},${second})`,
      `CHOOSE(${COUNTED_LENGTH}+1,${first},${second})`,
      `IFS(${condition},${first},TRUE,${second})`,
      `SWITCH(${COUNTED_LENGTH},0,${first},${second})`,
      `IF(${condition},IF(${condition},${first},${second}),${first})`,
      `(IF((${condition}),(${first}),${second}))`,
    ]),
  ),
);

describe("a choice answering only written numbers or errors at a criteria or lookup range place", () => {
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

describe("a choice whose decider fails with an engine failure", () => {
  // On main the probe failed first and the call answered #ERROR!; now the call reads its arguments as the +0 form does.
  it("answers and draws as the same value written with +0", () => {
    [
      ["=XMATCH(NA(),IF(ABS(),1,2))", "=XMATCH(NA(),IF(ABS(),1,2)+0)"],
      ["=LEFT(NA(),IF(ABS(),IF(TRUE,1,2),22))", "=LEFT(NA(),IF(ABS(),IF(TRUE,1,2),22)+0)"],
      ["=IFERROR(XMATCH(RAND(),IF(ABS(),1,2)),RAND())", "=IFERROR(XMATCH(RAND(),IF(ABS(),1,2)+0),RAND())"],
      ["=IFERROR(LEFT(RAND(),IF(ABS(),IF(TRUE,1,2),22)),RAND())", "=IFERROR(LEFT(RAND(),IF(ABS(),IF(TRUE,1,2),22)+0),RAND())"],
      ["=XMATCH(NA(),IF(AVERAGE.WEIGHTED(1,1,1),1,2))", "=XMATCH(NA(),IF(AVERAGE.WEIGHTED(1,1,1),1,2)+0)"],
    ].forEach(([bare, plusZero]) =>
      assert.deepEqual(calculatedCounting(bare ?? "", ["RAND"], DRAWING_ROWS), calculatedCounting(plusZero ?? "", ["RAND"], DRAWING_ROWS), bare),
    );
  });
});
