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

/** What `formula` answers below the stored rows, and how many times SPARKLINE is called while it is calculated. */
function calculated(formula: string): { answer: CellValue; calls: number } {
  const definition = functionRegistry.get("SPARKLINE");
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...STORED_ROWS, [{ v: formula }]] }]);
    return { answer: sheet?.data[STORED_ROWS.length]?.[0] ?? null, calls: calls.length };
  } finally {
    functionRegistry.register(definition);
  }
}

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
