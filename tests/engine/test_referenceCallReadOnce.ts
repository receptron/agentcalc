// A reference call handed to a function as the reference it answers is found once for both probes: a pick calculates
// its arguments once, and a failing pick once for the probes and once in the function's own reading (#579).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { valueBelow } from "./formulaAnswers.ts";

const ROWS: StoredCellValue[][] = [[1], [2], [3]];

/** How many times MAX's handler runs while `formula` is calculated below `ROWS`, and its answer. */
function maxCallsWhile(formula: string): { calls: number; answer: CellValue } {
  const definition = functionRegistry.get("MAX");
  assert.ok(definition);
  const calls = { count: 0 };
  functionRegistry.register({
    ...definition,
    handler: (args, context) => {
      calls.count += 1;
      return definition.handler(args, context);
    },
  });
  try {
    const answer = valueBelow(ROWS, formula);
    return { calls: calls.count, answer };
  } finally {
    functionRegistry.register(definition);
  }
}

// Each reader, what it answers for a pick inside and outside the range, and how often a failing pick's row is calculated:
// once by the probes, the rest by the reader's own reading of the call.
const READERS: readonly (readonly [string, CellValue, CellValue, number])[] = [
  ["SUM(x)", 1, "#REF!", 2],
  ["LEN(x)", 1, "#REF!", 4],
  ["x+1", 2, "#REF!", 2],
  ['x&"!"', "1!", "#REF!", 2],
  ["COUNT(x)", 1, 0, 2],
  ["ISERROR(x)", false, true, 4],
  ['TEXTJOIN(",",TRUE,x)', "1", "#REF!", 2],
  ['SUMIF(x,">0")', 1, "#REF!", 3],
];

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (typeof answer === "object" && answer !== null && "code" in answer ? answer.code : answer);

describe("a reference call handed over as its reference", () => {
  READERS.forEach(([reader, picked, failed, failedCalls]) => {
    it(`calculates the row once in ${reader} of a picked cell`, () => {
      const { calls, answer } = maxCallsWhile(`=${reader.replaceAll("x", "INDEX(A1:A2,MAX(1))")}`);
      assert.deepEqual({ calls, answer: shown(answer) }, { calls: 1, answer: picked });
    });

    it(`calculates the row once for the probes in ${reader} of a pick outside the range`, () => {
      const { calls, answer } = maxCallsWhile(`=${reader.replaceAll("x", "INDEX(A1:A2,MAX(3))")}`);
      assert.deepEqual({ calls, answer: shown(answer) }, { calls: failedCalls, answer: failed });
    });
  });

  it("calculates a choice's decision once", () => {
    const { calls, answer } = maxCallsWhile("=SUM(IF(MAX(1),A1,A2))");
    assert.deepEqual({ calls, answer }, { calls: 1, answer: 1 });
  });

  it("finds a pick handing a draw to a helper by name each time, as before", () => {
    const { calls, answer } = maxCallsWhile("=SUM(INDEX(A1:A2,MAX(REDUCE(1,{1},RANDBETWEEN))))");
    assert.deepEqual({ calls, answer }, { calls: 2, answer: 1 });
  });
});
