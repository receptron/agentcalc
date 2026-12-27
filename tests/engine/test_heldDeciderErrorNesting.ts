// A choice of references decided by a held value that answers one value is no table, so a numeric function around a
// calculation over it that fails reads its argument once, not once to probe for a table and once again on its own.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { answer } from "./passedReferenceSheet.ts";

const DEPTH = 12;

/** What `formula` answers, and how many times the handler of `name` ran while it was calculated. */
function handlerRuns(name: string, formula: string): { answer: unknown; runs: number } {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const runs = { count: 0 };
  const counted: FunctionDefinition = { ...definition, handler: (args, context) => ((runs.count += 1), definition.handler(args, context)) };
  functionRegistry.register(counted);
  try {
    return { answer: answer(formula), runs: runs.count };
  } finally {
    functionRegistry.register(definition);
  }
}

const nested = (wrapper: string, core: string): string => `=${`${wrapper}(`.repeat(DEPTH)}${core}${")".repeat(DEPTH)}`;

describe("a failing calculation over a held decider's choice of references, nested in numeric functions", () => {
  ["ABS", "INT"].forEach((wrapper) =>
    [
      'IF(RAND()<2,A11,A1)&"!"',
      'CHOOSE(RANDBETWEEN(1,1),A11,A1)&"!"',
      'SWITCH(RANDBETWEEN(1,1),1,A11,A1)&"!"',
      'IFS(RAND()<2,A11,TRUE,A1)&"!"',
      'LET(d,RAND()<2,IF(d,A11,A1)&"!")',
    ].forEach((core) =>
      it(`${wrapper} around ${core} runs once a level`, () => {
        assert.deepEqual(handlerRuns(wrapper, nested(wrapper, core)), { answer: "#VALUE!", runs: DEPTH });
      }),
    ),
  );

  it("still lifts a choice whose answer is a range", () => {
    assert.deepEqual(answer('=ROWS(ABS(IF(RAND()<2,A1:A3,A1)&"!"))'), 3);
  });
});
