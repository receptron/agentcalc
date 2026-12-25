// A reference call handed to a function as the reference it answers calculates its arguments once: the reference is
// found once for every reading of it, and an error found while finding it is the argument the function reads.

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

const READERS: readonly (readonly [string, CellValue, CellValue])[] = [
  ["SUM(x)", 1, "#REF!"],
  ["LEN(x)", 1, "#REF!"],
  ["x+1", 2, "#REF!"],
  ['x&"!"', "1!", "#REF!"],
  ["COUNT(x)", 1, 0],
  ["ISERROR(x)", false, true],
  ['TEXTJOIN(",",TRUE,x)', "1", "#REF!"],
  ['SUMIF(x,">0")', 1, "#REF!"],
];

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (typeof answer === "object" && answer !== null && "code" in answer ? answer.code : answer);

describe("a reference call handed over as its reference", () => {
  READERS.forEach(([reader, picked, failed]) => {
    it(`calculates the row once in ${reader} of a picked cell`, () => {
      const { calls, answer } = maxCallsWhile(`=${reader.replaceAll("x", "INDEX(A1:A2,MAX(1))")}`);
      assert.deepEqual({ calls, answer: shown(answer) }, { calls: 1, answer: picked });
    });

    it(`calculates the row once in ${reader} of a pick outside the range`, () => {
      const { calls, answer } = maxCallsWhile(`=${reader.replaceAll("x", "INDEX(A1:A2,MAX(3))")}`);
      assert.deepEqual({ calls, answer: shown(answer) }, { calls: 1, answer: failed });
    });
  });

  it("calculates a choice's decision once", () => {
    const { calls, answer } = maxCallsWhile("=SUM(IF(MAX(1),A1,A2))");
    assert.deepEqual({ calls, answer }, { calls: 1, answer: 1 });
  });

  it("still fails the formula with a pick on a missing sheet that COUNT would skip as an error", () => {
    assert.equal(shown(valueBelow(ROWS, "=COUNT(INDEX(Nope!A1:A2,3))")), "#REF!");
  });
});
