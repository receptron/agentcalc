// A choice of references decided by a held value that answers one value is no table, so a numeric function around a
// calculation over it that fails reads its argument once, not once to probe for a table and once again on its own.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answersTable, functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withHoldingScope } from "../../src/engine/functions/let-lambda.ts";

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

const nested = (wrapper: string, core: string): string => `${`${wrapper}(`.repeat(DEPTH)}${core}${")".repeat(DEPTH)}`;

const FORMULAS: readonly ((wrapper: string) => string)[] = [
  'IF(RAND()<2,A11,A1)&"!"',
  'CHOOSE(RANDBETWEEN(1,1),A11,A1)&"!"',
  'SWITCH(RANDBETWEEN(1,1),1,A11,A1)&"!"',
  'IFS(RAND()<2,A11,TRUE,A1)&"!"',
].map((core) => (wrapper: string) => `=${nested(wrapper, core)}`);

const BOUND = (wrapper: string): string => `=LET(d,RAND()<2,${nested(wrapper, 'IF(d,A11,A1)&"!"')})`;

const BOUND_ANSWER = (wrapper: string): string => `=LET(d,RAND()<2,${nested(wrapper, 'IF(d,A11,d)&"!"')})`;

// A held name inside another call, beside a choice, or alone, bound to a literal and to a draw, beside the value it
// answers written in its place.
const INSIDE_CORES = [
  'IF(ABS(d),A11,A1)&"!"',
  'IF(d,A11,ABS(d))&"!"',
  'IF(NOT(d),A1,A11)&"!"',
  '(IF(d,A11,A1)&"!")+d',
  'd&"!"',
  'ABS(d)&"!"',
  'IF(ISERROR(ROW(d)),A11,A1)&"!"',
  'IF(ISERROR(COLUMN(d+1)),A11,A1)&"!"',
];
const INSIDE_BINDINGS: readonly (readonly [string, string])[] = [
  ["1", "1"],
  ["RAND()<2", "TRUE"],
];

/** How many times telling whether `formula` answers a table asks whether the call `name` does. */
function tableQuestions(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const asked = { count: 0 };
  functionRegistry.register({ ...definition, answersTableFor: () => ((asked.count += 1), false) });
  try {
    answersTable(formula);
    return asked.count;
  } finally {
    functionRegistry.register(definition);
  }
}

describe("a failing calculation over a held decider's choice of references, nested in numeric functions", () => {
  ["ABS", "INT"].forEach((wrapper) =>
    [...FORMULAS, BOUND, BOUND_ANSWER].forEach((formulaOf) => {
      const formula = formulaOf(wrapper);
      it(`${formula.slice(0, 60)}… runs ${wrapper} once a level`, () => {
        assert.deepEqual(handlerRuns(wrapper, formula), { answer: "#VALUE!", runs: DEPTH });
      });
    }),
  );

  ["ABS", "INT"].forEach((wrapper) =>
    INSIDE_BINDINGS.forEach(([binding, value]) =>
      INSIDE_CORES.forEach((core) => {
        const formula = `=LET(d,${binding},${nested(wrapper, core)})`;
        it(`${formula.slice(0, 60)}… runs ${wrapper} as the value written in place`, () => {
          const inPlace = handlerRuns(wrapper, `=${nested(wrapper, core.replaceAll("d", value))}`);
          assert.ok(inPlace.runs < 2 * DEPTH, `${core} in place runs ${wrapper} once a level`);
          assert.deepEqual(handlerRuns(wrapper, formula), inPlace);
        });
      }),
    ),
  );

  it("asks once about a call nested in choices, as main does", () => {
    const formula = `${"IF(TRUE,".repeat(DEPTH)}ABS(1)${",0)".repeat(DEPTH)}`;
    assert.equal(tableQuestions("ABS", formula), 1);
  });

  it("asks once about a call beside a range and a held one value, nested in choices", () => {
    withHoldingScope((holdValue) => {
      const held = holdValue(1, "1");
      const formula = `${"IF(TRUE,".repeat(DEPTH)}ABS(1)+A1:A3+${held}${",0)".repeat(DEPTH)}`;
      assert.equal(tableQuestions("ABS", formula), 1);
      return 0;
    });
  });

  it("still lifts a choice whose answer is a range", () => {
    assert.deepEqual(answer('=ROWS(ABS(IF(RAND()<2,A1:A3,A1)&"!"))'), 3);
  });
});
