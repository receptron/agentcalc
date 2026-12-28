// A lifted call whose probe reads an operand that fails or answers an error, drawing nothing, reads it once: the call's
// own reading is handed the probe's failure or error, so a nest of such calls takes one reading per level.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "../../src/engine/functions/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { operandKeeper, withComputedRanges, type KeptFailures } from "../../src/engine/computedRangeReads.ts";
import { unknownError } from "../../src/engine/formulaError.ts";
import { DIV_ZERO_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { EvaluatorContext } from "../../src/engine/evaluatorContext.ts";
import type { FormulaValue } from "../../src/engine/types.ts";
import { answer } from "./passedReferenceSheet.ts";

/** How many times the handler of `name` runs while `formula` is calculated, and what the formula answers. */
function handlerRuns(name: string, formula: string): { answer: unknown; runs: number } {
  const definition = functionRegistry.get(name);
  assert.ok(definition, name);
  const runs = { count: 0 };
  functionRegistry.register({ ...definition, handler: (args, context) => ((runs.count += 1), definition.handler(args, context)) });
  try {
    return { answer: answer(formula), runs: runs.count };
  } finally {
    functionRegistry.register(definition);
  }
}

const nested = (depth: number, name: string, inner: string): string => Array.from({ length: depth }).reduce<string>((text) => `${name}(${text})`, inner);

// Each #893 row: the wrapper nested, the innermost text over the held name `d`, the binding, and the binding written in place.
const ROWS: readonly (readonly [string, (name: string) => string, string])[] = [
  ["INT", (name) => `IF(ABS(${name}),A11,A1)&"!"`, "1"],
  ["INT", (name) => `IF(${name},A11,ABS(${name}))&"!"`, "1"],
  ["ABS", (name) => `IF(NOT(${name}),A1,A11)&"!"`, "TRUE"],
  ["INT", (name) => `${name}&"!"`, "1"],
  ["INT", (name) => `ABS(${name})&"!"`, "1"],
  ["INT", (name) => `(IF(${name},A11,A1)&"!")+${name}`, "1"],
];

const DEPTHS = [4, 8];

describe("a nest of lifted calls over an operand that fails", () => {
  it("runs each level's handler once, as the binding written in place does, and answers alike", () => {
    ROWS.forEach(([wrapper, innerOf, binding]) =>
      DEPTHS.forEach((depth) => {
        const held = handlerRuns(wrapper, `=LET(d,${binding},${nested(depth, wrapper, innerOf("d"))})`);
        const inPlace = handlerRuns(wrapper, `=${nested(depth, wrapper, innerOf(`(${binding})`))}`);
        assert.deepEqual(held, inPlace, `${wrapper} ${depth}`);
        assert.equal(held.runs, depth);
      }),
    );
  });

  it("answers as before where a catcher or a table reading takes the failure", () => {
    [
      ['=LET(d,1,IFERROR(INT(INT(IF(ABS(d),A11,A1)&"!")),-1))', -1],
      ['=LET(d,1,ISERROR(INT(INT(IF(ABS(d),A11,A1)&"!"))))', true],
      ['=LET(d,1,SUM(INT(INT(IF(ABS(d),A11,A1)&"!"))))', "#VALUE!"],
      ["=LET(d,1,ERROR.TYPE(ABS(ABS(IF(d,1/0,A1:A2)))))", 2],
    ].forEach(([formula, expected]) => assert.deepEqual(answer(String(formula)), expected, String(formula)));
  });

  it("hands the failure to the call's early error checks too", () =>
    assert.deepEqual(handlerRuns("INT", '=EDATE(INT(LET(x,1,x)&"!"),)'), { answer: "#VALUE!", runs: 1 }));
});

// Each operand draws through a callback handed a draw by name, so a second reading may answer otherwise: as on main, it
// is read again, two draws taken, and the second reading answers.
const DRAWN_BY_CALLBACK = [
  ['=ABS(INT(LET(x,REDUCE(1,{100},RANDBETWEEN),IF(x<50,"!",7))))', 7],
  ["=ROUND(INDEX(A1:A2,IF(REDUCE(1,{100},RANDBETWEEN)<50,3,1)),0)", 1],
  ["=ABS(LET(x,REDUCE(1,{100},RANDBETWEEN),IF(x<50,#N/A,7)))", 7],
] as const;

describe("an operand whose probe took a draw", () => {
  it("is read again, failure or error alike, as on main", () =>
    DRAWN_BY_CALLBACK.forEach(([formula, expected]) => assert.deepEqual(handlerRuns("RANDBETWEEN", formula), { answer: expected, runs: 2 }, formula)));
});

const ARGS = ["ABS(x)", "A1"];

/** What `operandKeeper` keeps for the call `name` over `args` when the probe hands `text` its `value`, `failure` and
 *  whether it `drew`. */
function keptBy(name: string, args: readonly string[], text: string, value: FormulaValue, failure?: unknown, drew = false) {
  const values = new Map<string, FormulaValue>();
  const failures: KeptFailures = new Map();
  operandKeeper(name, args, values, failures)(text, value, false, { drew, failure });
  return { values: [...values], failures: [...failures] };
}

describe("the keeper of a failed probe", () => {
  const failure = unknownError("fails");

  it("keeps the failure of an operand that draws nothing, and no value for it", () =>
    assert.deepEqual(keptBy("ROUND", ARGS, "ABS(x)", VALUE_ERROR, failure), { values: [], failures: [["ABS(x)", failure]] }));

  it("keeps an error the probe answered without failing", () =>
    assert.deepEqual(keptBy("ROUND", ARGS, "ABS(x)", VALUE_ERROR), { values: [["ABS(x)", VALUE_ERROR]], failures: [] }));

  it("keeps a drawing operand's error as its value, as before", () =>
    assert.deepEqual(keptBy("ROUND", ["RAND()/0", "A1"], "RAND()/0", DIV_ZERO_ERROR, failure), { values: [["RAND()/0", DIV_ZERO_ERROR]], failures: [] }));

  it("keeps no failure or error where the probe took a draw, or a clock is handed by name", () => {
    const none = { values: [], failures: [] };
    assert.deepEqual(keptBy("ROUND", ARGS, "ABS(x)", VALUE_ERROR, failure, true), none);
    assert.deepEqual(keptBy("ROUND", ARGS, "ABS(x)", VALUE_ERROR, undefined, true), none);
    const clockByName = "IF(MAP({1},NOW)>1,NA())";
    assert.deepEqual(keptBy("ROUND", [clockByName, "A1"], clockByName, VALUE_ERROR, failure), none);
  });

  it("keeps nothing where the operand is written twice, beside a callback, in a Database function, or naming a chart", () => {
    const none = { values: [], failures: [] };
    assert.deepEqual(keptBy("ROUND", ["ABS(x)", "ABS(x)+1"], "ABS(x)", VALUE_ERROR, failure), none);
    assert.deepEqual(keptBy("ROUND", ["ABS(x)", "LAMBDA(y,y)"], "ABS(x)", VALUE_ERROR, failure), none);
    assert.deepEqual(keptBy("DSUM", ["ABS(x)", "A1", "A2"], "ABS(x)", VALUE_ERROR, failure), none);
    assert.deepEqual(keptBy("ROUND", ["SPARKLINE(x)", "A1"], "SPARKLINE(x)", VALUE_ERROR, failure), none);
  });
});

const readAgain = (text: string): never => {
  throw new Error(`read ${text} again`);
};

const failingContext: EvaluatorContext = {
  getCellValue: readAgain,
  getRangeValues: readAgain,
  getRangeGrid: readAgain,
  evaluateFormula: readAgain,
  evaluateValue: readAgain,
  evaluateKeepingBlanks: readAgain,
};

describe("a kept failure", () => {
  const failure = unknownError("fails");
  const readers = withComputedRanges(failingContext, new Map(), undefined, new Map([["ABS(x)", failure]]));

  it("is thrown again by every reader of its operand, brackets around it included", () =>
    [readers.evaluateFormula, readers.evaluateValue, readers.evaluateKeepingBlanks, readers.getRangeGrid].forEach((read) =>
      assert.throws(
        () => read?.("(ABS(x))"),
        (thrown) => thrown === failure,
      ),
    ));

  it("leaves any other text read anew", () => assert.throws(() => readers.evaluateFormula("ABS(y)"), /read ABS\(y\) again/));
});
